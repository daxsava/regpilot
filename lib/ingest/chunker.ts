import type { DocType } from "./manifest";
import type { PageLine } from "./pdf";

/**
 * Structure-aware chunker for IFSCA regulations, circulars and FAQs.
 *
 * Walks cleaned lines and recognises numbering:
 *   CHAPTER II / PART A / SCHEDULE / ANNEXURE   -> top-level heading
 *   "5. Registration.—(1) ..." / "Regulation 5"  -> section (regulation / paragraph)
 *   "3.1 ..." "3.1.2 ..."                        -> decimal paragraph (circulars)
 *   "(1)" "(2)"                                  -> sub-regulation
 *   "(a)" "(b)"                                  -> clause
 *   "(i)" "(ii)"                                 -> sub-clause
 *   "Q1." / "Question 1"                         -> FAQ question
 *
 * One chunk = one sub-regulation (or one section when it has none), with its
 * clauses. Oversized groups split at clause boundaries, then by size. When no
 * structure is found, falls back to ~800-token windows with overlap.
 */

export interface Chunk {
  chunkIndex: number;
  clauseRef: string | null;
  headingPath: string[];
  page: number;
  pageEnd: number;
  text: string;
  tokenCount: number;
  structured: boolean;
}

export interface ChunkOptions {
  docType: DocType;
  /** Max tokens per structured chunk before splitting at clause boundaries. */
  maxTokens?: number;
  /** Window size and overlap for the unstructured fallback. */
  fallbackTokens?: number;
  overlapTokens?: number;
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// ---------------------------------------------------------------------------
// Marker detection
// ---------------------------------------------------------------------------

const CHAPTER_RE = /^(CHAPTER|Chapter|PART|Part)\s+([IVXLC]+|\d{1,2}|[A-Z])\b[\s.:\-–—]*(.*)$/;
const SCHEDULE_RE =
  /^((?:FIRST|SECOND|THIRD|FOURTH|FIFTH)?\s*(?:SCHEDULE|ANNEXURE|ANNEX|APPENDIX)(?:[\s-]+(?:[IVXLC]+|\d{1,2}|[A-Z]))?)\b[\s.:\-–—]*(.*)$/;
const REGULATION_WORD_RE = /^(?:Regulation|REGULATION)\s+(\d{1,3}[A-Z]?)\b[.:]?\s*(.*)$/;
/** After "Regulation N", a heading has nothing or a capitalised title / "(1)" / dash. */
const REGULATION_WORD_REST_RE = /^(?:$|[A-Z(“"—–-])/;
const SECTION_RE = /^(\d{1,3}[A-Z]?)\.\s+(.+)$/;
const DECIMAL_RE = /^(\d{1,2}(?:\.\d{1,2}){1,2})\.?\s+(.+)$/;
const SUB_RE = /^\((\d{1,3}[A-Z]?)\)\s*(.*)$/;
const ALPHA_RE = /^\(([a-z]{1,2})\)\s*(.*)$/;
const ALPHA_PAREN_RE = /^([a-z])\)\s+(.*)$/;
const ROMAN_RE = /^\(((?:x{0,3})(?:ix|iv|v?i{0,3}))\)\s*(.*)$/;
const FAQ_RE = /^(?:Q(?:uestion)?\s*\.?\s*(?:No\.?\s*)?)(\d{1,3})\s*[.:)\-–]?\s*(.+)$/i;
// "Registration.—(1) No person" | "Registration: text" | "Registration — text"
const INLINE_HEADING_RE = /^([A-Z][^—–]{1,150}?)\s*[.:]\s*[—–-]+\s*(.*)$/;
const INLINE_HEADING_DASH_RE = /^([A-Z][^.—–]{1,150}?)\s*[—–]\s*(.*)$/;

const ROMANS = [
  "i",
  "ii",
  "iii",
  "iv",
  "v",
  "vi",
  "vii",
  "viii",
  "ix",
  "x",
  "xi",
  "xii",
  "xiii",
  "xiv",
  "xv",
];

function romanIndex(s: string): number {
  return ROMANS.indexOf(s);
}

function nextAlpha(letter: string | null): string {
  if (!letter) return "a";
  if (letter.length === 1)
    return letter === "z" ? "za" : String.fromCharCode(letter.charCodeAt(0) + 1);
  return letter[0] + String.fromCharCode(letter.charCodeAt(1) + 1);
}

function parseNumTuple(num: string): number[] {
  return num.split(".").map((p) => parseInt(p, 10));
}

function compareTuple(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? -1;
    const y = b[i] ?? -1;
    if (x !== y) return x - y;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Parsing into segments
// ---------------------------------------------------------------------------

interface Section {
  num: string;
  title: string | null;
}

interface Segment {
  top: string | null; // chapter / schedule heading
  topIsSchedule: boolean;
  section: Section | null;
  sub: string | null;
  clause: string | null;
  roman: string | null;
  lines: PageLine[];
}

interface ParseState {
  top: string | null;
  topIsSchedule: boolean;
  section: Section | null;
  lastSectionNum: number[] | null;
  sub: string | null;
  clause: string | null;
  roman: string | null;
}

function splitInlineHeading(rest: string): { title: string | null; body: string } {
  const m = INLINE_HEADING_RE.exec(rest) ?? INLINE_HEADING_DASH_RE.exec(rest);
  if (m) return { title: m[1].trim(), body: m[2].trim() };
  // Heading-only line, e.g. "3. Applicability" in circulars.
  const words = rest.split(/\s+/).length;
  if (rest.length <= 80 && words <= 10 && !/[.;,:]$/.test(rest) && /^[A-Z]/.test(rest)) {
    return { title: rest.replace(/[.:]$/, "").trim(), body: "" };
  }
  return { title: null, body: rest };
}

function acceptSection(num: string, last: number[] | null, explicit: boolean): boolean {
  const tuple = parseNumTuple(num);
  if (!last) return explicit || tuple[0] <= 5;
  if (compareTuple(tuple, last) <= 0) return false;
  if (explicit) return true;
  // Plausible next number: same or next few majors.
  return tuple[0] <= last[0] + 3;
}

function parseSegments(lines: PageLine[], docType: DocType): Segment[] {
  const segments: Segment[] = [];
  const st: ParseState = {
    top: null,
    topIsSchedule: false,
    section: null,
    lastSectionNum: null,
    sub: null,
    clause: null,
    roman: null,
  };

  const open = () => {
    segments.push({
      top: st.top,
      topIsSchedule: st.topIsSchedule,
      section: st.section,
      sub: st.sub,
      clause: st.clause,
      roman: st.roman,
      lines: [],
    });
  };
  const current = () => segments[segments.length - 1];
  const append = (text: string, page: number) => {
    if (!segments.length) open();
    if (text) current().lines.push({ text, page });
  };

  const queue: PageLine[] = [...lines];
  while (queue.length) {
    const { text: line, page } = queue.shift()!;

    // 1. Chapter / Part / Schedule headings
    const ch = CHAPTER_RE.exec(line);
    const sch = ch ? null : SCHEDULE_RE.exec(line);
    if (ch || (sch && line === line.toUpperCase())) {
      const label = ch
        ? `${ch[1][0].toUpperCase()}${ch[1].slice(1).toLowerCase()} ${ch[2]}`
        : titleCase(sch![1]);
      let title = (ch ? ch[3] : sch![2]).trim();
      const next = queue[0];
      if (
        !title &&
        next &&
        next.text.length <= 100 &&
        !/[.;]$/.test(next.text) &&
        !isMarker(next.text)
      ) {
        title = queue.shift()!.text;
      }
      st.top = title ? `${label} — ${title}` : label;
      st.topIsSchedule = !ch;
      st.section = null;
      st.sub = st.clause = st.roman = null;
      // Numbering restarts inside schedules / annexures.
      if (!ch) st.lastSectionNum = null;
      open();
      continue;
    }

    // 2. FAQ questions
    if (docType === "faq") {
      const q = FAQ_RE.exec(line);
      if (q) {
        st.section = { num: q[1], title: null };
        st.lastSectionNum = parseNumTuple(q[1]);
        st.sub = st.clause = st.roman = null;
        open();
        append(line, page);
        continue;
      }
    }

    // 3. Sections: "Regulation 5", "5. Heading.—", "3.1 text"
    // 3a. A title on its own line followed by "N. (1) …": fold it into "N. Title.— (1) …".
    const nextLine = queue[0]?.text;
    if (nextLine && isTitleLine(line)) {
      const nm = /^(\d{1,3}[A-Z]?)\.\s*(\(.*)$/.exec(nextLine);
      if (nm && acceptSection(nm[1], st.lastSectionNum, false)) {
        queue[0] = { ...queue[0], text: `${nm[1]}. ${line}.— ${nm[2]}` };
        continue;
      }
    }

    const rwRaw = REGULATION_WORD_RE.exec(line);
    const rw = rwRaw && REGULATION_WORD_REST_RE.test(rwRaw[2]) ? rwRaw : null;
    const sec = rw ? null : SECTION_RE.exec(line);
    const dec = rw || sec ? null : DECIMAL_RE.exec(line);
    const sm = rw ?? sec ?? dec;
    if (sm && (rw || /^[A-Z("“]/.test(sm[2])) && acceptSection(sm[1], st.lastSectionNum, !!rw)) {
      const { title, body } = splitInlineHeading(sm[2].trim());
      st.section = { num: sm[1], title };
      st.lastSectionNum = parseNumTuple(sm[1]);
      st.sub = st.clause = st.roman = null;
      open();
      if (body) {
        // Body may itself start with "(1)": re-process it as its own line.
        if (SUB_RE.test(body) || ALPHA_RE.test(body)) queue.unshift({ text: body, page });
        else append(title ? body : line, page);
      }
      continue;
    }

    // 4. Sub-regulation "(1)"
    const sub = SUB_RE.exec(line);
    if (sub) {
      const n = parseInt(sub[1], 10);
      const last = st.sub ? parseInt(st.sub, 10) : 0;
      if (n === last + 1 || n === 1 || (st.sub && sub[1] === `${last}A`)) {
        st.sub = sub[1];
        st.clause = st.roman = null;
        open();
        append(line, page);
        continue;
      }
    }

    // 5. Roman sub-clause "(i)" vs alpha clause "(a)" — "(i)" is roman unless it follows "(h)".
    const rom = ROMAN_RE.exec(line);
    if (rom && rom[1]) {
      const idx = romanIndex(rom[1]);
      const lastIdx = st.roman ? romanIndex(st.roman) : -1;
      const isRoman =
        (idx === 0 && st.clause !== "h") || (idx > 0 && lastIdx >= 0 && idx === lastIdx + 1);
      if (isRoman) {
        st.roman = rom[1];
        open();
        append(line, page);
        continue;
      }
    }

    const al = ALPHA_RE.exec(line) ?? ALPHA_PAREN_RE.exec(line);
    if (al) {
      const letter = al[1];
      if (letter === "a" || letter === nextAlpha(st.clause)) {
        st.clause = letter;
        st.roman = null;
        open();
        append(line, page);
        continue;
      }
    }

    append(line, page);
  }

  return segments.filter((s) => s.lines.length > 0);
}

/** A short heading line such as "Short title and commencement" (no sentence punctuation). */
function isTitleLine(text: string): boolean {
  return (
    text.length <= 80 &&
    text.split(/\s+/).length <= 10 &&
    /^[A-Z]/.test(text) &&
    !/[.;,:]$/.test(text) &&
    !isMarker(text)
  );
}

function isMarker(text: string): boolean {
  return (
    CHAPTER_RE.test(text) ||
    SECTION_RE.test(text) ||
    DECIMAL_RE.test(text) ||
    SUB_RE.test(text) ||
    ALPHA_RE.test(text)
  );
}

function titleCase(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix)\b/g, (r) => r.toUpperCase());
}

// ---------------------------------------------------------------------------
// Clause references and heading paths
// ---------------------------------------------------------------------------

function sectionPrefix(docType: DocType, inSchedule = false): string {
  // Numbered items inside a schedule / annexure are paragraphs, not regulations.
  if (inSchedule) return "Para";
  switch (docType) {
    case "regulation":
      return "Regulation";
    case "faq":
      return "Q";
    default:
      return "Para";
  }
}

export function formatClauseRef(
  docType: DocType,
  seg: Pick<Segment, "top" | "topIsSchedule" | "section" | "sub">,
  clauses: string[] = [],
): string | null {
  let ref: string;
  if (seg.section) {
    const sep = docType === "faq" ? "" : " ";
    ref = `${sectionPrefix(docType, seg.topIsSchedule)}${sep}${seg.section.num}`;
    if (seg.topIsSchedule && seg.top) ref = `${seg.top.split(" — ")[0]}, ${ref}`;
  } else if (seg.top && seg.topIsSchedule) {
    ref = seg.top.split(" — ")[0];
  } else if (seg.sub) {
    ref = sectionPrefix(docType, seg.topIsSchedule);
  } else {
    return null;
  }
  if (seg.sub) ref += `(${seg.sub})`;
  if (clauses.length === 1) ref += `(${clauses[0]})`;
  else if (clauses.length > 1) ref += `(${clauses[0]})–(${clauses[clauses.length - 1]})`;
  return ref;
}

function headingPathFor(docType: DocType, seg: Segment): string[] {
  const path: string[] = [];
  if (seg.top) path.push(seg.top);
  if (seg.section) {
    const label = `${sectionPrefix(docType, seg.topIsSchedule)}${docType === "faq" ? "" : " "}${seg.section.num}`;
    path.push(seg.section.title ? `${label} — ${seg.section.title}` : label);
  }
  if (!path.length) path.push("Preamble");
  return path;
}

// ---------------------------------------------------------------------------
// Grouping and splitting
// ---------------------------------------------------------------------------

interface Piece {
  lines: PageLine[];
  clauses: string[];
}

function linesText(lines: PageLine[]): string {
  return lines.map((l) => l.text).join(" ");
}

function segmentText(segs: Segment[]): string {
  return segs.map((s) => linesText(s.lines)).join("\n");
}

/** Split lines into windows of ~size tokens with ~overlap tokens of overlap (line granularity). */
function windowLines(lines: PageLine[], size: number, overlap: number): PageLine[][] {
  const windows: PageLine[][] = [];
  let start = 0;
  while (start < lines.length) {
    let tokens = 0;
    let end = start;
    while (
      end < lines.length &&
      (end === start || tokens + estimateTokens(lines[end].text) <= size)
    ) {
      tokens += estimateTokens(lines[end].text) + 1;
      end++;
    }
    windows.push(lines.slice(start, end));
    if (end >= lines.length) break;
    // Step back to create overlap, but always move forward.
    let back = end;
    let backTokens = 0;
    while (back > start + 1 && backTokens < overlap) {
      back--;
      backTokens += estimateTokens(lines[back].text);
    }
    start = Math.max(back, start + 1);
  }
  return windows;
}

/** Break a single over-long line into sentence-ish pieces so windows stay bounded. */
function explodeLongLines(lines: PageLine[], maxTokens: number): PageLine[] {
  const out: PageLine[] = [];
  for (const l of lines) {
    if (estimateTokens(l.text) <= maxTokens) {
      out.push(l);
      continue;
    }
    const sentences = l.text.split(/(?<=[.;:])\s+/);
    let buf = "";
    for (const s of sentences) {
      if (buf && estimateTokens(buf + " " + s) > maxTokens / 2) {
        out.push({ text: buf, page: l.page });
        buf = s;
      } else buf = buf ? `${buf} ${s}` : s;
    }
    if (buf) out.push({ text: buf, page: l.page });
  }
  return out;
}

function makeChunk(
  lines: PageLine[],
  clauseRef: string | null,
  headingPath: string[],
  structured: boolean,
  text?: string,
): Omit<Chunk, "chunkIndex"> {
  const body = text ?? linesText(lines);
  return {
    clauseRef,
    headingPath,
    page: lines[0].page,
    pageEnd: lines[lines.length - 1].page,
    text: body,
    tokenCount: estimateTokens(body),
    structured,
  };
}

export function chunkDocument(lines: PageLine[], opts: ChunkOptions): Chunk[] {
  const maxTokens = opts.maxTokens ?? 900;
  const fallbackTokens = opts.fallbackTokens ?? 800;
  const overlapTokens = opts.overlapTokens ?? 100;
  if (!lines.length) return [];

  const segments = parseSegments(lines, opts.docType);
  const markerCount = segments.filter((s) => s.section || s.sub || s.topIsSchedule).length;
  const out: Omit<Chunk, "chunkIndex">[] = [];

  if (markerCount < 2) {
    // No usable structure: fixed-size windows with overlap.
    for (const w of windowLines(
      explodeLongLines(lines, fallbackTokens),
      fallbackTokens,
      overlapTokens,
    )) {
      out.push(makeChunk(w, null, [], false));
    }
    return out.map((c, i) => ({ ...c, chunkIndex: i }));
  }

  // Group consecutive segments sharing top + section + sub.
  const groups: Segment[][] = [];
  for (const seg of segments) {
    const prev = groups[groups.length - 1]?.[0];
    if (prev && prev.top === seg.top && prev.section === seg.section && prev.sub === seg.sub) {
      groups[groups.length - 1].push(seg);
    } else groups.push([seg]);
  }

  for (const group of groups) {
    const head = group[0];
    const headingPath = headingPathFor(opts.docType, head);
    const allLines = group.flatMap((s) => s.lines);
    const text = segmentText(group);
    const isPreamble = !head.section && !head.sub && !head.topIsSchedule;

    if (estimateTokens(text) <= maxTokens) {
      out.push(
        makeChunk(allLines, formatClauseRef(opts.docType, head), headingPath, !isPreamble, text),
      );
      continue;
    }

    // Split at clause boundaries.
    const pieces: Piece[] = [];
    let cur: Piece = { lines: [], clauses: [] };
    let curTokens = 0;
    for (const seg of group) {
      const t = estimateTokens(linesText(seg.lines));
      if (cur.lines.length && curTokens + t > maxTokens) {
        pieces.push(cur);
        cur = { lines: [], clauses: [] };
        curTokens = 0;
      }
      cur.lines.push(...seg.lines);
      if (seg.clause && !cur.clauses.includes(seg.clause)) cur.clauses.push(seg.clause);
      curTokens += t;
    }
    if (cur.lines.length) pieces.push(cur);

    for (const piece of pieces) {
      const ref = formatClauseRef(opts.docType, head, piece.clauses);
      const pieceText = linesText(piece.lines);
      if (estimateTokens(pieceText) <= maxTokens) {
        out.push(makeChunk(piece.lines, ref, headingPath, !isPreamble));
      } else {
        // A single clause that is still too long: size-split, same reference.
        for (const w of windowLines(
          explodeLongLines(piece.lines, maxTokens),
          maxTokens,
          overlapTokens,
        )) {
          out.push(makeChunk(w, ref, headingPath, !isPreamble));
        }
      }
    }
  }

  return out.map((c, i) => ({ ...c, chunkIndex: i }));
}
