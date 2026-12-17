export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

type GlobalWithLimiter = typeof globalThis & {
  __lumeRateLimitBuckets?: Map<string, Bucket>;
};

/**
 * Fixed-window limiter that lives in process memory. This is intentionally
 * simple and dependency-free. For a multi-instance deployment, swap this
 * module for a Redis-backed implementation with the same interface.
 */
export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const store = globalThis as GlobalWithLimiter;
  const buckets = (store.__lumeRateLimitBuckets ??= new Map<string, Bucket>());
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(bucketKey);
    }
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0, remaining: Math.max(0, limit - 1) };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      remaining: 0,
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0, remaining: Math.max(0, limit - existing.count) };
}
