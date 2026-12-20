import "server-only";
import { isEntityTypeId } from "./entities";
import type { EvalRunRow } from "./eval-types";
import type { SourceDocument } from "./schemas";
import { supabaseAdmin, supabasePublic } from "./supabase";

/** Result wrapper so pages can render a friendly state when the DB isn't configured. */
export type DataResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function safe<T>(fn: () => Promise<T>): Promise<DataResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const notConfigured = message.startsWith("Missing environment variable");
    (notConfigured ? console.warn : console.error)(
      JSON.stringify({ event: "data_error", message }),
    );
    return {
      ok: false,
      error: notConfigured
        ? "The database isn't configured yet. Add Supabase keys to .env.local (see .env.example)."
        : "Couldn't load data from the database.",
    };
  }
}

export interface DocumentRow extends SourceDocument {
  pageCount: number;
}

function mapDoc(d: Record<string, unknown>): DocumentRow {
  return {
    id: d.id as string,
    slug: d.slug as string,
    title: d.title as string,
    docType: d.doc_type as string,
    issueDate: (d.issue_date as string | null) ?? null,
    sourceUrl: (d.source_url as string | null) ?? null,
    pageCount: (d.page_count as number) ?? 0,
  };
}

const DOC_COLUMNS = "id, slug, title, doc_type, issue_date, source_url, page_count";

export function listDocuments(): Promise<DataResult<DocumentRow[]>> {
  return safe(async () => {
    const { data, error } = await supabasePublic()
      .from("documents")
      .select(DOC_COLUMNS)
      .order("issue_date", { ascending: false, nullsFirst: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map(mapDoc);
  });
}

export interface ObligationRow {
  chunkId: string;
  clauseRef: string | null;
  headingPath: string[];
  page: number;
  pageEnd: number;
  text: string;
  entityTypes: string[];
  confidence: number;
  chunkIndex: number;
  document: DocumentRow;
}

/** Obligations tagged for an entity type (or for all entities). */
export function listObligations(entityType: string): Promise<DataResult<ObligationRow[]>> {
  return safe(async () => {
    if (!isEntityTypeId(entityType)) throw new Error("Unknown entity type");
    const db = supabasePublic();
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from("chunks")
        .select(
          `id, clause_ref, heading_path, page, page_end, text, entity_types, tag_confidence, chunk_index, documents!inner(${DOC_COLUMNS})`,
        )
        .eq("is_obligation", true)
        .overlaps("entity_types", [entityType, "all"])
        .order("chunk_index", { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    return rows.map((r) => ({
      chunkId: r.id as string,
      clauseRef: (r.clause_ref as string | null) ?? null,
      headingPath: (r.heading_path as string[]) ?? [],
      page: r.page as number,
      pageEnd: r.page_end as number,
      text: r.text as string,
      entityTypes: (r.entity_types as string[]) ?? [],
      confidence: (r.tag_confidence as number) ?? 0,
      chunkIndex: r.chunk_index as number,
      document: mapDoc(r.documents as Record<string, unknown>),
    }));
  });
}

/** Entity tags of a document's obligation chunks (for "affected entity types"). */
export function documentEntityTags(documentId: string): Promise<DataResult<string[]>> {
  return safe(async () => {
    const { data, error } = await supabasePublic()
      .from("chunks")
      .select("entity_types")
      .eq("document_id", documentId)
      .eq("is_obligation", true);
    if (error) throw new Error(error.message);
    return [...new Set((data ?? []).flatMap((r) => (r.entity_types as string[]) ?? []))];
  });
}

export function latestEvalRun(): Promise<DataResult<EvalRunRow | null>> {
  return safe(async () => {
    const { data, error } = await supabaseAdmin()
      .from("eval_runs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as EvalRunRow | null) ?? null;
  });
}
