/**
 * Locate a (possibly slightly inexact) quote inside the original source text so
 * the UI can highlight it. Works on word tokens with their original offsets, so
 * whitespace, punctuation and case differences don't matter.
 */
export interface Span {
  start: number;
  end: number;
}

interface Token {
  t: string;
  start: number;
  end: number;
}

const WORD_RE = /[\p{L}\p{N}]+/gu;

function tokenize(text: string): Token[] {
  return [...text.matchAll(WORD_RE)].map((m) => ({
    t: m[0].toLowerCase(),
    start: m.index,
    end: m.index + m[0].length,
  }));
}

function findPart(src: Token[], quote: string): Span | null {
  const q = tokenize(quote).map((t) => t.t);
  const n = q.length;
  if (!n || !src.length) return null;

  // Exact token sequence.
  outer: for (let i = 0; i + n <= src.length; i++) {
    for (let j = 0; j < n; j++) if (src[i + j].t !== q[j]) continue outer;
    return { start: src[i].start, end: src[i + n - 1].end };
  }

  // Best window by in-order token agreement (tolerates a typo or a missing word).
  const qSet = new Map<string, number>();
  for (const t of q) qSet.set(t, (qSet.get(t) ?? 0) + 1);
  let best: { i: number; len: number; score: number } | null = null;
  for (let len = Math.max(1, n - 2); len <= n + 2; len++) {
    for (let i = 0; i + len <= src.length; i++) {
      const counts = new Map(qSet);
      let hit = 0;
      for (let k = i; k < i + len; k++) {
        const c = counts.get(src[k].t) ?? 0;
        if (c > 0) {
          hit++;
          counts.set(src[k].t, c - 1);
        }
      }
      const score = (2 * hit) / (n + len);
      if (!best || score > best.score) best = { i, len, score };
    }
  }
  if (!best || best.score < 0.8) return null;
  return { start: src[best.i].start, end: src[best.i + best.len - 1].end };
}

/** Spans to highlight for a quote; ellipsis quotes yield one span per part. */
export function findQuoteSpans(source: string, quote: string): Span[] {
  const src = tokenize(source);
  return quote
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map((p) => findPart(src, p))
    .filter((s): s is Span => s !== null)
    .sort((a, b) => a.start - b.start);
}

/** Split text into plain and highlighted segments for rendering. */
export function segmentText(text: string, spans: Span[]): { text: string; highlight: boolean }[] {
  const out: { text: string; highlight: boolean }[] = [];
  let pos = 0;
  for (const s of spans) {
    if (s.start < pos) continue; // overlapping span
    if (s.start > pos) out.push({ text: text.slice(pos, s.start), highlight: false });
    out.push({ text: text.slice(s.start, s.end), highlight: true });
    pos = s.end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), highlight: false });
  return out;
}

/** One chip per source: citations to the same source are merged, keeping every quote. */
export function groupCitations<C extends { sourceNumber: number; quote: string }>(
  citations: C[],
): { sourceNumber: number; quotes: string[] }[] {
  const out: { sourceNumber: number; quotes: string[] }[] = [];
  for (const c of citations) {
    const g = out.find((x) => x.sourceNumber === c.sourceNumber);
    if (g) g.quotes.push(c.quote);
    else out.push({ sourceNumber: c.sourceNumber, quotes: [c.quote] });
  }
  return out;
}
