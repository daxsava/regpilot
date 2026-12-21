import { describe, expect, it, vi } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";
import { findQuoteSpans, groupCitations, segmentText } from "@/lib/highlight";
import { formatDate, pageLabel, sourceHref } from "@/lib/source-link";
import { affectedEntities, summarySourceHash, SUMMARY_SYSTEM_PROMPT } from "@/lib/summaries";
import { answerWithValidation, type GenerateAnswer } from "@/lib/answer";
import { CHUNKS, VALID_ANSWER } from "../fixtures/sources";

const TEXT = CHUNKS[0].text;

describe("findQuoteSpans", () => {
  const hl = (q: string) => findQuoteSpans(TEXT, q).map((s) => TEXT.slice(s.start, s.end));

  it("finds exact quotes at their original offsets", () => {
    expect(hl("net worth of not less than USD 500,000")).toEqual([
      "net worth of not less than USD 500,000",
    ]);
  });

  it("ignores case, punctuation and line breaks", () => {
    expect(hl("MAINTAIN IT AT ALL TIMES (a) the net worth")).toEqual([
      "maintain it at all times.\n(a) The net worth",
    ]);
  });

  it("tolerates a typo", () => {
    expect(hl("report any shortfal to the Authority")).toEqual([
      "report any shortfall to the Authority",
    ]);
  });

  it("returns one span per ellipsis part, in order", () => {
    expect(hl("An applicant seeking registration … within seven days")).toEqual([
      "An applicant seeking registration",
      "within seven days",
    ]);
  });

  it("returns nothing for unrelated text", () => {
    expect(hl("the corporate tax rate is nine percent")).toEqual([]);
  });
});

describe("segmentText", () => {
  it("splits text into highlighted and plain parts, skipping overlaps", () => {
    expect(
      segmentText("abcdefgh", [
        { start: 2, end: 4 },
        { start: 3, end: 5 },
        { start: 6, end: 8 },
      ]),
    ).toEqual([
      { text: "ab", highlight: false },
      { text: "cd", highlight: true },
      { text: "ef", highlight: false },
      { text: "gh", highlight: true },
    ]);
  });
});

describe("csv", () => {
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(3)).toBe("3");
  });

  it("neutralises spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-1+2")).toBe("'-1+2");
  });

  it("builds CRLF rows with a header", () => {
    expect(toCsv(["A", "B"], [[1, "x,y"]])).toBe('A,B\r\n1,"x,y"\r\n');
  });
});

describe("source links", () => {
  it("adds the page anchor to PDF links only", () => {
    expect(sourceHref("https://ifsca.gov.in/a/b.pdf", 7)).toBe(
      "https://ifsca.gov.in/a/b.pdf#page=7",
    );
    expect(sourceHref("https://ifsca.gov.in/page", 7)).toBe("https://ifsca.gov.in/page");
    expect(sourceHref("https://ifsca.gov.in/b.pdf#page=2", 7)).toBe(
      "https://ifsca.gov.in/b.pdf#page=2",
    );
  });

  it("rejects non-http and malformed URLs", () => {
    expect(sourceHref("javascript:alert(1)")).toBeNull();
    expect(sourceHref("not a url")).toBeNull();
    expect(sourceHref(null)).toBeNull();
  });

  it("formats pages and dates", () => {
    expect(pageLabel(3, 3)).toBe("p. 3");
    expect(pageLabel(3, 5)).toBe("pp. 3–5");
    expect(formatDate("2025-02-19")).toBe("19 Feb 2025");
    expect(formatDate(null)).toBe("Undated");
  });
});

describe("circular summaries", () => {
  it("derives affected entity types from obligation tags only", () => {
    expect(
      affectedEntities([
        { entityTypes: ["ifsc_banking_unit"], isObligation: true },
        { entityTypes: ["broker_dealer"], isObligation: false },
        { entityTypes: ["all", "fintech_entity"], isObligation: true },
      ]),
    ).toEqual({ types: ["ifsc_banking_unit", "fintech_entity"], appliesToAll: true });
  });

  it("changes the cache key when chunk text or model changes", () => {
    const a = summarySourceHash([{ id: "1", text: "x" }], "m1");
    expect(summarySourceHash([{ id: "1", text: "x" }], "m1")).toBe(a);
    expect(summarySourceHash([{ id: "1", text: "y" }], "m1")).not.toBe(a);
    expect(summarySourceHash([{ id: "1", text: "x" }], "m2")).not.toBe(a);
  });

  it("validates summaries with the same pipeline and keeps change/action kinds", async () => {
    const object = {
      ...VALID_ANSWER,
      claims: VALID_ANSWER.claims.map((c, i) => ({ ...c, kind: i === 0 ? "change" : "action" })),
    };
    const generate = vi.fn<GenerateAnswer>(async () => ({
      object,
      usage: { inputTokens: 1, outputTokens: 1 },
    }));
    const { answer } = await answerWithValidation(
      { question: "Summarise", entityType: null, chunks: CHUNKS },
      generate,
      { prompt: { system: SUMMARY_SYSTEM_PROMPT, user: "circular prompt" } },
    );
    expect(generate.mock.calls[0][0].system).toBe(SUMMARY_SYSTEM_PROMPT);
    expect(generate.mock.calls[0][0].messages[0].content).toBe("circular prompt");
    expect(answer.claims.map((c) => c.kind)).toEqual(["change", "action"]);
  });
});

describe("groupCitations", () => {
  it("merges citations to the same source into one chip, keeping all quotes in order", () => {
    expect(
      groupCitations([
        { sourceNumber: 3, quote: "a" },
        { sourceNumber: 1, quote: "b" },
        { sourceNumber: 3, quote: "c" },
      ]),
    ).toEqual([
      { sourceNumber: 3, quotes: ["a", "c"] },
      { sourceNumber: 1, quotes: ["b"] },
    ]);
  });
});
