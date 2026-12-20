import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeMetrics,
  isRetrievalHit,
  metricsMarkdown,
  parseEvalFile,
  percentile,
  verifyShownAnswer,
  type ScoredResult,
} from "@/lib/eval";
import type { FinalAnswer, SourceDocument } from "@/lib/schemas";
import { NOT_FOUND_MESSAGE } from "@/lib/schemas";

const doc = (slug: string): SourceDocument => ({
  id: slug,
  slug,
  title: slug,
  docType: "regulation",
  issueDate: null,
  sourceUrl: null,
});

describe("eval question file", () => {
  it("parses the shipped template", () => {
    const raw = JSON.parse(
      readFileSync(path.join(process.cwd(), "data/eval/questions.json"), "utf8"),
    );
    const qs = parseEvalFile(raw);
    expect(qs.length).toBeGreaterThanOrEqual(5);
    expect(qs.some((q) => !q.answerable)).toBe(true);
  });

  it("rejects duplicate ids and answerable questions without expectations", () => {
    const q = { id: "a", question: "What is it?", answerable: false };
    expect(() => parseEvalFile({ questions: [q, q] })).toThrow(/Duplicate/);
    expect(() => parseEvalFile({ questions: [{ ...q, answerable: true }] })).toThrow(/no expected/);
  });

  it("rejects unknown entity types", () => {
    expect(() =>
      parseEvalFile({
        questions: [{ id: "a", question: "What is it?", answerable: false, entity_type: "bank" }],
      }),
    ).toThrow();
  });
});

describe("isRetrievalHit", () => {
  const chunks = [
    { clauseRef: "Regulation 5(2)(a)", document: doc("fm") },
    { clauseRef: "Para 3.1", document: doc("circ") },
  ];

  it("matches parent and child clauses in the right document", () => {
    expect(
      isRetrievalHit({ expected_document: "fm", expected_clause_ref: "Regulation 5" }, chunks),
    ).toBe(true);
    expect(
      isRetrievalHit(
        { expected_document: "fm", expected_clause_ref: "Regulation 5(2)(a)(i)" },
        chunks,
      ),
    ).toBe(true);
    expect(
      isRetrievalHit({ expected_document: "circ", expected_clause_ref: "Para 3" }, chunks),
    ).toBe(true);
  });

  it("does not match a different clause or document", () => {
    expect(
      isRetrievalHit({ expected_document: "fm", expected_clause_ref: "Regulation 52" }, chunks),
    ).toBe(false);
    expect(
      isRetrievalHit({ expected_document: "other", expected_clause_ref: "Regulation 5" }, chunks),
    ).toBe(false);
  });

  it("matches on the document alone when no clause is expected", () => {
    expect(isRetrievalHit({ expected_document: "circ", expected_clause_ref: null }, chunks)).toBe(
      true,
    );
    expect(isRetrievalHit({ expected_document: null, expected_clause_ref: null }, chunks)).toBe(
      null,
    );
  });
});

describe("verifyShownAnswer", () => {
  const text =
    "(2) An applicant shall have a net worth of not less than USD 500,000 at the time of application.";
  const answer = (
    quote: string,
    claim = "The net worth must be at least USD 500,000.",
  ): FinalAnswer => ({
    status: "answered",
    summary: "Net worth must be at least USD 500,000.",
    claims: [{ text: claim, citations: [{ chunkId: "c1", sourceNumber: 1, quote }] }],
    confidence: "high",
    notCovered: null,
    removedCount: 0,
    sources: [
      {
        number: 1,
        chunkId: "c1",
        clauseRef: "Regulation 5(2)",
        headingPath: [],
        page: 1,
        pageEnd: 1,
        text,
        document: doc("fm"),
      },
    ],
  });

  it("accepts answers whose quotes are in the cited source", () => {
    expect(verifyShownAnswer(answer("net worth of not less than USD 500,000"))).toBe(true);
  });

  it("rejects a quote that isn't in the source", () => {
    expect(verifyShownAnswer(answer("net worth of not less than USD 900,000 always"))).toBe(false);
  });

  it("rejects an uncited clause reference", () => {
    expect(
      verifyShownAnswer(
        answer("net worth of not less than USD 500,000", "Under Regulation 9 it is USD 500,000."),
      ),
    ).toBe(false);
  });

  it("treats refusals as valid", () => {
    expect(
      verifyShownAnswer({
        status: "not_found",
        summary: NOT_FOUND_MESSAGE,
        claims: [],
        confidence: "low",
        notCovered: null,
        removedCount: 0,
        sources: [],
      }),
    ).toBe(true);
  });
});

describe("computeMetrics", () => {
  const r = (over: Partial<ScoredResult>): ScoredResult => ({
    question: "q",
    entityType: null,
    answerable: true,
    expectedDocument: "fm",
    expectedClauseRef: null,
    status: "answered",
    retrievalHit: true,
    firstPassValid: true,
    finalValid: true,
    repairAttempts: 0,
    removedCount: 0,
    latencyMs: 1000,
    costUSD: 0.01,
    errorCodes: [],
    modelCalled: true,
    shownValid: true,
    ...over,
  });

  const results = [
    r({}),
    r({ firstPassValid: false, repairAttempts: 1, latencyMs: 3000 }),
    r({
      firstPassValid: false,
      finalValid: false,
      repairAttempts: 2,
      removedCount: 2,
      retrievalHit: false,
    }),
    r({ answerable: false, status: "not_found", retrievalHit: null, expectedDocument: null }),
    r({ answerable: false, status: "answered", retrievalHit: null, expectedDocument: null }),
    r({ status: "error", modelCalled: false, shownValid: false, costUSD: 0.002 }),
  ];
  const m = computeMetrics(results);

  it("measures validity before and after repair over answers the model drafted", () => {
    expect(m.citationValidityBeforeRepair).toBeCloseTo(3 / 5);
    expect(m.citationValidityAfterRepair).toBeCloseTo(4 / 5);
    expect(m.citationValidityShown).toBe(1);
  });

  it("measures retrieval, refusals and answer rate", () => {
    expect(m.retrievalHitRate).toBeCloseTo(2 / 3);
    expect(m.correctRefusalRate).toBe(0.5);
    expect(m.answerRate).toBe(1);
  });

  it("counts errors and averages cost/latency over completed runs", () => {
    expect(m.errorCount).toBe(1);
    expect(m.questionCount).toBe(6);
    expect(m.answerableCount).toBe(4);
    expect(m.avgRepairAttempts).toBeCloseTo(3 / 5);
    expect(m.avgLatencyMs).toBe(1400);
    expect(m.totalCostUSD).toBeCloseTo(0.052);
  });

  it("uses NaN for empty denominators and prints n/a", () => {
    const only = computeMetrics([r({})]);
    expect(Number.isNaN(only.correctRefusalRate)).toBe(true);
    expect(metricsMarkdown(only, { date: "2026-01-01", models: "m" })).toContain(
      "| Correct refusals (unanswerable questions declined) | n/a |",
    );
  });

  it("computes nearest-rank percentiles", () => {
    expect(percentile([5, 1, 3, 2, 4], 95)).toBe(5);
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([], 95)).toBe(0);
  });
});
