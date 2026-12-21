import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { createAnthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";
import { serverEnv } from "./env";

const execFileAsync = promisify(execFile);

let provider: ReturnType<typeof createAnthropic> | undefined;

const MISSING_KEY =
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
    if (!token) throw new Error(MISSING_KEY);
    cached = { token, at: Date.now() };
    return token;
  };
}

function anthropic() {
  if (provider) return provider;
  const apiKey = serverEnv().ANTHROPIC_API_KEY;
  if (apiKey) {
    provider = createAnthropic({ apiKey });
  } else {
    const authToken = antTokenSource();
    if (!authToken) throw new Error(MISSING_KEY);
    provider = createAnthropic({ authToken });
  }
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
