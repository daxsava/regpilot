import { describe, expect, it } from "vitest";
import { chunkDocument, estimateTokens, formatClauseRef } from "@/lib/ingest/chunker";
import { cleanPages, isMostlyDevanagari } from "@/lib/ingest/pdf";

// Synthetic text shaped like an IFSCA regulation PDF (not a real regulation).
const REGULATION_PAGES = [
  `INTERNATIONAL FINANCIAL SERVICES CENTRES AUTHORITY
NOTIFICATION
Gandhinagar, the 1st day of January, 2025
CHAPTER I
PRELIMINARY
1. Short title and commencement.—(1) These regulations may be called the Example Regulations, 2025.
(2) They shall come into force on the date of their publication.
2. Definitions.—(1) In these regulations, unless the context otherwise requires,—
(a) "Act" means the International Financial Services Centres Authority Act, 2019;
(b) "Authority" means the International Financial Services Centres Authority;
(i) established under section 4;
(ii) of the Act;
(c) "entity" means a fund management entity.
1`,
  `INTERNATIONAL FINANCIAL SERVICES CENTRES AUTHORITY
CHAPTER II
REGISTRATION
3. Registration.—(1) No person shall act as a fund management entity without a certificate of registration.
(2) An applicant shall make an application in Form A
along with the fee specified in the Schedule.
(3) The Authority may require the applicant to furnish further information.
4. Net worth.—An entity shall maintain a net worth of not less than USD 500,000 at all times.
2`,
  `INTERNATIONAL FINANCIAL SERVICES CENTRES AUTHORITY
5. Principal officer.—(1) Every entity shall appoint a principal officer.
(2) The principal officer shall be based in the IFSC.
FIRST SCHEDULE
FEES
1. Application fee of USD 1,000.
2. Registration fee of USD 5,000.
3`,
];

const CIRCULAR_PAGES = [
  `CIRCULAR
Subject: Reporting of transactions
1. Background
The Authority has reviewed the reporting framework for regulated entities.
2. Applicability
This circular applies to all IFSC Banking Units.
3. Reporting requirements
3.1 Every IBU shall submit a monthly return within 7 days of month end.
3.2 The return shall be submitted through the online portal.
(a) Returns shall be signed by the principal officer.
(b) Late filing shall attract a penalty.
4. This circular comes into force with immediate effect.`,
];

function chunksOf(pages: string[], docType: "regulation" | "circular" | "faq" | "other") {
  return chunkDocument(cleanPages(pages), { docType });
}

describe("cleanPages", () => {
  it("drops page numbers and repeated running headers", () => {
    const lines = cleanPages(REGULATION_PAGES);
    const texts = lines.map((l) => l.text);
    expect(texts).not.toContain("1");
    expect(texts).not.toContain("INTERNATIONAL FINANCIAL SERVICES CENTRES AUTHORITY");
  });

  it("keeps page numbers on lines", () => {
    const lines = cleanPages(REGULATION_PAGES);
    expect(lines.find((l) => l.text.startsWith("3. Registration"))?.page).toBe(2);
  });

  it("re-joins hyphenated words across lines", () => {
    const lines = cleanPages(["The entity shall obli-\ngations comply."]);
    expect(lines.map((l) => l.text).join(" ")).toContain("obligations comply.");
  });

  it("detects mostly-Hindi lines", () => {
    expect(isMostlyDevanagari("अंतर्राष्ट्रीय वित्तीय सेवा केंद्र प्राधिकरण")).toBe(true);
    expect(isMostlyDevanagari("IFSCA (Fund Management) Regulations")).toBe(false);
  });
});

describe("chunkDocument: regulations", () => {
  const chunks = chunksOf(REGULATION_PAGES, "regulation");
  const byRef = new Map(chunks.map((c) => [c.clauseRef, c]));

  it("produces one chunk per sub-regulation with clause references", () => {
    expect(byRef.has("Regulation 1(1)")).toBe(true);
    expect(byRef.has("Regulation 1(2)")).toBe(true);
    expect(byRef.has("Regulation 3(1)")).toBe(true);
    expect(byRef.has("Regulation 3(2)")).toBe(true);
    expect(byRef.has("Regulation 3(3)")).toBe(true);
    expect(byRef.has("Regulation 5(2)")).toBe(true);
  });

  it("keeps clauses (a)(b)(c) and roman sub-clauses inside their sub-regulation", () => {
    const defs = byRef.get("Regulation 2(1)");
    expect(defs).toBeDefined();
    expect(defs!.text).toContain('(a) "Act" means');
    expect(defs!.text).toContain("(ii) of the Act;");
    expect(defs!.text).toContain('(c) "entity" means');
  });

  it("handles a regulation with no sub-regulations", () => {
    const nw = byRef.get("Regulation 4");
    expect(nw?.text).toContain("net worth of not less than USD 500,000");
  });

  it("records the heading path with chapter and regulation titles", () => {
    expect(byRef.get("Regulation 3(1)")!.headingPath).toEqual([
      "Chapter II — REGISTRATION",
      "Regulation 3 — Registration",
    ]);
  });

  it("records page numbers, including chunks that span lines", () => {
    expect(byRef.get("Regulation 3(2)")!.page).toBe(2);
    expect(byRef.get("Regulation 5(1)")!.page).toBe(3);
    expect(byRef.get("Regulation 3(2)")!.text).toContain("Form A along with the fee");
  });

  it("does not lose any obligation text", () => {
    const all = chunks.map((c) => c.text).join(" ");
    expect(all).toContain("No person shall act as a fund management entity");
    expect(all).toContain("Every entity shall appoint a principal officer.");
  });

  it("restarts numbering inside schedules", () => {
    const fees = chunks.filter((c) => c.clauseRef?.startsWith("First Schedule"));
    expect(fees.length).toBeGreaterThan(0);
    expect(fees.map((c) => c.text).join(" ")).toContain("Registration fee of USD 5,000");
    expect(fees.map((c) => c.clauseRef)).toContain("First Schedule, Para 2");
  });

  it("assigns sequential chunk indexes and marks chunks structured", () => {
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
    expect(chunks.filter((c) => c.clauseRef).every((c) => c.structured)).toBe(true);
  });
});

describe("chunkDocument: circulars", () => {
  const chunks = chunksOf(CIRCULAR_PAGES, "circular");
  const refs = chunks.map((c) => c.clauseRef);

  it("uses Para references for numbered and decimal paragraphs", () => {
    expect(refs).toContain("Para 2");
    expect(refs).toContain("Para 3.1");
    expect(refs).toContain("Para 3.2");
    expect(refs).toContain("Para 4");
  });

  it("keeps clauses under their decimal paragraph", () => {
    const p = chunks.find((c) => c.clauseRef === "Para 3.2")!;
    expect(p.text).toContain("(b) Late filing shall attract a penalty.");
  });

  it("puts heading-only paragraph titles in the heading path", () => {
    const p = chunks.find((c) => c.clauseRef === "Para 2")!;
    expect(p.headingPath).toEqual(["Para 2 — Applicability"]);
    expect(p.text).toBe("This circular applies to all IFSC Banking Units.");
  });
});

describe("chunkDocument: fallback and splitting", () => {
  it("falls back to overlapping windows when there is no structure", () => {
    const words = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel"];
    const pages = Array.from({ length: 4 }, (_, p) =>
      Array.from(
        { length: 40 },
        (_, i) =>
          `Entity ${words[(p + i) % 8]} ${words[i % 7]} should keep records of client communications.`,
      ).join("\n"),
    );
    const chunks = chunksOf(pages, "other");
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => !c.structured && c.clauseRef === null)).toBe(true);
    expect(chunks.every((c) => c.tokenCount <= 820)).toBe(true);
    // Overlap: the second window starts before the first ends.
    const firstEnd = chunks[0].text.slice(-60);
    expect(chunks[1].text).toContain(firstEnd.trim().slice(-30));
  });

  it("splits an oversized sub-regulation at clause boundaries with clause ranges", () => {
    const longClause = (l: string) =>
      `(${l}) ${"the entity shall maintain adequate systems and controls ".repeat(12)}`;
    const pages = [
      [
        "1. Scope.—(1) These rules apply.",
        "(2) An entity shall:",
        ...["a", "b", "c", "d", "e", "f"].map(longClause),
        "2. Other.—Text.",
      ].join("\n"),
    ];
    const chunks = chunkDocument(cleanPages(pages), { docType: "regulation", maxTokens: 400 });
    const split = chunks.filter((c) => c.clauseRef?.startsWith("Regulation 1(2)"));
    expect(split.length).toBeGreaterThan(1);
    expect(split[0].clauseRef).toMatch(/^Regulation 1\(2\)\(a\)/);
    expect(split.every((c) => c.tokenCount <= 400)).toBe(true);
  });
});

describe("formatClauseRef", () => {
  const section = { num: "5", title: null };
  it("formats by document type", () => {
    const seg = { top: null, topIsSchedule: false, section, sub: "2" };
    expect(formatClauseRef("regulation", seg, ["a"])).toBe("Regulation 5(2)(a)");
    expect(formatClauseRef("circular", seg)).toBe("Para 5(2)");
    expect(formatClauseRef("faq", { ...seg, sub: null })).toBe("Q5");
    expect(formatClauseRef("regulation", seg, ["a", "d"])).toBe("Regulation 5(2)(a)–(d)");
  });

  it("returns null for preamble text", () => {
    expect(
      formatClauseRef("regulation", { top: null, topIsSchedule: false, section: null, sub: null }),
    ).toBeNull();
  });
});

describe("estimateTokens", () => {
  it("approximates 4 chars per token", () => {
    expect(estimateTokens("abcd".repeat(10))).toBe(10);
  });
});

describe("real IFSCA layouts", () => {
  it("ignores wrapped cross-references that start with lowercase 'regulation N'", () => {
    const chunks = chunksOf(
      [
        `CHAPTER I
PRELIMINARY
3. Registration Requirement
(1) An applicant shall be eligible under
regulation 5 of these regulations, provided it meets the criteria.
(2) The Authority may grant registration.
CHAPTER II
PRUDENTIAL REQUIREMENTS
4. Applicable prudential regulations
(1) The prudential regulations shall be specified by the Authority.
(2) A Finance Company shall maintain a minimum capital ratio.`,
      ],
      "regulation",
    );
    const refs = chunks.map((c) => c.clauseRef);
    expect(refs).toContain("Regulation 3(1)");
    expect(refs).toContain("Regulation 4(1)");
    expect(refs).toContain("Regulation 4(2)");
    expect(refs.some((r) => r?.startsWith("Regulation 5"))).toBe(false);
    expect(chunks.find((c) => c.clauseRef === "Regulation 4(1)")?.headingPath).toContain(
      "Regulation 4 — Applicable prudential regulations",
    );
  });

  it("attaches a heading line that precedes 'N. (1) …' to that regulation", () => {
    const chunks = chunksOf(
      [
        `CHAPTER I
PRELIMINARY
Short title and commencement
1. (1) These regulations shall be called the Example Regulations, 2025.
(2) These regulations shall come into force on publication.
Definitions
2. (1) In these regulations, unless the context otherwise requires, -
(a) "Act" means the Act.`,
      ],
      "regulation",
    );
    expect(chunks.every((c) => c.clauseRef !== null)).toBe(true);
    expect(chunks.map((c) => c.clauseRef)).toEqual(
      expect.arrayContaining(["Regulation 1(1)", "Regulation 1(2)", "Regulation 2(1)"]),
    );
    expect(chunks.find((c) => c.clauseRef === "Regulation 1(1)")?.headingPath).toContain(
      "Regulation 1 — Short title and commencement",
    );
    expect(chunks.some((c) => c.text.trim() === "Short title and commencement")).toBe(false);
  });
});
