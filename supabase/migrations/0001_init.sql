-- RegPilot core schema: documents, chunks, evaluation tables, summary cache.
-- Embeddings: 1536 dims (text-embedding-3-small). Changing the model's dims needs a new migration.

create extension if not exists vector with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- documents: one row per source PDF (from data/raw/manifest.json)
-- ---------------------------------------------------------------------------
create table if not exists public.documents (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,
  title         text not null,
  doc_type      text not null check (doc_type in ('regulation', 'circular', 'master_circular', 'faq', 'other')),
  issue_date    date,
  source_url    text,
  file_name     text not null,
  file_hash     text not null,
  page_count    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists documents_issue_date_idx on public.documents (issue_date desc);

-- ---------------------------------------------------------------------------
-- chunks: structure-aware pieces of a document, with tags and embedding
-- ---------------------------------------------------------------------------
create table if not exists public.chunks (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents (id) on delete cascade,
  chunk_index     integer not null,
  clause_ref      text,                       -- e.g. "Regulation 5(2)(a)", "Para 3.1"
  heading_path    text[] not null default '{}',
  page            integer not null,
  page_end        integer not null,
  text            text not null,              -- raw clause text; citations quote from this
  token_count     integer not null default 0,
  embedding       extensions.vector(1536),
  tsv             tsvector,
  entity_types    text[] not null default '{}',  -- ids from lib/entities.ts, or 'all'
  is_obligation   boolean not null default false,
  tag_confidence  real not null default 0 check (tag_confidence between 0 and 1),
  hash            text not null unique,       -- sha256(doc slug | clause_ref | normalised text)
  created_at      timestamptz not null default now()
);

create index if not exists chunks_document_idx on public.chunks (document_id, chunk_index);
create index if not exists chunks_tsv_idx on public.chunks using gin (tsv);
create index if not exists chunks_entity_types_idx on public.chunks using gin (entity_types);
create index if not exists chunks_obligation_idx on public.chunks (is_obligation) where is_obligation;
create index if not exists chunks_embedding_idx on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-- Full-text vector: clause ref and headings weigh more than body text.
-- A trigger (not a generated column) because array_to_string is not immutable.
create or replace function public.chunks_tsv_update() returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.tsv :=
    setweight(to_tsvector('english', coalesce(new.clause_ref, '') || ' ' || array_to_string(new.heading_path, ' ')), 'A')
    || setweight(to_tsvector('english', new.text), 'B');
  return new;
end;
$$;

drop trigger if exists chunks_tsv_trigger on public.chunks;
create trigger chunks_tsv_trigger
  before insert or update of text, clause_ref, heading_path on public.chunks
  for each row execute function public.chunks_tsv_update();

-- ---------------------------------------------------------------------------
-- evaluation
-- ---------------------------------------------------------------------------
create table if not exists public.eval_questions (
  id                   uuid primary key default gen_random_uuid(),
  question             text not null unique,
  entity_type          text,
  expected_document    text,       -- document slug
  expected_clause_ref  text,
  answerable           boolean not null default true,
  created_at           timestamptz not null default now()
);

create table if not exists public.eval_runs (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  git_sha         text,
  answer_model    text not null,
  cheap_model     text not null,
  question_count  integer not null,
  metrics         jsonb not null,   -- aggregate metrics (validity before/after repair, hit rate, ...)
  results         jsonb not null    -- per-question results
);

create index if not exists eval_runs_created_idx on public.eval_runs (created_at desc);

-- ---------------------------------------------------------------------------
-- cached AI summaries for /updates
-- ---------------------------------------------------------------------------
create table if not exists public.doc_summaries (
  document_id   uuid primary key references public.documents (id) on delete cascade,
  source_hash   text not null,      -- hash of the chunk set summarised; stale when it changes
  model         text not null,
  summary       jsonb not null,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row Level Security: public read on documents and chunks; everything else
-- only through the service role (which bypasses RLS).
-- ---------------------------------------------------------------------------
alter table public.documents      enable row level security;
alter table public.chunks         enable row level security;
alter table public.eval_questions enable row level security;
alter table public.eval_runs      enable row level security;
alter table public.doc_summaries  enable row level security;

drop policy if exists "documents are publicly readable" on public.documents;
create policy "documents are publicly readable" on public.documents
  for select to anon, authenticated using (true);

drop policy if exists "chunks are publicly readable" on public.chunks;
create policy "chunks are publicly readable" on public.chunks
  for select to anon, authenticated using (true);
