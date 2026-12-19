import { describe, expect, it, vi } from "vitest";
import { CircuitBreaker, CircuitOpenError } from "@/server/resilience/circuit-breaker";
import { fetchUpstreamJson, UpstreamHttpError } from "@/server/resilience/http-client";
import {
  MinIntervalRateLimiter,
  SlidingWindowLimiter,
} from "@/server/resilience/rate-limiter";

describe("HTTP resilience, circuit breaker, and rate limiting", () => {
  it("retries transient 503 responses and succeeds when upstream recovers", async () => {
    const breaker = new CircuitBreaker("open-meteo", 3, 5000);
    let attempts = 0;

    const fakeFetch = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response("Temporary outage", { status: 503 });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const res = await fetchUpstreamJson({
      provider: "open-meteo",
      url: "https://api.open-meteo.com/v1/forecast?test=1",
      maxRetries: 2,
      baseDelayMs: 10,
      circuitBreaker: breaker,
      fetchImpl: fakeFetch,
    });

    expect(attempts).toBe(2);
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ ok: true });
    expect(breaker.getState()).toBe("CLOSED");
  });

  it("fails fast without retrying non-retryable 400 responses", async () => {
    const breaker = new CircuitBreaker("nominatim", 3, 5000);
    const fakeFetch = vi.fn(
      async () => new Response("Bad Request", { status: 400 })
    ) as unknown as typeof fetch;

    await expect(
      fetchUpstreamJson({
        provider: "nominatim",
        url: "https://nominatim.openstreetmap.org/search?q=bad",
        maxRetries: 3,
        baseDelayMs: 10,
        circuitBreaker: breaker,
        fetchImpl: fakeFetch,
      })
    ).rejects.toBeInstanceOf(UpstreamHttpError);

    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it("treats allowedErrorStatuses (e.g. Nager.Date 404) as non-fatal without opening circuit", async () => {
    const breaker = new CircuitBreaker("nager-date", 2, 5000);
    const fakeFetch = vi.fn(
      async () => new Response("Not Found", { status: 404 })
    ) as unknown as typeof fetch;

    const res = await fetchUpstreamJson({
      provider: "nager-date",
      url: "https://date.nager.at/api/v3/PublicHolidays/2026/IN",
      allowedErrorStatuses: [404],
      circuitBreaker: breaker,
      fetchImpl: fakeFetch,
    });

    expect(res.status).toBe(404);
    expect(res.data).toBeNull();
    expect(breaker.getState()).toBe("CLOSED");
  });

  it("opens the circuit breaker after threshold consecutive failures and recovers after cooldown", async () => {
    const breaker = new CircuitBreaker("open-meteo", 2, 40);

    await expect(
      breaker.execute(async () => {
        throw new Error("boom-1");
      })
    ).rejects.toThrow("boom-1");
    expect(breaker.getState()).toBe("CLOSED");

    await expect(
      breaker.execute(async () => {
        throw new Error("boom-2");
      })
    ).rejects.toThrow("boom-2");
    expect(breaker.getState()).toBe("OPEN");

    // Immediate next call fails fast with CircuitOpenError
    await expect(breaker.execute(async () => "ok")).rejects.toBeInstanceOf(
      CircuitOpenError
    );

    // Wait past cooldown -> HALF_OPEN -> succeeds -> CLOSED
    await new Promise((r) => setTimeout(r, 55));
    expect(breaker.getState()).toBe("HALF_OPEN");
    const recovered = await breaker.execute(async () => "recovered");
    expect(recovered).toBe("recovered");
    expect(breaker.getState()).toBe("CLOSED");
  });

  it("enforces minimum execution spacing across concurrent Nominatim rate-limited calls", async () => {
    const limiter = new MinIntervalRateLimiter(60);
    const timestamps: number[] = [];

    await Promise.all([
      limiter.schedule(async () => {
        timestamps.push(Date.now());
      }),
      limiter.schedule(async () => {
        timestamps.push(Date.now());
      }),
      limiter.schedule(async () => {
        timestamps.push(Date.now());
      }),
    ]);

    expect(timestamps).toHaveLength(3);
    expect(timestamps[1] - timestamps[0]).toBeGreaterThanOrEqual(45);
    expect(timestamps[2] - timestamps[1]).toBeGreaterThanOrEqual(45);
    expect(limiter.getStats().totalThrottledRequests).toBeGreaterThanOrEqual(2);
  });

  it("enforces inbound sliding window rate limit", () => {
    const limiter = new SlidingWindowLimiter(2, 10_000);
    expect(limiter.consume("client-a").allowed).toBe(true);
    expect(limiter.consume("client-a").allowed).toBe(true);
    const third = limiter.consume("client-a");
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});
