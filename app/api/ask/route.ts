import { serverEnv } from "@/lib/env";
import { logAsk, logEvent } from "@/lib/logger";
import { defaultPipelineDeps, runPipeline } from "@/lib/pipeline";
import { aiRateLimiter, clientIp } from "@/lib/ratelimit";
import { askRequestSchema, type AskEvent } from "@/lib/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/**
 * POST /api/ask  { question, entityType? }
 * Streams NDJSON AskEvent lines: stage updates, then one result (or error).
 */
export async function POST(req: Request) {
  const env = serverEnv();

  const rl = await aiRateLimiter().limit(clientIp(req.headers));
  if (!rl.success) {
    return json(
      429,
      { error: "Too many questions. Please wait a minute and try again." },
      { "retry-after": String(Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000))) },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Request body must be JSON." });
  }
  const parsed = askRequestSchema(env.MAX_QUESTION_CHARS).safeParse(body);
  if (!parsed.success) {
    return json(400, { error: parsed.error.issues[0]?.message ?? "Invalid request." });
  }
  const input = parsed.data;

  let deps;
  try {
    deps = defaultPipelineDeps();
  } catch (err) {
    logEvent("ask_config_error", { message: err instanceof Error ? err.message : String(err) });
    return json(503, { error: "RegPilot is not configured yet (missing API keys or database)." });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AskEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        const result = await runPipeline(input, deps, { onEvent: send });
        send({ type: "result", answer: result.answer });
        const totals = result.cost.totals;
        logAsk({
          route: "/api/ask",
          questionLength: input.question.length,
          entityType: input.entityType,
          retrievedChunkIds: result.retrieved.map((c) => c.id),
          validationErrors: result.trace.validationErrors.map((e) => e.code),
          repairAttempts: result.trace.repairAttempts,
          relinkedCitations: result.trace.relinkedCitations,
          firstPassValid: result.trace.firstPassValid,
          finalValid: result.trace.finalValid,
          removedCount: result.trace.removedCount,
          status: result.answer.status,
          latencyMs: result.latencyMs,
          inputTokens: totals.inputTokens,
          outputTokens: totals.outputTokens,
          costUSD: result.costUSD,
        });
      } catch (err) {
        logEvent("ask_error", {
          questionLength: input.question.length,
          entityType: input.entityType,
          message: err instanceof Error ? err.message : String(err),
        });
        send({ type: "error", message: "Something went wrong while answering. Please try again." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-ratelimit-remaining": String(rl.remaining),
    },
  });
}
