/**
 * Reasoning depth for a call, written for both providers. Each provider reads only
 * its own key, so passing both is safe whichever AI_PROVIDER is active.
 */
export function reasoningOptions(level: "low" | "medium"): Record<string, Record<string, string>> {
  return {
    anthropic: { effort: level },
    openai: { reasoningEffort: level },
  };
}
