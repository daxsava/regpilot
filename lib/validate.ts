/**
 * Code-only validation of model answers against the retrieved sources.
 * Nothing here calls a model: every check is deterministic and unit-tested.
 *
 * Checks:
 *  1. every citation's chunk_id is one of the retrieved sources
 *  2. every quote appears in that source (normalised; fuzzy match above a threshold)
 *  3. every claim has at least one citation
 *  4. clause numbers / regulation names in a claim appear in the sources it cites
 *     (and those in the summary appear in some cited source)
 */
import type { ModelAnswer } from "./schemas";

export type ValidationErrorCode =
  | "unknown_source"
  | "quote_not_found"
  | "quote_too_short"
  | "no_citations"
  | "empty_claim"
  | "unsupported_reference"
  | "schema";

export interface ValidationError {
  code: ValidationErrorCode;
  /** Claim index (0-based); null for the summary or the whole answer. */
  claimIndex: number | null;
  citationIndex?: number;
  reference?: string;
  message: string;
}

export interface ValidationSource {
  sourceId: string;
  text: string;
  clauseRef: string | null;
  headingPath: string[];
  documentTitle: string;
}

export interface CitationCheck {
  valid: boolean;
  score: number;
}

export interface ClaimCheck {
  /** No errors at all. */
  valid: boolean;
  /** Survives pruning: at least one valid citation and no blocking error. */
  keepable: boolean;
  citations: CitationCheck[];
  errors: ValidationError[];
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  claims: ClaimCheck[];
  summaryErrors: ValidationError[];
}

export interface ValidateOptions {
  /** Minimum similarity (0..1) for a non-exact quote match. */
  similarityThreshold?: number;
  /** Quotes shorter than this many words are rejected (too easy to match by chance). */
  minQuoteWords?: number;
}

export const DEFAULT_SIMILARITY_THRESHOLD = 0.9;
export const DEFAULT_MIN_QUOTE_WORDS = 4;

// ---------------------------------------------------------------------------
// Text normalisation and fuzzy matching
// ---------------------------------------------------------------------------

/** Lowercase, unify quotes/dashes, drop punctuation, collapse whitespace. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”«»„]/g, '"')
    .replace(/[‐‑‒–—―]/g, "-")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let cur = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
}

/**
 * Best similarity between a normalised quote and any span of the normalised
 * source. 1 = exact substring. Uses token overlap to pick candidate windows,
 * then character edit distance on those.
 */
export function bestQuoteSimilarity(quote: string, source: string): number {
  const q = normalizeText(quote);
  const s = normalizeText(source);
  if (!q || !s) return 0;
  if (s.includes(q)) return 1;

  const qt = q.split(" ");
  const st = s.split(" ");
  const n = qt.length;
  if (st.length <= n) return similarity(q, s);

  const qCounts = new Map<string, number>();
  for (const t of qt) qCounts.set(t, (qCounts.get(t) ?? 0) + 1);

  // Sliding-window token overlap.
  const windowCounts = new Map<string, number>();
  let overlap = 0;
  const add = (t: string, d: 1 | -1) => {
    const before = windowCounts.get(t) ?? 0;
    const after = before + d;
    windowCounts.set(t, after);
    const want = qCounts.get(t) ?? 0;
    overlap += Math.min(after, want) - Math.min(before, want);
  };
  const scores: { i: number; overlap: number }[] = [];
  for (let i = 0; i < st.length; i++) {
    add(st[i], 1);
    if (i >= n) add(st[i - n], -1);
    if (i >= n - 1) scores.push({ i: i - n + 1, overlap });
  }
  scores.sort((a, b) => b.overlap - a.overlap);

  let best = 0;
  for (const { i } of scores.slice(0, 3)) {
    for (let start = Math.max(0, i - 1); start <= i + 1; start++) {
      for (let len = Math.max(1, n - 2); len <= n + 2; len++) {
        if (start + len > st.length) continue;
        best = Math.max(best, similarity(q, st.slice(start, start + len).join(" ")));
        if (best === 1) return 1;
      }
    }
  }
  return best;
}

/**
 * Score a quote against a source. Quotes with an ellipsis are split into
 * parts; each part must match on its own (score = weakest part).
 */
export function quoteScore(quote: string, sourceText: string): number {
  const parts = quote
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map((p) => p.trim())
    .filter((p) => normalizeText(p).split(" ").filter(Boolean).length >= 2);
  if (!parts.length) return bestQuoteSimilarity(quote, sourceText);
  return Math.min(...parts.map((p) => bestQuoteSimilarity(p, sourceText)));
}

function wordCount(s: string): number {
  const n = normalizeText(s);
  return n ? n.split(" ").length : 0;
}

// ---------------------------------------------------------------------------
// Clause references and regulation names
// ---------------------------------------------------------------------------

export interface ExtractedReference {
  raw: string;
  kind: "clause" | "heading" | "name";
  /** For clauses: canonical number, e.g. "5(2)(a)" or "3.1". */
  canonical?: string;
}

const PAREN = String.raw`(?:\s*\(\s*[0-9a-zA-Z]{1,4}\s*\))`;
const CLAUSE_WORD_RE = new RegExp(
  String.raw`\b(?:regulations?|sub-regulations?|para(?:graph)?s?|clauses?|rules?|sections?)\s+(\d{1,3}(?:\.\d{1,3}){0,2}[A-Z]?${PAREN}*)`,
  "gi",
);
const BARE_CLAUSE_RE = new RegExp(String.raw`(?<![\w.$])(\d{1,3}[A-Z]?${PAREN}{1,4})`, "g");
const HEADING_RE = /\b(chapter|schedule|annexure|appendix|form)\s+([IVXLC]+|\d{1,2}|[A-Z])\b/gi;
const NAME_RES = [
  /\b(?:IFSCA|International Financial Services Centres Authority)\s*\([^)]{3,100}\)\s*(?:Regulations|Rules|Guidelines),?\s*\d{4}/gi,
  /\b[A-Z][A-Za-z()]*(?:\s+[A-Z(][A-Za-z()]*){0,10}\s+Act,?\s*\d{4}/g,
];

function canonicalClause(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

export function extractReferences(text: string): ExtractedReference[] {
  const refs: ExtractedReference[] = [];
  const seen = new Set<string>();
  const push = (r: ExtractedReference) => {
    const key = `${r.kind}:${r.canonical ?? normalizeText(r.raw)}`;
    if (!seen.has(key)) {
      seen.add(key);
      refs.push(r);
    }
  };
  const covered: [number, number][] = [];

  for (const m of text.matchAll(CLAUSE_WORD_RE)) {
    push({ raw: m[0], kind: "clause", canonical: canonicalClause(m[1]) });
    covered.push([m.index, m.index + m[0].length]);
  }
  for (const m of text.matchAll(BARE_CLAUSE_RE)) {
    if (covered.some(([a, b]) => m.index >= a && m.index < b)) continue;
    push({ raw: m[0], kind: "clause", canonical: canonicalClause(m[1]) });
  }
  for (const m of text.matchAll(HEADING_RE)) push({ raw: m[0], kind: "heading" });
  for (const re of NAME_RES)
    for (const m of text.matchAll(re)) push({ raw: m[0].trim(), kind: "name" });
  return refs;
}

function clauseMatches(claimed: string, evidence: string): boolean {
  if (claimed === evidence) return true;
  // Claim is broader ("5") than the chunk ("5(2)"), or narrower ("5(2)(a)" inside chunk "5(2)").
  const nested = (a: string, b: string) => b.startsWith(a + "(") || b.startsWith(a + ".");
  return nested(claimed, evidence) || nested(evidence, claimed);
}

function stripAuthorityPrefix(s: string): string {
  return s.replace(/^(?:ifsca|international financial services centres authority)\s*/, "").trim();
}

/** Is a reference supported by at least one of the given sources? */
export function isReferenceSupported(
  ref: ExtractedReference,
  sources: ValidationSource[],
): boolean {
  for (const src of sources) {
    const meta = [src.clauseRef ?? "", ...src.headingPath].join(" ");
    const haystack = normalizeText(`${src.documentTitle} ${meta} ${src.text}`);
    if (ref.kind === "clause" && ref.canonical) {
      const evidence = extractReferences(meta)
        .filter((r) => r.kind === "clause" && r.canonical)
        .map((r) => r.canonical!);
      if (evidence.some((e) => clauseMatches(ref.canonical!, e))) return true;
      // Cross-references written inside the clause text itself.
      const inText = extractReferences(src.text)
        .filter((r) => r.kind === "clause")
        .map((r) => r.canonical!);
      if (inText.includes(ref.canonical)) return true;
      continue;
    }
    if (ref.kind === "name") {
      const name = stripAuthorityPrefix(normalizeText(ref.raw));
      if (name && haystack.includes(name)) return true;
      continue;
    }
    if (haystack.includes(normalizeText(ref.raw))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Answer validation
// ---------------------------------------------------------------------------

function snippet(s: string, max = 120): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/**
 * Deterministic citation fix-up, run before validation: when a quote is not in the
 * source it cites but matches exactly one OTHER retrieved source, point the citation
 * at that source. The quote itself is unchanged and is still verified word for word
 * by validateAnswer, so this only corrects a mislabelled source number.
 */
export function relinkCitations(
  answer: ModelAnswer,
  sources: ValidationSource[],
  threshold = DEFAULT_SIMILARITY_THRESHOLD,
): { answer: ModelAnswer; relinked: number } {
  const byId = new Map(sources.map((s) => [s.sourceId, s]));
  let relinked = 0;
  const claims = answer.claims.map((claim) => ({
    ...claim,
    citations: claim.citations.map((cit) => {
      const cited = byId.get(cit.chunk_id);
      if (!cited || quoteScore(cit.quote, cited.text) >= threshold) return cit;
      const matches = sources.filter(
        (s) => s.sourceId !== cit.chunk_id && quoteScore(cit.quote, s.text) >= threshold,
      );
      if (matches.length !== 1) return cit;
      relinked++;
      return { ...cit, chunk_id: matches[0].sourceId };
    }),
  }));
  return { answer: { ...answer, claims }, relinked };
}

export function validateAnswer(
  answer: ModelAnswer,
  sources: ValidationSource[],
  opts: ValidateOptions = {},
): ValidationResult {
  const threshold = opts.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD;
  const minWords = opts.minQuoteWords ?? DEFAULT_MIN_QUOTE_WORDS;
  const byId = new Map(sources.map((s) => [s.sourceId.toUpperCase(), s]));
  const validIds = sources.map((s) => s.sourceId).join(", ") || "none";

  const claims: ClaimCheck[] = answer.claims.map((claim, ci) => {
    const errors: ValidationError[] = [];
    const label = `Claim ${ci + 1}`;

    if (!claim.text.trim()) {
      errors.push({
        code: "empty_claim",
        claimIndex: ci,
        message: `${label} is empty. Remove it.`,
      });
    }
    if (!claim.citations.length) {
      errors.push({
        code: "no_citations",
        claimIndex: ci,
        message: `${label} ("${snippet(claim.text)}") has no citation. Add a citation with an exact quote, or remove the claim.`,
      });
    }

    const supporting: ValidationSource[] = [];
    const citations: CitationCheck[] = claim.citations.map((cit, ti) => {
      const where = `${label}, citation ${ti + 1}`;
      const src = byId.get(cit.chunk_id.trim().toUpperCase());
      if (!src) {
        errors.push({
          code: "unknown_source",
          claimIndex: ci,
          citationIndex: ti,
          message: `${where}: source "${cit.chunk_id}" does not exist. Valid sources: ${validIds}.`,
        });
        return { valid: false, score: 0 };
      }
      const srcWords = wordCount(src.text);
      if (wordCount(cit.quote) < Math.min(minWords, srcWords)) {
        errors.push({
          code: "quote_too_short",
          claimIndex: ci,
          citationIndex: ti,
          message: `${where}: quote "${snippet(cit.quote)}" is too short. Quote at least ${minWords} consecutive words from ${src.sourceId}.`,
        });
        return { valid: false, score: 0 };
      }
      const score = quoteScore(cit.quote, src.text);
      if (score < threshold) {
        errors.push({
          code: "quote_not_found",
          claimIndex: ci,
          citationIndex: ti,
          message: `${where}: quote "${snippet(cit.quote)}" was not found in ${src.sourceId} (similarity ${score.toFixed(2)}). Copy the words exactly from ${src.sourceId}'s text.`,
        });
        return { valid: false, score };
      }
      supporting.push(src);
      return { valid: true, score };
    });

    for (const ref of extractReferences(claim.text)) {
      if (!isReferenceSupported(ref, supporting)) {
        errors.push({
          code: "unsupported_reference",
          claimIndex: ci,
          reference: ref.raw,
          message: `${label} mentions "${ref.raw}", which does not appear in the sources it validly cites${supporting.length ? ` (${[...new Set(supporting.map((s) => s.sourceId))].join(", ")})` : ""}. Cite the source that contains it or remove the reference.`,
        });
      }
    }

    const hasValidCitation = citations.some((c) => c.valid);
    const blocking = errors.some(
      (e) => e.code === "empty_claim" || e.code === "unsupported_reference",
    );
    return {
      valid: errors.length === 0,
      keepable: hasValidCitation && !blocking,
      citations,
      errors,
    };
  });

  // Summary: any reference must be backed by some validly cited source.
  const allSupporting = sources.filter((s) =>
    answer.claims.some((c, ci) =>
      c.citations.some(
        (cit, ti) =>
          cit.chunk_id.trim().toUpperCase() === s.sourceId.toUpperCase() &&
          claims[ci].citations[ti]?.valid,
      ),
    ),
  );
  const summaryErrors: ValidationError[] = extractReferences(answer.answer_summary)
    .filter((ref) => !isReferenceSupported(ref, allSupporting))
    .map((ref) => ({
      code: "unsupported_reference" as const,
      claimIndex: null,
      reference: ref.raw,
      message: `The answer_summary mentions "${ref.raw}", which is not in any validly cited source. Remove it from the summary.`,
    }));

  const errors = [...claims.flatMap((c) => c.errors), ...summaryErrors];
  return { valid: errors.length === 0, errors, claims, summaryErrors };
}

export interface PruneResult {
  answer: ModelAnswer;
  removedClaims: number;
  summaryRemoved: boolean;
}

/**
 * Fallback: drop what code could not verify. Keeps only valid citations of
 * keepable claims; removes the summary if it has unsupported references.
 */
export function pruneAnswer(answer: ModelAnswer, result: ValidationResult): PruneResult {
  const claims = answer.claims
    .map((claim, ci) => ({ claim, check: result.claims[ci] }))
    .filter(({ check }) => check?.keepable)
    .map(({ claim, check }) => ({
      ...claim,
      citations: claim.citations.filter((_, ti) => check.citations[ti]?.valid),
    }));
  const summaryRemoved = result.summaryErrors.length > 0;
  return {
    answer: { ...answer, answer_summary: summaryRemoved ? "" : answer.answer_summary, claims },
    removedClaims: answer.claims.length - claims.length,
    summaryRemoved,
  };
}
