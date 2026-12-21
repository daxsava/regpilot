import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { requireEnv, serverEnv } from "./env";

const execFileAsync = promisify(execFile);

/** Default models per provider; override with ANSWER_MODEL / CHEAP_MODEL. */
export const DEFAULT_MODELS = {
  openai: { answer: "gpt-5.4", cheap: "gpt-5.4-mini" },
  anthropic: { answer: "claude-sonnet-5-5", cheap: "claude-haiku-5-5" },
} as const;

type ModelFactory = (id: string) => LanguageModel;
let factory: ModelFactory | undefined;

const MISSING_ANTHROPIC_KEY =
  "Missing environment variable ANTHROPIC_API_KEY. See .env.example " +
  "(for local runs you can instead sign in once with `ant auth login`).";

/**
 * Local development only: a short-lived token from the `ant` CLI sign-in
 * (`ant auth login`), so scripts work without an API key in .env.local.
 * `ant` renews the token itself; we re-read it at most once a minute.
 * Never used on Vercel, which needs a real ANTHROPIC_API_KEY.
 */
function antTokenSource(): (() => Promise<string>) | null {
  if (process.env.VERCEL || process.env.NODE_ENV === "test") return null;
  const args = ["auth", "print-credentials", "--access-token"];
  try {
    execFileSync("ant", args, { stdio: ["ignore", "pipe", "ignore"], timeout: 15_000 });
  } catch {
    return null; // ant not installed or not signed in
  }
  let cached: { token: string; at: number } | undefined;
  return async () => {
    if (cached && Date.now() - cached.at < 60_000) return cached.token;
    const { stdout } = await execFileAsync("ant", args, { timeout: 15_000 });
    const token = stdout.trim();
    if (!token) throw new Error(MISSING_ANTHROPIC_KEY);
    cached = { token, at: Date.now() };
    return token;
  };
}

function anthropicFactory(): ModelFactory {
  const apiKey = serverEnv().ANTHROPIC_API_KEY;
  if (apiKey) return createAnthropic({ apiKey });
  const authToken = antTokenSource();
  if (!authToken) throw new Error(MISSING_ANTHROPIC_KEY);
  return createAnthropic({ authToken });
}

function openaiFactory(): ModelFactory {
  // Responses API; structured output goes through OpenAI's strict JSON schema mode.
  return createOpenAI({ apiKey: requireEnv("OPENAI_API_KEY") });
}

function model(id: string): LanguageModel {
  factory ??= serverEnv().AI_PROVIDER === "anthropic" ? anthropicFactory() : openaiFactory();
  return factory(id);
}

/** Main model: answers and circular summaries. */
export function answerModel(): { id: string; model: LanguageModel } {
  const env = serverEnv();
  const id = env.ANSWER_MODEL ?? DEFAULT_MODELS[env.AI_PROVIDER].answer;
  return { id, model: model(id) };
}

/** Cheap model: chunk tagging and query rewriting. */
export function cheapModel(): { id: string; model: LanguageModel } {
  const env = serverEnv();
  const id = env.CHEAP_MODEL ?? DEFAULT_MODELS[env.AI_PROVIDER].cheap;
  return { id, model: model(id) };
}
