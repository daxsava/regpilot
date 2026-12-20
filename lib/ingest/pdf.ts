import { extractText, getDocumentProxy } from "unpdf";

/** Extract text per page (index 0 = page 1). */
export async function extractPages(data: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: false });
  return text;
}

export interface PageLine {
  text: string;
  page: number; // 1-based
}

const PAGE_NUMBER_LINE = /^\s*(?:page\s*)?[-–]?\s*\d{1,4}\s*[-–]?\s*(?:(?:of|\/)\s*\d{1,4})?\s*$/i;
const DEVANAGARI = /[ऀ-ॿ]/g;
const LETTERS = /\p{L}/gu;

/** True when most letters on the line are Devanagari (bilingual Gazette PDFs). */
export function isMostlyDevanagari(line: string): boolean {
  const letters = line.match(LETTERS)?.length ?? 0;
  if (letters === 0) return false;
  const dev = line.match(DEVANAGARI)?.length ?? 0;
  return dev / letters > 0.5;
}

function headerFooterKey(line: string): string {
  return line.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Turn raw page texts into clean lines with page numbers:
 * - normalise whitespace and unicode quirks
 * - drop page-number-only lines and repeated running headers/footers
 * - drop lines that are mostly Hindi (English quotes are what we cite)
 * - re-join words hyphenated across line breaks
 */
export function cleanPages(pages: string[]): PageLine[] {
  const perPage = pages.map((p) =>
    p
      .replace(/\r\n?/g, "\n")
      .replace(/ /g, " ")
      .replace(/[​-‍﻿]/g, "")
      .split("\n")
      .map((l) => l.replace(/[ \t]+/g, " ").trim())
      .filter((l) => l.length > 0),
  );

  // Running headers/footers: same line (digits masked) on >= 40% of pages, min 3 pages.
  const counts = new Map<string, number>();
  for (const lines of perPage) {
    const candidates = new Set([...lines.slice(0, 3), ...lines.slice(-3)].map(headerFooterKey));
    for (const k of candidates) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const threshold = Math.max(3, Math.ceil(perPage.length * 0.4));
  const repeated = new Set(
    [...counts.entries()].filter(([k, n]) => n >= threshold && k.length < 120).map(([k]) => k),
  );

  const out: PageLine[] = [];
  perPage.forEach((lines, i) => {
    for (const line of lines) {
      if (PAGE_NUMBER_LINE.test(line)) continue;
      if (perPage.length >= 3 && repeated.has(headerFooterKey(line))) continue;
      if (isMostlyDevanagari(line)) continue;
      const prev = out[out.length - 1];
      // "obliga-\ntion" -> "obligation" (only lowercase continuation, to keep real dashes)
      if (prev && /[a-z]-$/.test(prev.text) && /^[a-z]/.test(line)) {
        prev.text = prev.text.slice(0, -1) + line;
        continue;
      }
      out.push({ text: line, page: i + 1 });
    }
  });
  return out;
}
