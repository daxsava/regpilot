import { createHash } from "node:crypto";

export function sha256(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

function normaliseForHash(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Stable content hashes for a document's chunks. Identical chunks within one
 * document (e.g. two "Omitted." clauses) get an occurrence suffix so they stay unique.
 */
export function chunkHashes(
  slug: string,
  chunks: { clauseRef: string | null; text: string }[],
): string[] {
  const seen = new Map<string, number>();
  return chunks.map((c) => {
    const base = `${slug}\n${c.clauseRef ?? ""}\n${normaliseForHash(c.text)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return sha256(n === 1 ? base : `${base}\n#${n}`);
  });
}
