import { describe, expect, it } from "vitest";
import {
  bestQuoteSimilarity,
  extractReferences,
  isReferenceSupported,
  normalizeText,
  pruneAnswer,
  quoteScore,
  relinkCitations,
  validateAnswer,
} from "@/lib/validate";
import { clone, REFUSAL_ANSWER, V_SOURCES, VALID_ANSWER } from "../fixtures/sources";

const S1 = V_SOURCES[0];

function codes(answer = VALID_ANSWER) {
  return validateAnswer(answer, V_SOURCES).errors.map((e) => e.code);
}

describe("normalizeText", () => {
  it("unifies quotes, dashes, case, punctuation and whitespace", () => {
    expect(normalizeText("The  “Authority”—shall\nreport;")).toBe("the authority shall report");
    expect(normalizeText("ﬁnancial")).toBe("financial"); // NFKC ligature
  });
});

describe("quote matching", () => {
  it("matches exact substrings", () => {
    expect(bestQuoteSimilarity("net worth of not less than USD 500,000", S1.text)).toBe(1);
  });

  it("ignores whitespace, line breaks, punctuation and smart quotes", () => {
    const q = "maintain it at all times. (a) The net   worth shall be computed";
    expect(bestQuoteSimilarity(q, S1.text)).toBe(1);
    expect(bestQuoteSimilarity("“The entity shall report any shortfall”", S1.text)).toBe(1);
  });

  it("tolerates a minor typo above the threshold", () => {
    const s = bestQuoteSimilarity("The entity shall report any shortfal to the Authority", S1.text);
    expect(s).toBeGreaterThanOrEqual(0.9);
    expect(s).toBeLessThan(1);
  });

  it("rejects paraphrases and invented text", () => {
    expect(
      bestQuoteSimilarity("The firm must keep capital of half a million dollars", S1.text),
    ).toBeLessThan(0.9);
    expect(
      bestQuoteSimilarity(
        "The entity shall report any shortfall to SEBI within thirty days",
        S1.text,
      ),
    ).toBeLessThan(0.9);
  });

  it("checks each part of an ellipsis quote separately", () => {
    expect(
      quoteScore("An applicant seeking registration ... shall maintain it at all times", S1.text),
    ).toBe(1);
    expect(
      quoteScore("An applicant seeking registration ... shall pay a fee of USD 10", S1.text),
    ).toBeLessThan(0.9);
  });
});

describe("extractReferences", () => {
  it("finds clause references in several styles", () => {
    const refs = extractReferences("See Regulation 5(2)(a), para 3.1, clause 7 and 12(1).");
    expect(refs.filter((r) => r.kind === "clause").map((r) => r.canonical)).toEqual([
      "5(2)(a)",
      "3.1",
      "7",
      "12(1)",
    ]);
  });

  it("does not treat amounts or years as clauses", () => {
    expect(extractReferences("USD 500,000 by 2025 within 7 days")).toEqual([]);
  });

  it("finds regulation names and headings", () => {
    const refs = extractReferences(
      "Under the IFSCA (Fund Management) Regulations, 2025, Chapter II applies.",
    );
    expect(refs.map((r) => r.kind).sort()).toEqual(["heading", "name"]);
  });
});

describe("isReferenceSupported", () => {
  const ref = (t: string) => extractReferences(t)[0];
  it("accepts exact, broader and narrower clause references", () => {
    expect(isReferenceSupported(ref("Regulation 5(2)"), [S1])).toBe(true);
    expect(isReferenceSupported(ref("Regulation 5"), [S1])).toBe(true);
    expect(isReferenceSupported(ref("Regulation 5(2)(b)"), [S1])).toBe(true);
  });

  it("rejects different clauses, including prefix look-alikes", () => {
    expect(isReferenceSupported(ref("Regulation 6"), [S1])).toBe(false);
    expect(isReferenceSupported(ref("Regulation 52"), [S1])).toBe(false);
  });

  it("accepts cross-references written in the clause text", () => {
    expect(isReferenceSupported(ref("regulation 14"), [V_SOURCES[1]])).toBe(true);
  });

  it("checks regulation names against the cited document title", () => {
    expect(isReferenceSupported(ref("IFSCA (Fund Management) Regulations, 2025"), [S1])).toBe(true);
    expect(isReferenceSupported(ref("IFSCA (Banking) Regulations, 2020"), [S1])).toBe(false);
  });
});

describe("validateAnswer", () => {
  it("passes a fully valid answer", () => {
    const r = validateAnswer(VALID_ANSWER, V_SOURCES);
    expect(r.errors).toEqual([]);
    expect(r.valid).toBe(true);
    expect(r.claims.every((c) => c.valid && c.keepable)).toBe(true);
  });

  it("passes a refusal with no claims", () => {
    expect(validateAnswer(REFUSAL_ANSWER, V_SOURCES).valid).toBe(true);
  });

  it("accepts source ids case-insensitively", () => {
    const a = clone(VALID_ANSWER);
    a.claims[0].citations[0].chunk_id = "s1";
    expect(codes(a)).toEqual([]);
  });

  it("flags unknown source ids", () => {
    const a = clone(VALID_ANSWER);
    a.claims[0].citations[0].chunk_id = "S9";
    const r = validateAnswer(a, V_SOURCES);
    expect(r.errors[0]).toMatchObject({ code: "unknown_source", claimIndex: 0, citationIndex: 0 });
    expect(r.errors[0].message).toContain("Valid sources: S1, S2, S3");
  });

  it("flags quotes not found in the cited source (even if in another source)", () => {
    const a = clone(VALID_ANSWER);
    a.claims[0].citations[0] = { chunk_id: "S2", quote: "net worth of not less than USD 500,000" };
    expect(codes(a)).toContain("quote_not_found");
  });

  it("flags too-short quotes", () => {
    const a = clone(VALID_ANSWER);
    a.claims[0].citations[0].quote = "shall";
    expect(codes(a)).toContain("quote_too_short");
  });

  it("flags claims without citations and empty claims", () => {
    const a = clone(VALID_ANSWER);
    a.claims.push(
      { text: "Entities need a licence.", citations: [] },
      { text: "  ", citations: [] },
    );
    const c = codes(a);
    expect(c).toContain("no_citations");
    expect(c).toContain("empty_claim");
  });

  it("flags clause numbers not present in the cited chunks", () => {
    const a = clone(VALID_ANSWER);
    a.claims[0].text = "Under Regulation 9(1), an applicant must have a net worth of USD 500,000.";
    const r = validateAnswer(a, V_SOURCES);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({
      code: "unsupported_reference",
      reference: "Regulation 9(1)",
    });
    expect(r.claims[0].keepable).toBe(false);
  });

  it("flags a reference supported only by an invalid citation", () => {
    const a = clone(VALID_ANSWER);
    a.claims[0].citations[0].quote = "an invented sentence that is not in the regulation at all";
    const c = codes(a);
    expect(c).toContain("quote_not_found");
    expect(c).toContain("unsupported_reference");
  });

  it("flags regulation names not in the cited documents", () => {
    const a = clone(VALID_ANSWER);
    a.claims[0].text = "The IFSCA (Banking) Regulations, 2020 require USD 500,000 of net worth.";
    expect(codes(a)).toEqual(["unsupported_reference"]);
  });

  it("checks references in the summary against all validly cited sources", () => {
    const a = clone(VALID_ANSWER);
    a.answer_summary = "Regulation 5(2) sets the net worth; Para 3.1 sets monthly reporting.";
    const r = validateAnswer(a, V_SOURCES);
    expect(r.summaryErrors.map((e) => e.reference)).toEqual(["Para 3.1"]);
    expect(r.valid).toBe(false);
  });

  it("writes actionable error messages naming the claim, citation and source", () => {
    const a = clone(VALID_ANSWER);
    a.claims[1].citations[0].quote = "The entity must tell the regulator about shortfalls promptly";
    const msg = validateAnswer(a, V_SOURCES).errors[0].message;
    expect(msg).toMatch(/^Claim 2, citation 1: quote ".*" was not found in S1/);
    expect(msg).toContain("Copy the words exactly");
  });
});

describe("pruneAnswer", () => {
  it("keeps valid answers unchanged", () => {
    const p = pruneAnswer(VALID_ANSWER, validateAnswer(VALID_ANSWER, V_SOURCES));
    expect(p).toEqual({ answer: VALID_ANSWER, removedClaims: 0, summaryRemoved: false });
  });

  it("drops invalid citations but keeps the claim when one citation is valid", () => {
    const a = clone(VALID_ANSWER);
    a.claims[0].citations.push({ chunk_id: "S7", quote: "whatever text here please" });
    const p = pruneAnswer(a, validateAnswer(a, V_SOURCES));
    expect(p.removedClaims).toBe(0);
    expect(p.answer.claims[0].citations).toHaveLength(1);
  });

  it("removes claims with no valid citation or unsupported references, and counts them", () => {
    const a = clone(VALID_ANSWER);
    a.claims.push(
      { text: "Entities must hold a licence from SEBI.", citations: [] },
      {
        text: "Regulation 40 requires annual audits.",
        citations: [
          { chunk_id: "S1", quote: "The net worth shall be computed as per the audited accounts." },
        ],
      },
    );
    const p = pruneAnswer(a, validateAnswer(a, V_SOURCES));
    expect(p.removedClaims).toBe(2);
    expect(p.answer.claims.map((c) => c.text)).toEqual(VALID_ANSWER.claims.map((c) => c.text));
  });

  it("removes a summary with unsupported references", () => {
    const a = clone(VALID_ANSWER);
    a.answer_summary = "See Regulation 77.";
    const p = pruneAnswer(a, validateAnswer(a, V_SOURCES));
    expect(p.summaryRemoved).toBe(true);
    expect(p.answer.answer_summary).toBe("");
  });
});

describe("relinkCitations", () => {
  const quote =
    "Every fund management entity shall appoint a principal officer who is based in the IFSC";
  const answerCiting = (chunkId: string, q = quote) => ({
    ...clone(VALID_ANSWER),
    claims: [
      {
        text: "An FME must appoint a principal officer based in the IFSC.",
        citations: [{ chunk_id: chunkId, quote: q }],
      },
    ],
  });
  const S2 = V_SOURCES[1];

  it("re-points a quote that matches exactly one other source, which then validates", () => {
    const { answer, relinked } = relinkCitations(answerCiting(S1.sourceId), V_SOURCES);
    expect(relinked).toBe(1);
    expect(answer.claims[0].citations[0].chunk_id).toBe(S2.sourceId);
    expect(answer.claims[0].citations[0].quote).toBe(quote);
    expect(validateAnswer(answer, V_SOURCES).valid).toBe(true);
  });

  it("leaves correct citations, unknown ids and unmatched quotes alone", () => {
    expect(relinkCitations(answerCiting(S2.sourceId), V_SOURCES).relinked).toBe(0);
    expect(relinkCitations(answerCiting("S99"), V_SOURCES).relinked).toBe(0);
    const madeUp = answerCiting(
      S1.sourceId,
      "Every entity shall keep a net worth of USD 1 at all times",
    );
    const out = relinkCitations(madeUp, V_SOURCES);
    expect(out.relinked).toBe(0);
    expect(validateAnswer(out.answer, V_SOURCES).valid).toBe(false);
  });

  it("does not guess when the quote matches several other sources", () => {
    const dup = [...V_SOURCES, { ...S2, sourceId: "S9" }];
    expect(relinkCitations(answerCiting(S1.sourceId), dup).relinked).toBe(0);
  });
});
