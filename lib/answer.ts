/**
 * Answer → validate → repair → fallback.
 *
 * 1. Ask the main model for a structured answer citing short source ids.
 * 2. Validate it with code (lib/validate.ts).
 * 3. If invalid, send the exact error list back and retry (up to maxRepairs).
 * 4. Pick the best attempt and prune anything still unverifiable; count removals.
 */
import { generateObject, NoObjectGeneratedError, type LanguageModel, type ModelMessage } from "ai";
import { ANSWER_SYSTEM_PROMPT, buildAnswerPrompt, buildRepairPrompt } from "./prompts";
import {
  modelAnswerSchema,
  NOT_FOUND_MESSAGE,
  type AnswerClaim,
  type AskEvent,
  type ClaimKind,
  type CitedSource,
  type Confidence,
  type FinalAnswer,
  type ModelAnswer,
  type PromptSource,
  type RetrievedChunk,
} from "./schemas";
import {
  pruneAnswer,
  relinkCitations,
  validateAnswer,
  type ValidateOptions,
  type ValidationError,
  type ValidationResult,
  type ValidationSource,
} from "./validate";
import { REASONING, reasoningOptions } from "@/lib/reasoning";

export interface TokenUsageLike {
  inputTokens: number;
  outputTokens: number;
}

/** Thrown by a generator when the model output didn't parse as the schema. */
export class AnswerSchemaError extends Error {
  constructor(
    message: string,
    readonly rawText: string,
    readonly usage: TokenUsageLike,
  ) {
    super(message);
    this.name = "AnswerSchemaError";
  }
}

export type GenerateAnswer = (args: {
  system: string;
  messages: ModelMessage[];
}) => Promise<{ object: ModelAnswer; usage: TokenUsageLike }>;

export function modelAnswerGenerator(model: LanguageModel): GenerateAnswer {
  return async ({ system, messages }) => {
    try {
      const res = await generateObject({
        model,
        schema: modelAnswerSchema,
        system,
        messages,
        maxRetries: 1,
        providerOptions: reasoningOptions(REASONING.answer),
      });
      return {
        object: res.object,
        usage: {
          inputTokens: res.usage.inputTokens ?? 0,
          outputTokens: res.usage.outputTokens ?? 0,
        },
      };
    } catch (err) {
      if (NoObjectGeneratedError.isInstance(err)) {
        throw new AnswerSchemaError(err.message, err.text ?? "", {
          inputTokens: err.usage?.inputTokens ?? 0,
          outputTokens: err.usage?.outputTokens ?? 0,
        });
      }
      throw err;
    }
  };
}

export interface AttemptLog {
  attempt: number; // 1 = first draft
  valid: boolean;
  keepableClaims: number;
  totalClaims: number;
  errorCodes: string[];
}

export interface AnswerTrace {
  attempts: AttemptLog[];
  repairAttempts: number;
  firstPassValid: boolean;
  finalValid: boolean; // chosen attempt passed validation without pruning
  removedCount: number;
  usage: TokenUsageLike;
  validationErrors: ValidationError[]; // errors of the chosen attempt
  /** Citations whose source number code corrected (quote matched another source exactly). */
  relinkedCitations: number;
}

export interface AnswerResult {
  answer: FinalAnswer;
  trace: AnswerTrace;
}

export function toPromptSources(chunks: RetrievedChunk[]): PromptSource[] {
  return chunks.map((c, i) => ({ ...c, sourceId: `S${i + 1}` }));
}

function toValidationSources(sources: PromptSource[]): ValidationSource[] {
  return sources.map((s) => ({
    sourceId: s.sourceId,
    text: s.text,
    clauseRef: s.clauseRef,
    headingPath: s.headingPath,
    documentTitle: s.document.title,
  }));
}

function notFound(notCovered: string | null, removedCount = 0): FinalAnswer {
  return {
    status: "not_found",
    summary: NOT_FOUND_MESSAGE,
    claims: [],
    confidence: "low",
    notCovered,
    removedCount,
    sources: [],
  };
}

const DOWNGRADE: Record<Confidence, Confidence> = { high: "medium", medium: "medium", low: "low" };

/** Map a pruned model answer to the client shape, numbering sources by first citation. */
export function buildFinalAnswer(
  pruned: ModelAnswer,
  sources: PromptSource[],
  removedCount: number,
): FinalAnswer {
  if (!pruned.claims.length) return notFound(pruned.not_covered, removedCount);

  const byId = new Map(sources.map((s) => [s.sourceId.toUpperCase(), s]));
  const numbers = new Map<string, number>();
  const cited: CitedSource[] = [];

  const claims: AnswerClaim[] = pruned.claims.map((claim) => ({
    text: claim.text.trim(),
    ...(claimKind(claim) ? { kind: claimKind(claim) } : {}),
    citations: claim.citations.map((cit) => {
      const src = byId.get(cit.chunk_id.trim().toUpperCase())!;
      let n = numbers.get(src.id);
      if (n === undefined) {
        n = cited.length + 1;
        numbers.set(src.id, n);
        cited.push({
          number: n,
          chunkId: src.id,
          clauseRef: src.clauseRef,
          headingPath: src.headingPath,
          page: src.page,
          pageEnd: src.pageEnd,
          text: src.text,
          document: src.document,
        });
      }
      return { chunkId: src.id, sourceNumber: n, quote: cit.quote.trim() };
    }),
  }));

  return {
    status: "answered",
    summary: pruned.answer_summary.trim() || null,
    claims,
    confidence: removedCount > 0 ? DOWNGRADE[pruned.confidence] : pruned.confidence,
    notCovered: pruned.not_covered?.trim() || null,
    removedCount,
    sources: cited,
  };
}

/** Structured outputs may carry an extra `kind` per claim (circular summaries). */
function claimKind(claim: ModelAnswer["claims"][number]): ClaimKind | undefined {
  const k = (claim as { kind?: unknown }).kind;
  return k === "change" || k === "action" ? k : undefined;
}

interface Attempt {
  object: ModelAnswer | null;
  validation: ValidationResult | null;
}

function keepableCount(a: Attempt): number {
  return a.validation?.claims.filter((c) => c.keepable).length ?? 0;
}

/** Prefer a fully valid attempt, then the most surviving claims, then the latest. */
function pickBest(attempts: Attempt[]): Attempt | null {
  let best: Attempt | null = null;
  for (const a of attempts) {
    if (!a.object || !a.validation) continue;
    if (!best) {
      best = a;
      continue;
    }
    const aValid = a.validation.valid ? 1 : 0;
    const bValid = best.validation!.valid ? 1 : 0;
    if (aValid > bValid || (aValid === bValid && keepableCount(a) >= keepableCount(best))) best = a;
  }
  return best;
}

export async function answerWithValidation(
  input: { question: string; entityType: string | null; chunks: RetrievedChunk[] },
  generate: GenerateAnswer,
  opts: {
    maxRepairs?: number;
    validate?: ValidateOptions;
    onEvent?: (e: AskEvent) => void;
    /** Override the prompts (e.g. circular summaries). Defaults to the Q&A prompts. */
    prompt?: { system: string; user: string };
  } = {},
): Promise<AnswerResult> {
  const maxRepairs = opts.maxRepairs ?? 2;
  const emit = opts.onEvent ?? (() => {});
  const usage: TokenUsageLike = { inputTokens: 0, outputTokens: 0 };
  const sources = toPromptSources(input.chunks);
  const vSources = toValidationSources(sources);

  if (!sources.length) {
    return {
      answer: notFound("No passages in the loaded documents matched this question."),
      trace: {
        attempts: [],
        repairAttempts: 0,
        firstPassValid: false,
        finalValid: false,
        removedCount: 0,
        usage,
        validationErrors: [],
        relinkedCitations: 0,
      },
    };
  }

  const messages: ModelMessage[] = [
    {
      role: "user",
      content: opts.prompt?.user ?? buildAnswerPrompt(input.question, sources, input.entityType),
    },
  ];
  const attempts: Attempt[] = [];
  const logs: AttemptLog[] = [];
  let relinkedCitations = 0;

  for (let attempt = 1; attempt <= maxRepairs + 1; attempt++) {
    emit({ type: "stage", stage: attempt === 1 ? "drafting" : "repairing", attempt });

    let object: ModelAnswer | null = null;
    let errors: ValidationError[];
    let validation: ValidationResult | null = null;
    let previous: ModelAnswer | string;

    try {
      const res = await generate({ system: opts.prompt?.system ?? ANSWER_SYSTEM_PROMPT, messages });
      usage.inputTokens += res.usage.inputTokens;
      usage.outputTokens += res.usage.outputTokens;
      emit({ type: "stage", stage: "checking", attempt });
      const fixed = relinkCitations(res.object, vSources, opts.validate?.similarityThreshold);
      object = fixed.answer;
      relinkedCitations += fixed.relinked;
      validation = validateAnswer(object, vSources, opts.validate);
      errors = validation.errors;
      previous = object;
    } catch (err) {
      if (!(err instanceof AnswerSchemaError)) throw err;
      usage.inputTokens += err.usage.inputTokens;
      usage.outputTokens += err.usage.outputTokens;
      errors = [
        {
          code: "schema",
          claimIndex: null,
          message:
            "The answer was not valid JSON matching the required schema. Return the complete JSON object.",
        },
      ];
      previous = err.rawText.slice(0, 4000);
    }

    attempts.push({ object, validation });
    logs.push({
      attempt,
      valid: validation?.valid ?? false,
      keepableClaims: validation?.claims.filter((c) => c.keepable).length ?? 0,
      totalClaims: object?.claims.length ?? 0,
      errorCodes: errors.map((e) => e.code),
    });

    if (validation?.valid) break;
    if (attempt <= maxRepairs) {
      messages.push(
        {
          role: "assistant",
          content:
            typeof previous === "string" ? previous || "(no output)" : JSON.stringify(previous),
        },
        { role: "user", content: buildRepairPrompt(previous, errors) },
      );
    }
  }

  const best = pickBest(attempts);
  const firstPassValid = logs[0]?.valid ?? false;
  if (!best?.object || !best.validation) {
    emit({ type: "stage", stage: "done" });
    return {
      answer: notFound(null),
      trace: {
        attempts: logs,
        repairAttempts: logs.length - 1,
        firstPassValid,
        finalValid: false,
        removedCount: 0,
        usage,
        validationErrors: [],
        relinkedCitations,
      },
    };
  }

  const pruned = pruneAnswer(best.object, best.validation);
  const removedCount = pruned.removedClaims;
  const answer = buildFinalAnswer(pruned.answer, sources, removedCount);
  emit({ type: "stage", stage: "done" });

  return {
    answer,
    trace: {
      attempts: logs,
      repairAttempts: logs.length - 1,
      firstPassValid,
      finalValid: best.validation.valid,
      removedCount,
      usage,
      validationErrors: best.validation.errors,
      relinkedCitations,
    },
  };
}
