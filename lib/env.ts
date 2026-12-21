import { z } from "zod";

/**
 * Server-side environment. Parsed lazily so `next build` works without secrets;
 * each consumer asks only for what it needs and gets a clear error if it's missing.
 */
const serverEnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  // Which provider serves the language models. Embeddings always use OpenAI.
  AI_PROVIDER: z.enum(["openai", "anthropic"]).default("openai"),
  // Defaults depend on AI_PROVIDER (see lib/ai.ts).
  ANSWER_MODEL: z.string().min(1).optional(),
  CHEAP_MODEL: z.string().min(1).optional(),
  EMBEDDING_MODEL: z.string().min(1).default("text-embedding-3-small"),
  NEXT_PUBLIC_SUPABASE_URL: z.url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  DATABASE_URL: z.string().min(1).optional(),
  UPSTASH_REDIS_REST_URL: z.url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
  MAX_QUESTION_CHARS: z.coerce.number().int().positive().default(1000),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (!cached) {
    // Treat empty strings as unset so a blank line in .env doesn't fail URL validation.
    const raw = Object.fromEntries(
      Object.entries(process.env).filter(([, v]) => v !== undefined && v !== ""),
    );
    cached = serverEnvSchema.parse(raw);
  }
  return cached;
}

/** Returns the value of a required variable or throws a readable error. */
export function requireEnv<K extends keyof ServerEnv>(key: K): NonNullable<ServerEnv[K]> {
  const value = serverEnv()[key];
  if (value === undefined || value === null || value === "") {
    throw new Error(`Missing environment variable ${String(key)}. See .env.example.`);
  }
  return value as NonNullable<ServerEnv[K]>;
}
