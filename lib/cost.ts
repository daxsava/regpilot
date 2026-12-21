/**
 * USD prices per million tokens (Anthropic / OpenAI list prices, Dec 2026).
 * Unknown models cost 0 and are flagged so the eval report doesn't silently under-count.
 */
export const PRICES: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "gpt-5.4": { input: 2.5, output: 15 },
  "gpt-5.4-mini": { input: 0.75, output: 4.5 },
  "gpt-5.4-nano": { input: 0.2, output: 1.25 },
  "text-embedding-3-small": { input: 0.02, output: 0 },
  "text-embedding-3-large": { input: 0.13, output: 0 },
};

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export function costUSD(model: string, usage: TokenUsage): number {
  const p = PRICES[model];
  if (!p) return 0;
  return (usage.inputTokens * p.input + usage.outputTokens * p.output) / 1_000_000;
}

export function hasPrice(model: string): boolean {
  return model in PRICES;
}

/** Accumulates usage and cost across calls (one request, one ingest run, one eval run). */
export class CostTracker {
  private byModel = new Map<string, TokenUsage>();

  add(model: string, usage: Partial<TokenUsage> | undefined): void {
    const cur = this.byModel.get(model) ?? { inputTokens: 0, outputTokens: 0 };
    cur.inputTokens += usage?.inputTokens ?? 0;
    cur.outputTokens += usage?.outputTokens ?? 0;
    this.byModel.set(model, cur);
  }

  get totalUSD(): number {
    let sum = 0;
    for (const [model, usage] of this.byModel) sum += costUSD(model, usage);
    return sum;
  }

  get totals(): TokenUsage {
    let inputTokens = 0;
    let outputTokens = 0;
    for (const u of this.byModel.values()) {
      inputTokens += u.inputTokens;
      outputTokens += u.outputTokens;
    }
    return { inputTokens, outputTokens };
  }

  summary(): Record<string, TokenUsage & { usd: number }> {
    return Object.fromEntries(
      [...this.byModel].map(([m, u]) => [m, { ...u, usd: Number(costUSD(m, u).toFixed(6)) }]),
    );
  }
}
