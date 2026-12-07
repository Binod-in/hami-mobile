import type { Request } from "express";
import { sql } from "drizzle-orm";
import { TooManyRequestsError } from "../shared/_core/errors.js";
import { getDb } from "./db";

// Database-backed fixed windows so limits hold across instances (no
// in-memory buckets). A single atomic upsert per check; expired rows are
// swept by a periodic shared-table cleanup below.
export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const resetAt = new Date(Date.now() + windowMs);
  const result = (await db.execute(sql`
    INSERT INTO rate_limit_buckets AS rl (bucket_key, window_ms, reset_at, count)
    VALUES (${key}, ${windowMs}, ${resetAt}, 1)
    ON CONFLICT (bucket_key) DO UPDATE SET
      count = CASE WHEN rl.reset_at <= now() THEN 1 ELSE rl.count + 1 END,
      window_ms = EXCLUDED.window_ms,
      reset_at = CASE WHEN rl.reset_at <= now() THEN EXCLUDED.reset_at ELSE rl.reset_at END
    RETURNING count
  `)) as unknown as { rows?: Array<{ count?: unknown }> };
  const count = Number(result.rows?.[0]?.count ?? 0);
  if (count > limit) throw TooManyRequestsError();
}

if (typeof setInterval !== "undefined") {
  const timer = setInterval(() => {
    void (async () => {
      try {
        const db = await getDb();
        if (!db) return;
        await db.execute(sql`DELETE FROM rate_limit_buckets WHERE reset_at < now()`);
      } catch {
        // Cleanup is best-effort; buckets self-heal on next use.
      }
    })();
  }, 10 * 60_000);
  (timer as { unref?: () => void }).unref?.();
}

export function rateLimitKey(...parts: Array<string | undefined>): string {
  return parts.map((part) => part ?? "-").join(":");
}

export function clientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) return forwarded.split(",")[0].trim();
  return req.ip ?? req.socket?.remoteAddress ?? "unknown";
}

/** Test hook: resets all buckets. */
export async function __clearRateLimits(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`DELETE FROM rate_limit_buckets`);
}
