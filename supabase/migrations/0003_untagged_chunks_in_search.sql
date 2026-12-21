-- Hybrid retrieval: vector (cosine) + full-text, merged with Reciprocal Rank Fusion.
--   score = sum over lists of 1 / (rrf_k + rank)
-- 0003: untagged chunks (empty entity_types, e.g. schedule tables and definitions) are no
-- longer dropped by the entity filter. The filter now excludes only chunks tagged for OTHER
-- entity types. Filters: entity type, and document issue date.

create or replace function public.hybrid_search(
  query_text        text,
  query_embedding   extensions.vector(1536),
  match_count       integer default 8,
  filter_entity     text default null,
  filter_date_from  date default null,
  filter_date_to    date default null,
  rrf_k             integer default 60,
  candidate_count   integer default 40
)
returns table (
  id             uuid,
  document_id    uuid,
  clause_ref     text,
  heading_path   text[],
  page           integer,
  page_end       integer,
  text           text,
  entity_types   text[],
  is_obligation  boolean,
  score          double precision,
  vector_rank    integer,
  text_rank      integer
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with eligible as (
    select c.*
    from chunks c
    join documents d on d.id = c.document_id
    where (filter_entity is null
           or cardinality(c.entity_types) = 0
           or c.entity_types && array[filter_entity, 'all'])
      and (filter_date_from is null or d.issue_date >= filter_date_from)
      and (filter_date_to is null or d.issue_date <= filter_date_to)
  ),
  vector_hits as (
    select e.id, row_number() over (order by e.embedding <=> query_embedding) as rnk
    from eligible e
    where e.embedding is not null
    order by e.embedding <=> query_embedding
    limit candidate_count
  ),
  text_hits as (
    select e.id,
           row_number() over (
             order by ts_rank_cd(e.tsv, websearch_to_tsquery('english', query_text)) desc
           ) as rnk
    from eligible e
    where e.tsv @@ websearch_to_tsquery('english', query_text)
    order by ts_rank_cd(e.tsv, websearch_to_tsquery('english', query_text)) desc
    limit candidate_count
  ),
  fused as (
    select coalesce(v.id, t.id) as id,
           coalesce(1.0 / (rrf_k + v.rnk), 0) + coalesce(1.0 / (rrf_k + t.rnk), 0) as score,
           v.rnk::integer as vector_rank,
           t.rnk::integer as text_rank
    from vector_hits v
    full outer join text_hits t on t.id = v.id
  )
  select c.id, c.document_id, c.clause_ref, c.heading_path, c.page, c.page_end, c.text,
         c.entity_types, c.is_obligation,
         f.score, f.vector_rank, f.text_rank
  from fused f
  join chunks c on c.id = f.id
  order by f.score desc, c.id
  limit match_count;
$$;

grant execute on function public.hybrid_search(
  text, extensions.vector, integer, text, date, date, integer, integer
) to anon, authenticated, service_role;
