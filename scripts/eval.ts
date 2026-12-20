/**
 * Run every evaluation question through the full pipeline (same code as /api/ask)
 * and record citation validity, retrieval hit rate, refusals, repair effect,
 * latency and cost. Saves to eval_runs (shown on /accuracy).
 *
 *   pnpm eval                       all questions, save the run
 *   pnpm eval --limit 5             first 5 questions
 *   pnpm eval --only fme-net-worth  one question by id
 *   pnpm eval --no-save             don't write to the database
 *   pnpm eval --concurrency 3       parallel questions (default 2)
 */
import { execSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  computeMetrics,
  isRetrievalHit,
  loadEvalQuestions,
  metricsMarkdown,
  verifyShownAnswer,
  type EvalQuestion,
  type ScoredResult,
} from "../lib/eval";
import { defaultPipelineDeps, runPipeline, type PipelineDeps } from "../lib/pipeline";
import { supabaseAdmin } from "../lib/supabase";
import { loadEnv } from "./load-env";

loadEnv();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function gitSha(): string | null {
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

async function evaluate(q: EvalQuestion, deps: PipelineDeps): Promise<ScoredResult> {
  const base = {
    question: q.question,
    entityType: q.entity_type,
    answerable: q.answerable,
    expectedDocument: q.expected_document,
    expectedClauseRef: q.expected_clause_ref,
  };
  const started = performance.now();
  try {
    const res = await runPipeline({ question: q.question, entityType: q.entity_type }, deps);
    const modelCalled = res.trace.attempts.length > 0;
    return {
      ...base,
      status: res.answer.status,
      retrievalHit: q.answerable ? isRetrievalHit(q, res.retrieved) : null,
      firstPassValid: modelCalled && res.trace.firstPassValid,
      finalValid: modelCalled && res.trace.finalValid,
      repairAttempts: res.trace.repairAttempts,
      removedCount: res.answer.removedCount,
      latencyMs: Math.round(res.latencyMs),
      costUSD: res.costUSD,
      errorCodes: [...new Set(res.trace.validationErrors.map((e) => e.code))],
      modelCalled,
      shownValid: verifyShownAnswer(res.answer),
    };
  } catch (err) {
    return {
      ...base,
      status: "error",
      retrievalHit: null,
      firstPassValid: false,
      finalValid: false,
      repairAttempts: 0,
      removedCount: 0,
      latencyMs: Math.round(performance.now() - started),
      costUSD: 0,
      errorCodes: [],
      error: err instanceof Error ? err.message : String(err),
      modelCalled: false,
      shownValid: false,
    };
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const mark = (b: boolean | null) => (b === null ? "–" : b ? "✓" : "✗");

async function main() {
  const file = arg("file") ?? path.join(process.cwd(), "data/eval/questions.json");
  let questions = await loadEvalQuestions(file);
  const only = arg("only");
  if (only) questions = questions.filter((q) => q.id === only);
  const limit = Number(arg("limit"));
  if (limit > 0) questions = questions.slice(0, limit);
  if (!questions.length) throw new Error("No questions selected.");
  const concurrency = Math.max(1, Number(arg("concurrency")) || 2);
  const save = !process.argv.includes("--no-save");

  const deps = defaultPipelineDeps();
  console.log(
    `Evaluating ${questions.length} questions with ${deps.models.answer} + ${deps.models.cheap} (concurrency ${concurrency})\n`,
  );

  const results = await mapLimit(questions, concurrency, async (q, i) => {
    const r = await evaluate(q, deps);
    const outcome = r.status === "error" ? `ERROR ${r.error}` : r.status;
    console.log(
      `[${String(i + 1).padStart(2)}/${questions.length}] ${q.id.padEnd(28)} ${outcome.padEnd(10)} ` +
        `retrieval ${mark(r.retrievalHit)}  draft ${mark(r.modelCalled ? r.firstPassValid : null)}  ` +
        `final ${mark(r.modelCalled ? r.finalValid : null)}  repairs ${r.repairAttempts}  ` +
        `${(r.latencyMs / 1000).toFixed(1)}s  $${r.costUSD.toFixed(4)}`,
    );
    return r;
  });

  const metrics = computeMetrics(results);
  const date = new Date().toISOString().slice(0, 10);
  const md = metricsMarkdown(metrics, {
    date,
    models: `${deps.models.answer} + ${deps.models.cheap}`,
  });
  console.log(`\n${md}\n`);

  // Keep a local copy for the README regardless of --no-save.
  const outDir = path.join(process.cwd(), "data/eval/results");
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await writeFile(
    path.join(outDir, `${stamp}.json`),
    JSON.stringify({ metrics, results }, null, 2),
  );
  await writeFile(path.join(outDir, "latest.md"), md + "\n");

  if (!save) {
    console.log("Not saved (--no-save).");
    return;
  }

  const db = supabaseAdmin();
  const { error: qErr } = await db.from("eval_questions").upsert(
    questions.map((q) => ({
      question: q.question,
      entity_type: q.entity_type,
      expected_document: q.expected_document,
      expected_clause_ref: q.expected_clause_ref,
      answerable: q.answerable,
    })),
    { onConflict: "question" },
  );
  if (qErr) console.warn(`Couldn't sync eval_questions: ${qErr.message}`);

  // Strip internal fields before storing.
  const stored = results.map(({ modelCalled: _m, shownValid: _s, ...r }) => r);
  const { error } = await db.from("eval_runs").insert({
    git_sha: gitSha(),
    answer_model: deps.models.answer,
    cheap_model: deps.models.cheap,
    question_count: results.length,
    metrics,
    results: stored,
  });
  if (error) throw new Error(`Saving eval run failed: ${error.message}`);
  console.log("Saved to eval_runs. Open /accuracy to see it.");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
