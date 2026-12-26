import type { DbExecutor } from "@/lib/db";
import { sha256Hex } from "@/lib/security/crypto";

export const TMS_RATE_LIMIT_PER_MINUTE = 30;
// Leave 1 req/min headroom for safety against clock skew across instances
const EFFECTIVE_LIMIT = 29;

function getWindowStartIso(nowMs: number): string {
  const minuteStart = Math.floor(nowMs / 60000) * 60000;
  return new Date(minuteStart).toISOString();
}

export interface RateLimitReservation {
  allowed: boolean;
  retryAfterMs: number;
  count: number;
}

/**
 * Durable, shared PostgreSQL per-API-key rate limiter.
 * Works identically across serverless Vercel instances because the counter
 * lives in `tms_rate_limits` keyed by `(api_key_hash, window_start)`.
 * Never stores plaintext API keys.
 */
export async function reserveRateLimitSlot(
  db: DbExecutor,
  apiKey: string,
  options?: { limit?: number; nowMs?: number }
): Promise<RateLimitReservation> {
  const nowMs = options?.nowMs ?? Date.now();
  const limit = options?.limit ?? EFFECTIVE_LIMIT;
  const apiKeyHash = sha256Hex(apiKey);
  const windowStart = getWindowStartIso(nowMs);

  const res = await db.query<{ request_count: number }>(
    `INSERT INTO tms_rate_limits (api_key_hash, window_start, request_count, updated_at)
     VALUES ($1, $2::timestamptz, 1, NOW())
     ON CONFLICT (api_key_hash, window_start)
     DO UPDATE SET
       request_count = tms_rate_limits.request_count + 1,
       updated_at = NOW()
     RETURNING request_count`,
    [apiKeyHash, windowStart]
  );

  const count = Number(res.rows[0]?.request_count ?? 1);
  if (count <= limit) {
    return { allowed: true, retryAfterMs: 0, count };
  }

  const nextWindowMs = Math.floor(nowMs / 60000) * 60000 + 60000;
  return {
    allowed: false,
    retryAfterMs: Math.max(500, nextWindowMs - nowMs + 150),
    count,
  };
}

export async function waitForRateLimitSlot(
  db: DbExecutor,
  apiKey: string,
  maxWaitMs = 15000,
  limit?: number
): Promise<void> {
  const started = Date.now();
  while (true) {
    const slot = await reserveRateLimitSlot(db, apiKey, { limit });
    if (slot.allowed) return;
    const elapsed = Date.now() - started;
    if (elapsed + slot.retryAfterMs > maxWaitMs) {
      throw new RateLimitExceededError(slot.retryAfterMs);
    }
    await new Promise((r) => setTimeout(r, Math.min(slot.retryAfterMs, 5000)));
  }
}

export class RateLimitExceededError extends Error {
  retryAfterMs: number;
  constructor(retryAfterMs: number) {
    super(`Local TMS rate limit budget exhausted; retry in ${retryAfterMs}ms`);
    this.name = "RateLimitExceededError";
    this.retryAfterMs = retryAfterMs;
  }
}
