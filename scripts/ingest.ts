/**
 * Ingest IFSCA PDFs listed in data/raw/manifest.json into Supabase.
 *
 *   pnpm ingest                 ingest new/changed documents (idempotent)
 *   pnpm ingest --dry-run       extract + chunk only, no API keys needed; writes data/processed/*.json
 *   pnpm ingest --only <slug>   one document
 *   pnpm ingest --dir <path>    read PDFs + manifest.json from another folder
 *   pnpm ingest --force         re-tag and re-embed every chunk of the selected documents
 *
 * Idempotency: chunks are keyed by a content hash. Unchanged chunks are skipped
 * (no tagging/embedding cost), changed ones inserted, vanished ones deleted.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cheapModel } from "../lib/ai";
import { CostTracker } from "../lib/cost";
import { embeddingInput, openAIEmbedder } from "../lib/embeddings";
import { chunkDocument } from "../lib/ingest/chunker";
import { chunkHashes, sha256 } from "../lib/ingest/hash";
import { loadManifest, type ManifestEntry } from "../lib/ingest/manifest";
import { cleanPages, extractPages } from "../lib/ingest/pdf";
import { modelTagGenerator, tagChunks } from "../lib/ingest/tagger";
import { supabaseAdmin } from "../lib/supabase";
import { loadEnv } from "./load-env";

// Env is read lazily by lib/env.ts, so loading it here (before any call) is enough.
loadEnv();

const args = process.argv.slice(2);
const dirIdx = args.indexOf("--dir");
const RAW_DIR = path.resolve(dirIdx >= 0 ? args[dirIdx + 1] : "data/raw");
const OUT_DIR = path.resolve("data/processed");

const dryRun = args.includes("--dry-run");
const force = args.includes("--force");
const onlyIdx = args.indexOf("--only");
const only = onlyIdx >= 0 ? args[onlyIdx + 1] : undefined;

const costs = new CostTracker();

async function main() {
  const manifest = await loadManifest(path.join(RAW_DIR, "manifest.json"));
  const pdfs = new Set((await readdir(RAW_DIR)).filter((f) => f.toLowerCase().endsWith(".pdf")));

  for (const f of pdfs) {
    if (!manifest.some((m) => m.file === f)) console.warn(`! ${f} has no manifest entry; skipped`);
  }
  const selected = manifest.filter((m) => (!only || m.slug === only) && pdfs.has(m.file));
  for (const m of manifest) {
    if (!pdfs.has(m.file))
      console.warn(`! manifest entry ${m.file} has no PDF in data/raw; skipped`);
  }
  if (!selected.length) {
    console.log("Nothing to ingest. Put PDFs in data/raw/ and list them in manifest.json.");
    return;
  }

  await mkdir(OUT_DIR, { recursive: true });
  console.log(`${dryRun ? "[dry run] " : ""}Ingesting ${selected.length} document(s)\n`);

  const summary: {
    slug: string;
    chunks: number;
    inserted: number;
    deleted: number;
    status: string;
  }[] = [];
  for (const entry of selected) {
    try {
      summary.push(await ingestOne(entry));
    } catch (err) {
      console.error(`x ${entry.slug}: ${err instanceof Error ? err.message : String(err)}`);
      summary.push({ slug: entry.slug, chunks: 0, inserted: 0, deleted: 0, status: "error" });
    }
  }

  console.log("\nSummary");
  console.table(summary);
  if (!dryRun) {
    console.log("Cost by model:", costs.summary());
    console.log(`Total cost: $${costs.totalUSD.toFixed(4)}`);
  }
  if (summary.some((s) => s.status === "error")) process.exitCode = 1;
}

async function ingestOne(entry: ManifestEntry) {
  const bytes = new Uint8Array(await readFile(path.join(RAW_DIR, entry.file)));
  const fileHash = sha256(bytes);
  const pages = await extractPages(bytes);
  const lines = cleanPages(pages);
  const totalChars = lines.reduce((n, l) => n + l.text.length, 0);

  console.log(`- ${entry.slug}: ${pages.length} pages, ${lines.length} lines`);
  if (totalChars < 200 * Math.max(1, pages.length) * 0.25) {
    throw new Error("very little text extracted; the PDF is probably scanned and needs OCR first");
  }

  const chunks = chunkDocument(lines, { docType: entry.doc_type });
  const hashes = chunkHashes(entry.slug, chunks);
  const structured = chunks.filter((c) => c.structured).length;
  console.log(
    `  ${chunks.length} chunks (${structured} structured, ${chunks.length - structured} fallback/preamble)`,
  );

  await writeFile(
    path.join(OUT_DIR, `${entry.slug}.json`),
    JSON.stringify(
      { entry, pages: pages.length, chunks: chunks.map((c, i) => ({ ...c, hash: hashes[i] })) },
      null,
      2,
    ),
  );

  if (dryRun) {
    return { slug: entry.slug, chunks: chunks.length, inserted: 0, deleted: 0, status: "dry-run" };
  }

  const db = supabaseAdmin();

  // 1. Upsert the document row.
  const { data: doc, error: docErr } = await db
    .from("documents")
    .upsert(
      {
        slug: entry.slug,
        title: entry.title,
        doc_type: entry.doc_type,
        issue_date: entry.issue_date,
        source_url: entry.source_url,
        file_name: entry.file,
        file_hash: fileHash,
        page_count: pages.length,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "slug" },
    )
    .select("id")
    .single();
  if (docErr || !doc) throw new Error(`document upsert failed: ${docErr?.message}`);
  const documentId: string = doc.id;

  if (force) {
    const { error } = await db.from("chunks").delete().eq("document_id", documentId);
    if (error) throw new Error(`force delete failed: ${error.message}`);
  }

  // 2. Existing chunks for this document (paginate past the 1000-row default).
  const existing = new Map<string, { id: string; chunk_index: number; page: number }>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("chunks")
      .select("id, hash, chunk_index, page")
      .eq("document_id", documentId)
      .range(from, from + 999);
    if (error) throw new Error(`reading chunks failed: ${error.message}`);
    for (const r of data ?? []) existing.set(r.hash, r);
    if (!data || data.length < 1000) break;
  }

  const fresh = chunks
    .map((c, i) => ({ c, hash: hashes[i] }))
    .filter(({ hash }) => !existing.has(hash));
  const keep = new Set(hashes);
  const stale = [...existing.entries()].filter(([h]) => !keep.has(h)).map(([, r]) => r.id);

  // 3. Tag and embed only new chunks.
  if (fresh.length) {
    const cheap = cheapModel();
    const tags = await tagChunks(
      { title: entry.title, docType: entry.doc_type },
      fresh.map(({ c }) => c),
      modelTagGenerator(cheap.model),
      { onUsage: (u) => costs.add(cheap.id, u) },
    );
    console.log(
      `  tagged ${tags.length} (${tags.filter((t) => t.isObligation).length} obligations, ${tags.filter((t) => t.source === "heuristic").length} heuristic)`,
    );

    const embedder = openAIEmbedder();
    const { embeddings, tokens } = await embedder.embed(
      fresh.map(({ c }) =>
        embeddingInput({
          documentTitle: entry.title,
          headingPath: c.headingPath,
          clauseRef: c.clauseRef,
          text: c.text,
        }),
      ),
    );
    costs.add(embedder.model, { inputTokens: tokens });

    const rows = fresh.map(({ c, hash }, i) => ({
      document_id: documentId,
      chunk_index: c.chunkIndex,
      clause_ref: c.clauseRef,
      heading_path: c.headingPath,
      page: c.page,
      page_end: c.pageEnd,
      text: c.text,
      token_count: c.tokenCount,
      embedding: JSON.stringify(embeddings[i]),
      entity_types: tags[i].entityTypes,
      is_obligation: tags[i].isObligation,
      tag_confidence: tags[i].confidence,
      hash,
    }));
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await db
        .from("chunks")
        .upsert(rows.slice(i, i + 100), { onConflict: "hash", ignoreDuplicates: true });
      if (error) throw new Error(`chunk insert failed: ${error.message}`);
    }
  }

  // 4. Keep position metadata of unchanged chunks in sync.
  for (const [i, c] of chunks.entries()) {
    const row = existing.get(hashes[i]);
    if (row && (row.chunk_index !== c.chunkIndex || row.page !== c.page)) {
      await db
        .from("chunks")
        .update({ chunk_index: c.chunkIndex, page: c.page, page_end: c.pageEnd })
        .eq("id", row.id);
    }
  }

  // 5. Remove chunks that no longer exist in the document.
  for (let i = 0; i < stale.length; i += 200) {
    const { error } = await db
      .from("chunks")
      .delete()
      .in("id", stale.slice(i, i + 200));
    if (error) throw new Error(`stale delete failed: ${error.message}`);
  }

  console.log(
    `  inserted ${fresh.length}, unchanged ${chunks.length - fresh.length}, deleted ${stale.length}`,
  );
  return {
    slug: entry.slug,
    chunks: chunks.length,
    inserted: fresh.length,
    deleted: stale.length,
    status: "ok",
  };
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack : err);
  process.exit(1);
});
