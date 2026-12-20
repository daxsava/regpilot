import { createAnthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";
import { requireEnv, serverEnv } from "./env";

let provider: ReturnType<typeof createAnthropic> | undefined;

function anthropic() {
  provider ??= createAnthropic({ apiKey: requireEnv("ANTHROPIC_API_KEY") });
  return provider;
}

/** Main model: answers and circular summaries. */
export function answerModel(): { id: string; model: LanguageModel } {
  const id = serverEnv().ANSWER_MODEL;
  return { id, model: anthropic()(id) };
}

/** Cheap model: chunk tagging and query rewriting. */
export function cheapModel(): { id: string; model: LanguageModel } {
  const id = serverEnv().CHEAP_MODEL;
  return { id, model: anthropic()(id) };
}
