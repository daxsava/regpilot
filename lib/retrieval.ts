import { generateObject, type LanguageModel } from "ai";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Embedder } from "./embeddings";
import { buildRewritePrompt, REWRITE_SYSTEM_PROMPT } from "./prompts";
import type { RetrievedChunk, SourceDocument } from "./schemas";
import type { TokenUsageLike } from "./answer";
import { REASONING, reasoningOptions } from "@/lib/reasoning";

export const DEFAULT_TOP_K = 8;

export interface HybridRow {
  id: string;
  document_id: string;
  clause_ref: string | null;
  heading_path: string[];
  page: number;
  page_end: number;
  text: string;
  entity_types: string[];
  is_obligation: boolean;
  score: number;
  vector_rank: number | null;
  text_rank: number | null;
}

export interface SearchParams {
  queryText: string;
  embedding: number[];
  matchCount: number;
  entityType: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}

export interface RetrievalDeps {
  rewrite: (
    question: string,
    entityType: string | null,
  ) => Promise<{ query: string; usage: TokenUsageLike }>;
  embed: (text: string) => Promise<{ embedding: number[]; tokens: number }>;
  search: (p: SearchParams) => Promise<HybridRow[]>;
  fetchDocuments: (ids: string[]) => Promise<SourceDocument[]>;
  /** Chunks of a schedule referred to by a retrieved clause (see expandScheduleReferences). */
  fetchSchedule?: (documentId: string, schedule: string, limit: number) => Promise<HybridRow[]>;
}

/** Extra chunks added for schedules that retrieved clauses refer to. */
export const MAX_SCHEDULE_CHUNKS = 3;
const SCHEDULE_CHUNKS_PER_REF = 2;

const ORDINALS = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
  "eleventh",
  "twelfth",
];
const SCHEDULE_REF_RE = new RegExp(`\\b(${ORDINALS.join("|")})\\s+schedule\\b`, "gi");

/** "as specified in the second Schedule" → ["Second Schedule"] (deduplicated, in order). */
export function scheduleReferences(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(SCHEDULE_REF_RE)) {
    const name = `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} Schedule`;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * Regulations often say "as specified in the Second Schedule" and keep the actual
 * figures (net worth, fees) only in that schedule's table, which embeds poorly.
 * When a retrieved clause refers to a schedule of the same document that isn't
 * already retrieved, add up to two of its chunks, capped at MAX_SCHEDULE_CHUNKS.
 */
export async function expandScheduleReferences(
  rows: HybridRow[],
  fetchSchedule: NonNullable<RetrievalDeps["fetchSchedule"]>,
): Promise<HybridRow[]> {
  const have = new Set(rows.map((r) => r.id));
  const present = (docId: string, schedule: string) =>
    rows.some((r) => r.document_id === docId && (r.clause_ref ?? "").startsWith(schedule));
  const wanted: { docId: string; schedule: string }[] = [];
  for (const r of rows) {
    for (const schedule of scheduleReferences(r.text)) {
      if (present(r.document_id, schedule)) continue;
      if (wanted.some((w) => w.docId === r.document_id && w.schedule === schedule)) continue;
      wanted.push({ docId: r.document_id, schedule });
    }
  }
  const extra: HybridRow[] = [];
  for (const w of wanted) {
    if (extra.length >= MAX_SCHEDULE_CHUNKS) break;
    const found = await fetchSchedule(w.docId, w.schedule, SCHEDULE_CHUNKS_PER_REF);
    for (const f of found) {
      if (extra.length >= MAX_SCHEDULE_CHUNKS) break;
      if (have.has(f.id)) continue;
      have.add(f.id);
      extra.push({ ...f, score: 0, vector_rank: null, text_rank: null });
    }
  }
  return [...rows, ...extra];
}

export interface RetrievalResult {
  chunks: RetrievedChunk[];
  query: string;
  rewriteUsage: TokenUsageLike;
  embeddingTokens: number;
}

/**
 * Full-text query for websearch_to_tsquery: OR the terms so a chunk needs to
 * match any of them (ts_rank_cd still ranks chunks matching more terms higher).
 */
export function toFullTextQuery(query: string): string {
  const terms = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, "")) // a leading "-" means NOT in websearch syntax
    .filter((t) => t.length > 1 && t !== "or" && t !== "and" && t !== "not");
  return [...new Set(terms)].slice(0, 30).join(" or ");
}

export async function retrieve(
  question: string,
  entityType: string | null,
  deps: RetrievalDeps,
  opts: { topK?: number; dateFrom?: string | null; dateTo?: string | null } = {},
): Promise<RetrievalResult> {
  const { query, usage } = await deps.rewrite(question, entityType);
  // Embed the original question plus the rewrite: keeps intent, adds legal vocabulary.
  const { embedding, tokens } = await deps.embed(
    query === question ? question : `${question}\n${query}`,
  );
  const hits = await deps.search({
    queryText: toFullTextQuery(`${query} ${question}`),
    embedding,
    matchCount: opts.topK ?? DEFAULT_TOP_K,
    entityType,
    dateFrom: opts.dateFrom ?? null,
    dateTo: opts.dateTo ?? null,
  });
  const rows = deps.fetchSchedule ? await expandScheduleReferences(hits, deps.fetchSchedule) : hits;

  const docs = new Map(
    (await deps.fetchDocuments([...new Set(rows.map((r) => r.document_id))])).map((d) => [d.id, d]),
  );
  const chunks: RetrievedChunk[] = rows
    .filter((r) => docs.has(r.document_id))
    .map((r) => ({
      id: r.id,
      documentId: r.document_id,
      clauseRef: r.clause_ref,
      headingPath: r.heading_path ?? [],
      page: r.page,
      pageEnd: r.page_end,
      text: r.text,
      entityTypes: r.entity_types ?? [],
      isObligation: r.is_obligation,
      score: r.score,
      document: docs.get(r.document_id)!,
    }));

  return { chunks, query, rewriteUsage: usage, embeddingTokens: tokens };
}

// ---------------------------------------------------------------------------
// Default (production) dependencies
// ---------------------------------------------------------------------------

const rewriteSchema = z.object({ search_query: z.string() });

export function modelQueryRewriter(model: LanguageModel): RetrievalDeps["rewrite"] {
  return async (question, entityType) => {
    try {
      const res = await generateObject({
        model,
        schema: rewriteSchema,
        system: REWRITE_SYSTEM_PROMPT,
        prompt: buildRewritePrompt(question, entityType),
        maxRetries: 1,
        providerOptions: reasoningOptions(REASONING.rewrite),
      });
      const query = res.object.search_query.trim().slice(0, 300) || question;
      return {
        query,
        usage: {
          inputTokens: res.usage.inputTokens ?? 0,
          outputTokens: res.usage.outputTokens ?? 0,
        },
      };
    } catch {
      // Rewriting is an optimisation: fall back to the raw question.
      return { query: question, usage: { inputTokens: 0, outputTokens: 0 } };
    }
  };
}

export function supabaseSearch(db: SupabaseClient): RetrievalDeps["search"] {
  return async (p) => {
    const { data, error } = await db.rpc("hybrid_search", {
      query_text: p.queryText,
      query_embedding: JSON.stringify(p.embedding),
      match_count: p.matchCount,
      filter_entity: p.entityType,
      filter_date_from: p.dateFrom ?? null,
      filter_date_to: p.dateTo ?? null,
    });
    if (error) throw new Error(`hybrid_search failed: ${error.message}`);
    return (data ?? []) as HybridRow[];
  };
}

export function supabaseSchedule(db: SupabaseClient): NonNullable<RetrievalDeps["fetchSchedule"]> {
  return async (documentId, schedule, limit) => {
    const { data, error } = await db
      .from("chunks")
      .select(
        "id, document_id, clause_ref, heading_path, page, page_end, text, entity_types, is_obligation",
      )
      .eq("document_id", documentId)
      .like("clause_ref", `${schedule}%`)
      .order("chunk_index", { ascending: true })
      .limit(limit);
    if (error) throw new Error(`schedule lookup failed: ${error.message}`);
    return (data ?? []).map((d) => ({
      ...(d as Omit<HybridRow, "score" | "vector_rank" | "text_rank">),
      score: 0,
      vector_rank: null,
      text_rank: null,
    }));
  };
}

export function supabaseDocuments(db: SupabaseClient): RetrievalDeps["fetchDocuments"] {
  return async (ids) => {
    if (!ids.length) return [];
    const { data, error } = await db
      .from("documents")
      .select("id, slug, title, doc_type, issue_date, source_url")
      .in("id", ids);
    if (error) throw new Error(`documents lookup failed: ${error.message}`);
    return (data ?? []).map((d) => ({
      id: d.id as string,
      slug: d.slug as string,
      title: d.title as string,
      docType: d.doc_type as string,
      issueDate: (d.issue_date as string | null) ?? null,
      sourceUrl: (d.source_url as string | null) ?? null,
    }));
  };
}

export function embedderAdapter(embedder: Embedder): RetrievalDeps["embed"] {
  return async (text) => {
    const { embeddings, tokens } = await embedder.embed([text]);
    return { embedding: embeddings[0], tokens };
  };
}
