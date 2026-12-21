/**
 * The full question → answer pipeline: retrieve, then answer/validate/repair.
 * Used by the /api/ask route and by `pnpm eval`, so both measure the same thing.
 */
import { answerModel, cheapModel } from "./ai";
import {
  answerWithValidation,
  modelAnswerGenerator,
  type AnswerTrace,
  type GenerateAnswer,
} from "./answer";
import { CostTracker } from "./cost";
import { openAIEmbedder } from "./embeddings";
import {
  embedderAdapter,
  modelQueryRewriter,
  retrieve,
  supabaseDocuments,
  supabaseSchedule,
  supabaseSearch,
  type RetrievalDeps,
} from "./retrieval";
import type { AskEvent, FinalAnswer, RetrievedChunk } from "./schemas";
import { supabasePublic } from "./supabase";

export interface PipelineDeps {
  retrieval: RetrievalDeps;
  generate: GenerateAnswer;
  models: { answer: string; cheap: string; embedding: string };
}

export function defaultPipelineDeps(): PipelineDeps {
  const answer = answerModel();
  const cheap = cheapModel();
  const embedder = openAIEmbedder();
  const db = supabasePublic();
  return {
    retrieval: {
      rewrite: modelQueryRewriter(cheap.model),
      embed: embedderAdapter(embedder),
      search: supabaseSearch(db),
      fetchDocuments: supabaseDocuments(db),
      fetchSchedule: supabaseSchedule(db),
    },
    generate: modelAnswerGenerator(answer.model),
    models: { answer: answer.id, cheap: cheap.id, embedding: embedder.model },
  };
}

export interface PipelineResult {
  answer: FinalAnswer;
  trace: AnswerTrace;
  retrieved: RetrievedChunk[];
  searchQuery: string;
  latencyMs: number;
  costUSD: number;
  cost: CostTracker;
}

export async function runPipeline(
  input: { question: string; entityType: string | null },
  deps: PipelineDeps,
  opts: { onEvent?: (e: AskEvent) => void; maxRepairs?: number } = {},
): Promise<PipelineResult> {
  const started = performance.now();
  const emit = opts.onEvent ?? (() => {});
  const cost = new CostTracker();

  emit({ type: "stage", stage: "searching" });
  const retrieved = await retrieve(input.question, input.entityType, deps.retrieval);
  cost.add(deps.models.cheap, retrieved.rewriteUsage);
  cost.add(deps.models.embedding, { inputTokens: retrieved.embeddingTokens });

  const { answer, trace } = await answerWithValidation(
    { question: input.question, entityType: input.entityType, chunks: retrieved.chunks },
    deps.generate,
    { onEvent: emit, maxRepairs: opts.maxRepairs },
  );
  cost.add(deps.models.answer, trace.usage);

  return {
    answer,
    trace,
    retrieved: retrieved.chunks,
    searchQuery: retrieved.query,
    latencyMs: Math.round(performance.now() - started),
    costUSD: cost.totalUSD,
    cost,
  };
}
