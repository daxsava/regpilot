import { describe, expect, it } from "vitest";
import { DEFAULT_MODELS } from "@/lib/ai";
import { hasPrice } from "@/lib/cost";
import { reasoningOptions } from "@/lib/reasoning";

describe("AI provider config", () => {
  it("has a price for every default model, so eval costs are never silently zero", () => {
    for (const models of Object.values(DEFAULT_MODELS)) {
      expect(hasPrice(models.answer)).toBe(true);
      expect(hasPrice(models.cheap)).toBe(true);
    }
  });

  it("sets reasoning depth for both providers", () => {
    expect(reasoningOptions("low")).toEqual({
      anthropic: { effort: "low" },
      openai: { reasoningEffort: "low" },
    });
  });

  it("maps 'none' to Anthropic's lowest effort, since it has no 'none'", () => {
    expect(reasoningOptions("none")).toEqual({
      anthropic: { effort: "low" },
      openai: { reasoningEffort: "none" },
    });
  });
});
