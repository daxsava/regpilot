import { generateObject, type LanguageModel } from "ai";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Embedder } from "./embeddings";
import { buildRewritePrompt, REWRITE_SYSTEM_PROMPT } from "./prompts";
import type { RetrievedChunk, SourceDocument } from "./schemas";
import type { TokenUsageLike } from "./answer";
import { reasoningOptions } from "@/lib/reasoning";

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
  const rows = await deps.search({
    queryText: toFullTextQuery(`${query} ${question}`),
    embedding,
    matchCount: opts.topK ?? DEFAULT_TOP_K,
    entityType,
    dateFrom: opts.dateFrom ?? null,
    dateTo: opts.dateTo ?? null,
  });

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
        providerOptions: reasoningOptions("low"),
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
