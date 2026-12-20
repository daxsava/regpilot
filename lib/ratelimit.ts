import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { serverEnv } from "./env";

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number; // epoch ms
}

export interface RateLimiter {
  limit(key: string): Promise<RateLimitResult>;
}

/** Sliding-window limiter kept in process memory. For local dev / single instance only. */
export function memoryRateLimiter(
  limit: number,
  windowMs: number,
  now: () => number = Date.now,
): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    async limit(key) {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((ts) => t - ts < windowMs);
      const success = recent.length < limit;
      if (success) recent.push(t);
      hits.set(key, recent);
      // Opportunistic cleanup so the map doesn't grow forever.
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (!v.some((ts) => t - ts < windowMs)) hits.delete(k);
      }
      return {
        success,
        limit,
        remaining: Math.max(0, limit - recent.length),
        reset: (recent[0] ?? t) + windowMs,
      };
    },
  };
}

let limiter: RateLimiter | undefined;

/** Upstash Redis when configured, otherwise the in-memory fallback. */
export function aiRateLimiter(): RateLimiter {
  if (limiter) return limiter;
  const env = serverEnv();
  const perMinute = env.RATE_LIMIT_PER_MINUTE;
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    const rl = new Ratelimit({
      redis: new Redis({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN }),
      limiter: Ratelimit.slidingWindow(perMinute, "1 m"),
      prefix: "regpilot:ai",
      analytics: false,
    });
    limiter = {
      async limit(key) {
        const r = await rl.limit(key);
        return { success: r.success, limit: r.limit, remaining: r.remaining, reset: r.reset };
      },
    };
  } else {
    limiter = memoryRateLimiter(perMinute, 60_000);
  }
  return limiter;
}

/** Client IP from proxy headers (Vercel sets x-forwarded-for). */
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return headers.get("x-real-ip")?.trim() || "unknown";
}
