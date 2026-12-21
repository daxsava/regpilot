/**
 * Reasoning depth for a call, written for both providers. Each provider reads only
 * its own key, so passing both is safe whichever AI_PROVIDER is active.
 *
 * "none" turns reasoning off on OpenAI. Anthropic has no "none" effort level, so it
 * gets "low" there.
 */
export type ReasoningLevel = "none" | "low" | "medium";

export function reasoningOptions(level: ReasoningLevel): Record<string, Record<string, string>> {
  return {
    anthropic: { effort: level === "none" ? "low" : level },
    openai: { reasoningEffort: level },
  };
}

/**
 * Levels per call, chosen by measurement (Dec 2026, gpt-5.4 family): "low" halves answer
 * latency versus "medium" with the same verified-claim counts; the query rewrite is a
 * short extraction task that needs no reasoning.
 */
export const REASONING = {
  answer: "low",
  rewrite: "none",
  tagging: "low",
  summary: "medium",
} as const satisfies Record<string, ReasoningLevel>;
