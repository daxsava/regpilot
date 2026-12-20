/**
 * Evaluation helpers (pure): question schema, retrieval-hit check, metric
 * aggregation, and an independent re-check of what users are shown.
 */
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { entityTypeSchema } from "./entities";
import type { EvalMetrics, EvalQuestionResult } from "./eval-types";
import type { FinalAnswer, ModelAnswer, RetrievedChunk } from "./schemas";
import { extractReferences, validateAnswer, type ValidationSource } from "./validate";

export const evalQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(5),
  entity_type: entityTypeSchema.nullable().default(null),
  expected_document: z.string().nullable().default(null), // document slug
  expected_clause_ref: z.string().nullable().default(null),
  answerable: z.boolean(),
  notes: z.string().optional(),
});
export type EvalQuestion = z.infer<typeof evalQuestionSchema>;

export const evalFileSchema = z.object({
  _readme: z.string().optional(),
  questions: z.array(evalQuestionSchema).min(1),
});

export function parseEvalFile(raw: unknown): EvalQuestion[] {
  const { questions } = evalFileSchema.parse(raw);
  const ids = new Set<string>();
  for (const q of questions) {
    if (ids.has(q.id)) throw new Error(`Duplicate eval question id: ${q.id}`);
    ids.add(q.id);
    if (q.answerable && !q.expected_document && !q.expected_clause_ref) {
      throw new Error(`Question ${q.id} is answerable but has no expected document or clause`);
    }
  }
  return questions;
}

export async function loadEvalQuestions(path: string): Promise<EvalQuestion[]> {
  return parseEvalFile(JSON.parse(await readFile(path, "utf8")));
}

function clauseCanonicals(ref: string | null): string[] {
  if (!ref) return [];
  return extractReferences(ref)
    .filter((r) => r.kind === "clause" && r.canonical)
    .map((r) => r.canonical!);
}

function nestedMatch(a: string, b: string): boolean {
  return (
    a === b ||
    b.startsWith(a + "(") ||
    b.startsWith(a + ".") ||
    a.startsWith(b + "(") ||
    a.startsWith(b + ".")
  );
}

/**
 * Did retrieval surface the expected clause? Matches the document slug (if
 * given) and the clause number, allowing parent/child clauses ("5(2)" vs "5(2)(a)").
 * Returns null when the question has no expectation (unanswerable).
 */
export function isRetrievalHit(
  q: Pick<EvalQuestion, "expected_document" | "expected_clause_ref">,
  retrieved: Pick<RetrievedChunk, "clauseRef" | "document">[],
): boolean | null {
  if (!q.expected_document && !q.expected_clause_ref) return null;
  const expected = clauseCanonicals(q.expected_clause_ref);
  return retrieved.some((c) => {
    if (q.expected_document && c.document.slug !== q.expected_document) return false;
    if (!expected.length) return true;
    const got = clauseCanonicals(c.clauseRef);
    return expected.some((e) => got.some((g) => nestedMatch(e, g)));
  });
}

/**
 * Independent re-check of the final answer the user sees: rebuild a model-shaped
 * answer from the client payload and validate it against the cited source texts.
 */
export function verifyShownAnswer(answer: FinalAnswer): boolean {
  if (answer.status === "not_found") return true;
  const sources: ValidationSource[] = answer.sources.map((s) => ({
    sourceId: `S${s.number}`,
    text: s.text,
    clauseRef: s.clauseRef,
    headingPath: s.headingPath,
    documentTitle: s.document.title,
  }));
  const asModel: ModelAnswer = {
    answer_summary: answer.summary ?? "",
    claims: answer.claims.map((c) => ({
      text: c.text,
      citations: c.citations.map((ct) => ({ chunk_id: `S${ct.sourceNumber}`, quote: ct.quote })),
    })),
    confidence: answer.confidence,
    not_covered: answer.notCovered,
  };
  return validateAnswer(asModel, sources).valid;
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

const share = (num: number, den: number) => (den === 0 ? Number.NaN : num / den);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export interface ScoredResult extends EvalQuestionResult {
  /** Model was called (retrieval found something and the run didn't crash). */
  modelCalled: boolean;
  shownValid: boolean;
}

export function computeMetrics(results: ScoredResult[]): EvalMetrics {
  const ok = results.filter((r) => r.status !== "error");
  const answerable = ok.filter((r) => r.answerable);
  const unanswerable = ok.filter((r) => !r.answerable);
  const called = ok.filter((r) => r.modelCalled);
  const withExpectation = answerable.filter((r) => r.retrievalHit !== null);

  return {
    questionCount: results.length,
    answerableCount: results.filter((r) => r.answerable).length,
    unanswerableCount: results.filter((r) => !r.answerable).length,
    citationValidityBeforeRepair: share(
      called.filter((r) => r.firstPassValid).length,
      called.length,
    ),
    citationValidityAfterRepair: share(called.filter((r) => r.finalValid).length, called.length),
    citationValidityShown: share(ok.filter((r) => r.shownValid).length, ok.length),
    retrievalHitRate: share(
      withExpectation.filter((r) => r.retrievalHit).length,
      withExpectation.length,
    ),
    correctRefusalRate: share(
      unanswerable.filter((r) => r.status === "not_found").length,
      unanswerable.length,
    ),
    answerRate: share(answerable.filter((r) => r.status === "answered").length, answerable.length),
    avgRepairAttempts: mean(called.map((r) => r.repairAttempts)),
    avgRemovedStatements: mean(ok.map((r) => r.removedCount)),
    avgLatencyMs: Math.round(mean(ok.map((r) => r.latencyMs))),
    p95LatencyMs: Math.round(
      percentile(
        ok.map((r) => r.latencyMs),
        95,
      ),
    ),
    avgCostUSD: mean(ok.map((r) => r.costUSD)),
    totalCostUSD: results.reduce((a, r) => a + r.costUSD, 0),
    errorCount: results.length - ok.length,
  };
}

const fmtPct = (v: number) => (Number.isNaN(v) ? "n/a" : `${(v * 100).toFixed(0)}%`);

/** Markdown summary for README / PR descriptions. */
export function metricsMarkdown(m: EvalMetrics, meta: { date: string; models: string }): string {
  return [
    `Evaluation on ${m.questionCount} questions (${m.answerableCount} answerable, ${m.unanswerableCount} unanswerable), ${meta.date}, ${meta.models}.`,
    "",
    "| Metric | First draft | After repair loop | Shown to user |",
    "| --- | --- | --- | --- |",
    `| Answers with all citations valid | ${fmtPct(m.citationValidityBeforeRepair)} | ${fmtPct(m.citationValidityAfterRepair)} | ${fmtPct(m.citationValidityShown)} |`,
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Retrieval hit rate (expected clause in top 8) | ${fmtPct(m.retrievalHitRate)} |`,
    `| Correct refusals (unanswerable questions declined) | ${fmtPct(m.correctRefusalRate)} |`,
    `| Answer rate (answerable questions answered) | ${fmtPct(m.answerRate)} |`,
    `| Average repair attempts | ${m.avgRepairAttempts.toFixed(2)} |`,
    `| Average unverified statements removed | ${m.avgRemovedStatements.toFixed(2)} |`,
    `| Average / p95 latency | ${(m.avgLatencyMs / 1000).toFixed(1)} s / ${(m.p95LatencyMs / 1000).toFixed(1)} s |`,
    `| Average cost per answer | $${m.avgCostUSD.toFixed(4)} |`,
    `| Errors | ${m.errorCount} |`,
  ].join("\n");
}
