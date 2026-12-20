import { z } from "zod";
import { answerModel } from "@/lib/ai";
import { logEvent } from "@/lib/logger";
import { aiRateLimiter, clientIp } from "@/lib/ratelimit";
import { getOrCreateSummary, summaryGenerator } from "@/lib/summaries";
import { supabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const idSchema = z.uuid();

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

/** GET /api/updates/:id/summary — cached circular summary; generated (rate-limited) on a cache miss. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const parsed = idSchema.safeParse((await ctx.params).id);
  if (!parsed.success) return json(400, { error: "Invalid document id." });
  const documentId = parsed.data;

  let db, model;
  try {
    db = supabaseAdmin();
    model = answerModel();
  } catch {
    return json(503, { error: "RegPilot is not configured yet (missing API keys or database)." });
  }
  const deps = { generate: summaryGenerator(model.model), model: model.id };
  const started = performance.now();

  try {
    // Cache hits are free and not rate-limited.
    const cached = await getOrCreateSummary(db, documentId, deps, { allowGenerate: false });
    if (cached.status === "ok") return json(200, cached.summary);
    if (cached.status === "not_found") return json(404, { error: cached.message });
    if (cached.status === "unsupported") return json(422, { error: cached.message });

    const rl = await aiRateLimiter().limit(clientIp(req.headers));
    if (!rl.success) {
      return json(
        429,
        { error: "Too many requests. Please wait a minute and try again." },
        {
          "retry-after": String(Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000))),
        },
      );
    }

    const res = await getOrCreateSummary(db, documentId, deps);
    if (res.status !== "ok") return json(404, { error: "Summary unavailable." });
    logEvent("summary", {
      documentId,
      removedCount: res.summary.answer.removedCount,
      claims: res.summary.answer.claims.length,
      latencyMs: Math.round(performance.now() - started),
      costUSD: Number(res.costUSD.toFixed(6)),
    });
    return json(200, res.summary);
  } catch (err) {
    logEvent("summary_error", {
      documentId,
      message: err instanceof Error ? err.message : String(err),
    });
    return json(500, { error: "Couldn't generate the summary. Please try again." });
  }
}
