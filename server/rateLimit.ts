import type { Request } from "express";
import { TooManyRequestsError } from "../shared/_core/errors.js";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

if (typeof setInterval !== "undefined") {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    if (buckets.size > 50_000) buckets.clear();
  }, 60_000);
  (timer as { unref?: () => void }).unref?.();
}

export function checkRateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > limit) throw TooManyRequestsError();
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
export function __clearRateLimits(): void {
  buckets.clear();
}
