import { describe, expect, it, vi } from "vitest";
import type { CacheEntrySummary } from "@/lib/types";
import { MultiTierCacheService } from "@/server/cache/cache-service";
import type { CachePersistence, StoredCacheRecord } from "@/server/repositories/types";

class InMemoryPersistence implements CachePersistence {
  store = new Map<string, StoredCacheRecord>();

  async getCache(cacheKey: string): Promise<StoredCacheRecord | null> {
    return this.store.get(cacheKey) ?? null;
  }

  async setCache(record: StoredCacheRecord): Promise<void> {
    this.store.set(record.cacheKey, record);
  }

  async incrementCacheHit(cacheKey: string): Promise<void> {
    const rec = this.store.get(cacheKey);
    if (rec) rec.hitCount += 1;
  }

  async listCacheSummaries(): Promise<CacheEntrySummary[]> {
    return [];
  }

  async purgeExpiredCache(): Promise<number> {
    return 0;
  }
}

describe("MultiTierCacheService", () => {
  it("returns live on miss and serves cached value on subsequent hits within TTL", async () => {
    const persistence = new InMemoryPersistence();
    const cache = new MultiTierCacheService(persistence);
    const fetcher = vi.fn(async () => ({ city: "Lagos" }));

    const first = await cache.resolve({
      key: "nominatim:lagos",
      provider: "nominatim",
      ttlMs: 60_000,
      staleRetentionMs: 120_000,
      fetcher,
    });

    const second = await cache.resolve({
      key: "nominatim:lagos",
      provider: "nominatim",
      ttlMs: 60_000,
      staleRetentionMs: 120_000,
      fetcher,
    });

    expect(first.freshness).toBe("live");
    expect(second.freshness).toBe("cache");
    expect(second.data).toEqual({ city: "Lagos" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("coalesces concurrent cache misses (singleflight) into a single upstream fetch", async () => {
    const persistence = new InMemoryPersistence();
    const cache = new MultiTierCacheService(persistence);
    let calls = 0;

    const fetcher = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 30));
      return { temp: 18 };
    };

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        cache.resolve({
          key: "open-meteo:tokyo",
          provider: "open-meteo",
          ttlMs: 60_000,
          staleRetentionMs: 120_000,
          fetcher,
        })
      )
    );

    expect(calls).toBe(1);
    for (const r of results) {
      expect(r.data).toEqual({ temp: 18 });
    }
  });

  it("gracefully serves stale cached data when TTL expires and upstream fails", async () => {
    const persistence = new InMemoryPersistence();
    const cache = new MultiTierCacheService(persistence);

    // Seed an already-expired fresh TTL entry that is still within staleRetention window
    const now = Date.now();
    await persistence.setCache({
      cacheKey: "open-meteo:london",
      provider: "open-meteo",
      payload: { temp: 9, note: "previous-good" },
      fetchedAt: new Date(now - 120_000).toISOString(),
      expiresAt: new Date(now - 10_000).toISOString(), // expired
      staleUntil: new Date(now + 300_000).toISOString(), // still retained for fallback
      hitCount: 3,
    });

    const failingFetcher = vi.fn(async () => {
      throw new Error("Open-Meteo HTTP 503");
    });

    const fallback = await cache.resolve<{ temp: number; note: string }>({
      key: "open-meteo:london",
      provider: "open-meteo",
      ttlMs: 60_000,
      staleRetentionMs: 300_000,
      fetcher: failingFetcher,
    });

    expect(failingFetcher).toHaveBeenCalledTimes(1);
    expect(fallback.freshness).toBe("stale");
    expect(fallback.data).toEqual({ temp: 9, note: "previous-good" });
    expect(fallback.staleReason).toContain("Open-Meteo HTTP 503");
  });
});
