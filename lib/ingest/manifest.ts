import { readFile } from "node:fs/promises";
import { z } from "zod";

export const DOC_TYPES = ["regulation", "circular", "master_circular", "faq", "other"] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const manifestEntrySchema = z.object({
  file: z
    .string()
    .min(1)
    .regex(/\.pdf$/i, "file must be a .pdf"),
  title: z.string().min(3),
  doc_type: z.enum(DOC_TYPES),
  issue_date: z.iso.date().nullable().default(null),
  source_url: z.url().nullable().default(null),
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, "slug: lowercase letters, digits and dashes")
    .optional(),
});

export const manifestSchema = z.object({
  _readme: z.string().optional(),
  documents: z.array(manifestEntrySchema),
});

export type ManifestEntry = z.infer<typeof manifestEntrySchema> & { slug: string };

export function slugFromFile(file: string): string {
  return file
    .replace(/\.pdf$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function parseManifest(raw: unknown): ManifestEntry[] {
  const parsed = manifestSchema.parse(raw);
  const entries = parsed.documents.map((d) => ({ ...d, slug: d.slug ?? slugFromFile(d.file) }));
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.slug)) throw new Error(`Duplicate slug in manifest: ${e.slug}`);
    seen.add(e.slug);
  }
  return entries;
}

export async function loadManifest(path: string): Promise<ManifestEntry[]> {
  return parseManifest(JSON.parse(await readFile(path, "utf8")));
}
