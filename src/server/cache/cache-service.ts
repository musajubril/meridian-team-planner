import type { ApiProviderName, DataFreshness } from "@/lib/types";
import type { CachePersistence, StoredCacheRecord } from "@/server/repositories/types";
import { telemetry } from "@/server/telemetry";

interface MemoryEntry {
  record: StoredCacheRecord;
  lastAccessedAt: number;
}

export interface CacheResolveOptions<T> {
  key: string;
  provider: ApiProviderName;
  ttlMs: number;
  staleRetentionMs: number;
  fetcher: () => Promise<T>;
  /** Optional runtime validator for rehydrated L2 cache records */
  validateCached?: (raw: unknown) => T | null;
}

export interface CacheResolveResult<T> {
  data: T;
  freshness: DataFreshness;
  fetchedAt: string;
  ttlRemainingSeconds: number;
  staleReason?: string;
}

/**
 * Two-tier TTL Cache Service:
 * - L1: Bounded in-memory LRU cache for sub-millisecond hot reads
 * - L2: Persistent store (Supabase `api_cache` table or local JSON store)
 * - Request coalescing (singleflight): concurrent cache misses share one upstream HTTP call
 * - Stale-on-error fallback: serves expired-but-retained cached data when upstream fails
 */
export class MultiTierCacheService {
  private readonly l1 = new Map<string, MemoryEntry>();
  private readonly inflight = new Map<string, Promise<CacheResolveResult<unknown>>>();

  constructor(
    private readonly persistence: CachePersistence,
    private readonly maxL1Entries = 400
  ) {}

  private touchL1(record: StoredCacheRecord) {
    if (this.l1.has(record.cacheKey)) {
      this.l1.delete(record.cacheKey);
    }
    this.l1.set(record.cacheKey, {
      record,
      lastAccessedAt: Date.now(),
    });

    if (this.l1.size > this.maxL1Entries) {
      const oldestKey = this.l1.keys().next().value;
      if (oldestKey) {
        this.l1.delete(oldestKey);
      }
    }
  }

  private async readCandidate(key: string): Promise<StoredCacheRecord | null> {
    const l1Entry = this.l1.get(key);
    if (l1Entry) {
      if (Date.parse(l1Entry.record.staleUntil) < Date.now()) {
        this.l1.delete(key);
      } else {
        // Refresh LRU order
        this.touchL1(l1Entry.record);
        return l1Entry.record;
      }
    }

    const l2Record = await this.persistence.getCache(key).catch(() => null);
    if (l2Record) {
      this.touchL1(l2Record);
      return l2Record;
    }

    return null;
  }

  async resolve<T>(options: CacheResolveOptions<T>): Promise<CacheResolveResult<T>> {
    const { key, provider, ttlMs, staleRetentionMs, fetcher, validateCached } = options;
    const now = Date.now();

    const candidate = await this.readCandidate(key);
    let validStalePayload: { data: T; record: StoredCacheRecord } | null = null;

    if (candidate) {
      const validated = validateCached
        ? validateCached(candidate.payload)
        : (candidate.payload as T);

      if (validated !== null) {
        const expiresMs = Date.parse(candidate.expiresAt);
        if (expiresMs > now) {
          candidate.hitCount += 1;
          telemetry.recordCacheHit(provider);
          void this.persistence.incrementCacheHit(key).catch(() => {});
          return {
            data: validated,
            freshness: "cache",
            fetchedAt: candidate.fetchedAt,
            ttlRemainingSeconds: Math.max(1, Math.floor((expiresMs - now) / 1000)),
          };
        }

        // Expired past fresh TTL, keep as stale fallback candidate if upstream fails
        if (Date.parse(candidate.staleUntil) >= now) {
          validStalePayload = { data: validated, record: candidate };
        }
      }
    }

    // Coalesce concurrent cache misses for the same key into a single upstream request
    const existingInflight = this.inflight.get(key);
    if (existingInflight) {
      return existingInflight as Promise<CacheResolveResult<T>>;
    }

    telemetry.recordCacheMiss(provider);

    const pending = (async (): Promise<CacheResolveResult<T>> => {
      try {
        const freshData = await fetcher();
        const fetchedAtMs = Date.now();
        const record: StoredCacheRecord = {
          cacheKey: key,
          provider,
          payload: freshData,
          fetchedAt: new Date(fetchedAtMs).toISOString(),
          expiresAt: new Date(fetchedAtMs + ttlMs).toISOString(),
          staleUntil: new Date(fetchedAtMs + ttlMs + staleRetentionMs).toISOString(),
          hitCount: 0,
        };

        this.touchL1(record);
        await this.persistence.setCache(record).catch(() => {});

        return {
          data: freshData,
          freshness: "live",
          fetchedAt: record.fetchedAt,
          ttlRemainingSeconds: Math.floor(ttlMs / 1000),
        };
      } catch (err) {
        const reason =
          err instanceof Error ? err.message : `Upstream ${provider} failed`;

        if (validStalePayload) {
          telemetry.recordStaleFallback(provider, reason);
          return {
            data: validStalePayload.data,
            freshness: "stale",
            fetchedAt: validStalePayload.record.fetchedAt,
            ttlRemainingSeconds: 0,
            staleReason: `Serving cached ${provider} snapshot (${reason})`,
          };
        }

        throw err;
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, pending as Promise<CacheResolveResult<unknown>>);
    return pending;
  }

  getL1Count(): number {
    return this.l1.size;
  }

  clearL1() {
    this.l1.clear();
  }
}

const globalForCache = globalThis as unknown as {
  __meridianCache?: MultiTierCacheService;
};

export function getCacheService(persistence: CachePersistence): MultiTierCacheService {
  if (!globalForCache.__meridianCache) {
    globalForCache.__meridianCache = new MultiTierCacheService(persistence);
  }
  return globalForCache.__meridianCache;
}
