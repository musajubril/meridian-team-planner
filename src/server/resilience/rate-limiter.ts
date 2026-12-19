/**
 * Serialized Minimum-Interval Rate Limiter (FIFO queue).
 * Used to strictly enforce OpenStreetMap Nominatim's 1 request/second fair-use policy
 * across concurrent requests without dropping callers.
 */
export class MinIntervalRateLimiter {
  private lastExecutionMs = 0;
  private queueTail: Promise<void> = Promise.resolve();
  private queuedCount = 0;
  private totalThrottled = 0;
  private totalWaitMs = 0;

  constructor(private readonly minIntervalMs: number) {}

  async schedule<T>(task: () => Promise<T>): Promise<T> {
    this.queuedCount += 1;

    const releasePrevious = this.queueTail;
    let resolveCurrent!: () => void;
    this.queueTail = new Promise<void>((resolve) => {
      resolveCurrent = resolve;
    });

    await releasePrevious;

    try {
      const now = Date.now();
      const elapsed = now - this.lastExecutionMs;
      const waitMs =
        this.lastExecutionMs > 0 ? Math.max(0, this.minIntervalMs - elapsed) : 0;

      if (waitMs > 0) {
        this.totalThrottled += 1;
        this.totalWaitMs += waitMs;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }

      this.lastExecutionMs = Date.now();
      return await task();
    } finally {
      this.queuedCount = Math.max(0, this.queuedCount - 1);
      resolveCurrent();
    }
  }

  getStats() {
    return {
      minIntervalMs: this.minIntervalMs,
      queuedRequests: this.queuedCount,
      totalThrottledRequests: this.totalThrottled,
      totalWaitMs: this.totalWaitMs,
    };
  }
}

/**
 * Sliding-window inbound rate limiter for protecting Route Handlers from burst abuse.
 */
export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number
  ) {}

  consume(key: string): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    recent.push(now);
    this.buckets.set(key, recent);

    // Opportunistic pruning when map grows large
    if (this.buckets.size > 500) {
      for (const [k, timestamps] of this.buckets.entries()) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
          this.buckets.delete(k);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      retryAfterSeconds: 0,
    };
  }
}

const globalForLimiters = globalThis as unknown as {
  __meridianNominatimLimiter?: MinIntervalRateLimiter;
  __meridianInboundLimiter?: SlidingWindowLimiter;
};

// 1100ms spacing guarantees strict compliance with Nominatim's 1 req/sec policy
export const nominatimRateLimiter =
  globalForLimiters.__meridianNominatimLimiter ?? new MinIntervalRateLimiter(1100);

// 120 requests / minute per client IP on API routes
export const inboundApiLimiter =
  globalForLimiters.__meridianInboundLimiter ?? new SlidingWindowLimiter(120, 60_000);

if (process.env.NODE_ENV !== "production") {
  globalForLimiters.__meridianNominatimLimiter = nominatimRateLimiter;
  globalForLimiters.__meridianInboundLimiter = inboundApiLimiter;
}
