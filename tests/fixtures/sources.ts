// Fixed, synthetic regulation text for tests (not real IFSCA text).
import type { ModelAnswer, RetrievedChunk, SourceDocument } from "@/lib/schemas";
import type { ValidationSource } from "@/lib/validate";

export const DOC_FM: SourceDocument = {
  id: "doc-fm",
  slug: "example-fm-regs",
  title: "IFSCA (Fund Management) Regulations, 2025",
  docType: "regulation",
  issueDate: "2025-02-19",
  sourceUrl: "https://example.org/fm.pdf",
};

export const DOC_CIRC: SourceDocument = {
  id: "doc-circ",
  slug: "example-circular",
  title: "Circular on reporting by IFSC Banking Units",
  docType: "circular",
  issueDate: "2025-06-01",
  sourceUrl: null,
};

function chunk(
  partial: Partial<RetrievedChunk> & Pick<RetrievedChunk, "id" | "text">,
): RetrievedChunk {
  return {
    documentId: DOC_FM.id,
    clauseRef: null,
    headingPath: [],
    page: 1,
    pageEnd: 1,
    entityTypes: ["fund_management_entity"],
    isObligation: true,
    score: 0.03,
    document: DOC_FM,
    ...partial,
  };
}

export const CHUNKS: RetrievedChunk[] = [
  chunk({
    id: "11111111-1111-1111-1111-111111111111",
    clauseRef: "Regulation 5(2)",
    headingPath: ["Chapter II — Registration", "Regulation 5 — Registration"],
    page: 7,
    pageEnd: 7,
    text: "(2) An applicant seeking registration as a fund management entity shall have a net worth of not less than USD 500,000 at the time of application and shall maintain it at all times.\n(a) The net worth shall be computed as per the audited accounts.\n(b) The entity shall report any shortfall to the Authority within seven days.",
  }),
  chunk({
    id: "22222222-2222-2222-2222-222222222222",
    clauseRef: "Regulation 12(1)",
    headingPath: ["Chapter III — Obligations", "Regulation 12 — Principal officer"],
    page: 15,
    pageEnd: 15,
    text: "(1) Every fund management entity shall appoint a principal officer who is based in the IFSC, and the compliance officer shall not be the principal officer, subject to regulation 14.",
  }),
  chunk({
    id: "33333333-3333-3333-3333-333333333333",
    documentId: DOC_CIRC.id,
    document: DOC_CIRC,
    clauseRef: "Para 3.1",
    headingPath: ["Para 3 — Reporting requirements"],
    page: 2,
    pageEnd: 2,
    entityTypes: ["ifsc_banking_unit"],
    text: "3.1 Every IBU shall submit a monthly return within 7 days of the end of the month through the online portal.",
  }),
];

export const V_SOURCES: ValidationSource[] = CHUNKS.map((c, i) => ({
  sourceId: `S${i + 1}`,
  text: c.text,
  clauseRef: c.clauseRef,
  headingPath: c.headingPath,
  documentTitle: c.document.title,
}));

export const VALID_ANSWER: ModelAnswer = {
  answer_summary:
    "A fund management entity needs a net worth of at least USD 500,000 and must report shortfalls.",
  claims: [
    {
      text: "Under Regulation 5(2), an applicant must have a net worth of at least USD 500,000 and maintain it at all times.",
      citations: [
        {
          chunk_id: "S1",
          quote: "shall have a net worth of not less than USD 500,000 at the time of application",
        },
      ],
    },
    {
      text: "Any shortfall must be reported to the Authority within seven days (Regulation 5(2)(b)).",
      citations: [
        {
          chunk_id: "S1",
          quote: "The entity shall report any shortfall to the Authority within seven days.",
        },
      ],
    },
  ],
  confidence: "high",
  not_covered: null,
};

export const REFUSAL_ANSWER: ModelAnswer = {
  answer_summary: "",
  claims: [],
  confidence: "low",
  not_covered: "The sources do not cover insurance office capital requirements.",
};

export function clone<T>(v: T): T {
  return structuredClone(v);
}
