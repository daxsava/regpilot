import { describe, expect, it, vi } from "vitest";
import {
  expandScheduleReferences,
  MAX_SCHEDULE_CHUNKS,
  modelQueryRewriter,
  scheduleReferences,
  retrieve,
  toFullTextQuery,
  type HybridRow,
  type RetrievalDeps,
} from "@/lib/retrieval";
import { memoryRateLimiter, clientIp } from "@/lib/ratelimit";
import { askRequestSchema } from "@/lib/schemas";
import { DOC_FM } from "../fixtures/sources";

const row = (id: string, documentId = DOC_FM.id): HybridRow => ({
  id,
  document_id: documentId,
  clause_ref: "Regulation 5(2)",
  heading_path: ["Chapter II"],
  page: 7,
  page_end: 7,
  text: "text",
  entity_types: ["all"],
  is_obligation: true,
  score: 0.03,
  vector_rank: 1,
  text_rank: 2,
});

function deps(overrides: Partial<RetrievalDeps> = {}): RetrievalDeps {
  return {
    rewrite: vi.fn(async () => ({
      query: "net worth requirement fund management entity",
      usage: { inputTokens: 50, outputTokens: 10 },
    })),
    embed: vi.fn(async () => ({ embedding: [0.1, 0.2], tokens: 12 })),
    search: vi.fn(async () => [row("c1"), row("c2", "missing-doc")]),
    fetchDocuments: vi.fn(async () => [DOC_FM]),
    ...overrides,
  };
}

describe("toFullTextQuery", () => {
  it("ORs unique terms and strips operators and punctuation", () => {
    expect(toFullTextQuery('Net worth: "FME" -minimum or net')).toBe(
      "net or worth or fme or minimum",
    );
  });

  it("caps the number of terms", () => {
    const q = Array.from({ length: 50 }, (_, i) => `term${i}`).join(" ");
    expect(toFullTextQuery(q).split(" or ")).toHaveLength(30);
  });
});

describe("retrieve", () => {
  it("rewrites, embeds question + rewrite, filters by entity and joins documents", async () => {
    const d = deps();
    const res = await retrieve("What net worth does an FME need?", "fund_management_entity", d);

    expect(d.embed).toHaveBeenCalledWith(
      "What net worth does an FME need?\nnet worth requirement fund management entity",
    );
    expect(d.search).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "fund_management_entity",
        matchCount: 8,
        embedding: [0.1, 0.2],
      }),
    );
    expect(res.chunks.map((c) => c.id)).toEqual(["c1"]); // chunk with unknown document dropped
    expect(res.chunks[0].document.title).toBe(DOC_FM.title);
    expect(res.rewriteUsage.inputTokens).toBe(50);
    expect(res.embeddingTokens).toBe(12);
  });

  it("falls back to the raw question when rewriting fails", async () => {
    // A model object that makes generateObject throw immediately.
    const broken = {
      specificationVersion: "v3",
      provider: "x",
      modelId: "x",
      supportedUrls: {},
      doGenerate: () => {
        throw new Error("down");
      },
      doStream: () => {
        throw new Error("down");
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- minimal fake LanguageModel for a failure path
    const rewrite = modelQueryRewriter(broken as any);
    await expect(rewrite("What is the fee?", null)).resolves.toEqual({
      query: "What is the fee?",
      usage: { inputTokens: 0, outputTokens: 0 },
    });
  });
});

describe("rate limiting", () => {
  it("allows N requests per window per key, then blocks until the window slides", async () => {
    let now = 0;
    const rl = memoryRateLimiter(2, 60_000, () => now);
    expect((await rl.limit("a")).success).toBe(true);
    expect((await rl.limit("a")).success).toBe(true);
    expect((await rl.limit("a")).success).toBe(false);
    expect((await rl.limit("b")).success).toBe(true);
    now = 60_001;
    expect((await rl.limit("a")).success).toBe(true);
  });

  it("reads the client IP from proxy headers", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});

describe("askRequestSchema", () => {
  const schema = askRequestSchema(100);
  it("accepts a valid question and defaults entityType to null", () => {
    expect(schema.parse({ question: "  What is the fee?  " })).toEqual({
      question: "What is the fee?",
      entityType: null,
    });
  });

  it("rejects too short, too long and unknown entity types", () => {
    expect(schema.safeParse({ question: "Hi" }).success).toBe(false);
    expect(schema.safeParse({ question: "x".repeat(101) }).success).toBe(false);
    expect(schema.safeParse({ question: "What is the fee?", entityType: "bank" }).success).toBe(
      false,
    );
    expect(schema.safeParse({ question: 42 }).success).toBe(false);
  });
});

describe("schedule cross-references", () => {
  const ref = (over: Partial<HybridRow>): HybridRow => ({ ...row("x"), ...over });
  const schedule = (id: string, documentId = DOC_FM.id): HybridRow =>
    ref({ id, document_id: documentId, clause_ref: "Second Schedule", text: "USD 75,000" });

  it("finds schedule references in clause text", () => {
    expect(
      scheduleReferences(
        "as specified in Second Schedule and the second schedule, see Fifth Schedule",
      ),
    ).toEqual(["Second Schedule", "Fifth Schedule"]);
    expect(scheduleReferences("scheduled meetings")).toEqual([]);
  });

  it("adds the referenced schedule from the same document, after the ranked hits", async () => {
    const fetchSchedule = vi.fn(async () => [schedule("s1"), schedule("s2")]);
    const rows = [ref({ id: "r8", text: "net worth as specified in Second Schedule" })];
    const out = await expandScheduleReferences(rows, fetchSchedule);
    expect(fetchSchedule).toHaveBeenCalledWith(DOC_FM.id, "Second Schedule", 2);
    expect(out.map((r) => r.id)).toEqual(["r8", "s1", "s2"]);
    expect(out[1].score).toBe(0);
  });

  it("skips schedules already retrieved and caps the extra chunks", async () => {
    const already = [
      ref({ id: "r1", text: "see Second Schedule, Third Schedule, Fourth Schedule" }),
      schedule("s0"),
    ];
    const fetchSchedule = vi.fn(async (_d: string, name: string) => [
      ref({ id: `${name}-a`, clause_ref: name }),
      ref({ id: `${name}-b`, clause_ref: name }),
    ]);
    const out = await expandScheduleReferences(already, fetchSchedule);
    expect(fetchSchedule).not.toHaveBeenCalledWith(DOC_FM.id, "Second Schedule", 2);
    expect(out.length - already.length).toBe(MAX_SCHEDULE_CHUNKS);
  });

  it("retrieve() uses fetchSchedule when provided", async () => {
    const d = deps({
      search: vi.fn(async () => [ref({ id: "r8", text: "as per the Second Schedule" })]),
      fetchSchedule: vi.fn(async () => [schedule("s1")]),
    });
    const res = await retrieve("net worth?", null, d);
    expect(res.chunks.map((c) => c.id)).toEqual(["r8", "s1"]);
  });
});
