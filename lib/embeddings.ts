import { createOpenAI } from "@ai-sdk/openai";
import { embedMany } from "ai";
import { requireEnv, serverEnv } from "./env";

/** Swappable embedding backend. Vectors must match the DB column size (1536). */
export interface Embedder {
  readonly model: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<{ embeddings: number[][]; tokens: number }>;
}

export const EMBEDDING_DIMENSIONS = 1536;

export function openAIEmbedder(): Embedder {
  const model = serverEnv().EMBEDDING_MODEL;
  const openai = createOpenAI({ apiKey: requireEnv("OPENAI_API_KEY") });
  return {
    model,
    dimensions: EMBEDDING_DIMENSIONS,
    async embed(texts) {
      if (!texts.length) return { embeddings: [], tokens: 0 };
      const { embeddings, usage } = await embedMany({
        model: openai.embeddingModel(model),
        values: texts,
        maxParallelCalls: 2,
        providerOptions: { openai: { dimensions: EMBEDDING_DIMENSIONS } },
      });
      for (const e of embeddings) {
        if (e.length !== EMBEDDING_DIMENSIONS) {
          throw new Error(`Embedding has ${e.length} dims, expected ${EMBEDDING_DIMENSIONS}`);
        }
      }
      return { embeddings, tokens: usage?.tokens ?? 0 };
    },
  };
}

/** Text that gets embedded for a chunk: document and heading context, then the clause text. */
export function embeddingInput(c: {
  documentTitle: string;
  headingPath: string[];
  clauseRef: string | null;
  text: string;
}): string {
  return [c.documentTitle, c.headingPath.join(" > "), c.clauseRef ?? "", "", c.text]
    .filter((line, i) => i === 3 || line)
    .join("\n");
}
