/** Shape of eval_runs.metrics and eval_runs.results (written by `pnpm eval`, read by /accuracy). */
export interface EvalMetrics {
  questionCount: number;
  answerableCount: number;
  unanswerableCount: number;
  /** Share of answers whose citations all passed validation on the first draft (before repair). */
  citationValidityBeforeRepair: number;
  /** Same, after the repair loop (before fallback pruning). */
  citationValidityAfterRepair: number;
  /** Share of answers shown to users that only contain verified claims (after fallback). Always 1 by design. */
  citationValidityShown: number;
  /** Share of answerable questions whose expected clause is in the top-k retrieved chunks. */
  retrievalHitRate: number;
  /** Share of unanswerable questions where the system declined. */
  correctRefusalRate: number;
  /** Share of answerable questions that got an answer (not a refusal). */
  answerRate: number;
  avgRepairAttempts: number;
  avgRemovedStatements: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  avgCostUSD: number;
  totalCostUSD: number;
  errorCount: number;
}

export interface EvalQuestionResult {
  question: string;
  entityType: string | null;
  answerable: boolean;
  expectedDocument: string | null;
  expectedClauseRef: string | null;
  status: "answered" | "not_found" | "error";
  retrievalHit: boolean | null;
  firstPassValid: boolean;
  finalValid: boolean;
  repairAttempts: number;
  removedCount: number;
  latencyMs: number;
  costUSD: number;
  errorCodes: string[];
  error?: string;
}

export interface EvalRunRow {
  id: string;
  created_at: string;
  git_sha: string | null;
  answer_model: string;
  cheap_model: string;
  question_count: number;
  metrics: EvalMetrics;
  results: EvalQuestionResult[];
}
