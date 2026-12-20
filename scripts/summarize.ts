/**
 * Pre-generate (and cache) circular summaries for /updates, so the demo loads instantly.
 *
 *   pnpm summarize            newest 5 circulars
 *   pnpm summarize --all      every circular
 *   pnpm summarize --force    regenerate even if cached
 */
import { answerModel } from "../lib/ai";
import { getOrCreateSummary, summaryGenerator, SUMMARY_DOC_TYPES } from "../lib/summaries";
import { supabaseAdmin } from "../lib/supabase";
import { loadEnv } from "./load-env";

loadEnv();

async function main() {
  const all = process.argv.includes("--all");
  const force = process.argv.includes("--force");
  const db = supabaseAdmin();
  const model = answerModel();
  const deps = { generate: summaryGenerator(model.model), model: model.id };

  let q = db
    .from("documents")
    .select("id, title, issue_date")
    .in("doc_type", [...SUMMARY_DOC_TYPES])
    .order("issue_date", { ascending: false, nullsFirst: false });
  if (!all) q = q.limit(5);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  if (!data?.length) {
    console.log("No circulars loaded.");
    return;
  }

  let total = 0;
  for (const d of data) {
    process.stdout.write(`- ${d.title} ... `);
    const res = await getOrCreateSummary(db, d.id, deps, { force });
    if (res.status !== "ok") {
      console.log(res.status);
      continue;
    }
    total += res.costUSD;
    const a = res.summary.answer;
    console.log(
      res.cached
        ? "cached"
        : `${a.claims.length} verified points, ${a.removedCount} removed, $${res.costUSD.toFixed(4)}`,
    );
  }
  console.log(`Total cost: $${total.toFixed(4)}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
