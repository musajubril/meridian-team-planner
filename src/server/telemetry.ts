import type { ApiProviderName, ProviderTelemetrySnapshot } from "@/lib/types";

interface ProviderCounters {
  totalRequests: number;
  cacheHits: number;
  cacheMisses: number;
  staleFallbacks: number;
  upstreamCalls: number;
  retries: number;
  failures: number;
  totalLatencyMs: number;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  circuitState: "CLOSED" | "OPEN" | "HALF_OPEN";
  consecutiveFailures: number;
}

const PROVIDERS: ApiProviderName[] = ["nominatim", "nager-date", "open-meteo"];

function createInitialCounters(): ProviderCounters {
  return {
    totalRequests: 0,
    cacheHits: 0,
    cacheMisses: 0,
    staleFallbacks: 0,
    upstreamCalls: 0,
    retries: 0,
    failures: 0,
    totalLatencyMs: 0,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastErrorMessage: null,
    circuitState: "CLOSED",
    consecutiveFailures: 0,
  };
}

class TelemetryStore {
  private readonly startedAt = Date.now();
  private readonly counters = new Map<ApiProviderName, ProviderCounters>(
    PROVIDERS.map((p) => [p, createInitialCounters()])
  );

  private get(provider: ApiProviderName): ProviderCounters {
    let entry = this.counters.get(provider);
    if (!entry) {
      entry = createInitialCounters();
      this.counters.set(provider, entry);
    }
    return entry;
  }

  recordCacheHit(provider: ApiProviderName) {
    const c = this.get(provider);
    c.totalRequests += 1;
    c.cacheHits += 1;
  }

  recordCacheMiss(provider: ApiProviderName) {
    const c = this.get(provider);
    c.totalRequests += 1;
    c.cacheMisses += 1;
  }

  recordStaleFallback(provider: ApiProviderName, reason: string) {
    const c = this.get(provider);
    c.staleFallbacks += 1;
    c.lastErrorAt = new Date().toISOString();
    c.lastErrorMessage = reason;
  }

  recordUpstreamSuccess(provider: ApiProviderName, latencyMs: number) {
    const c = this.get(provider);
    c.upstreamCalls += 1;
    c.totalLatencyMs += latencyMs;
    c.lastSuccessAt = new Date().toISOString();
    c.consecutiveFailures = 0;
  }

  recordRetry(provider: ApiProviderName) {
    const c = this.get(provider);
    c.retries += 1;
  }

  recordUpstreamFailure(provider: ApiProviderName, message: string, latencyMs = 0) {
    const c = this.get(provider);
    c.upstreamCalls += 1;
    c.failures += 1;
    c.totalLatencyMs += latencyMs;
    c.consecutiveFailures += 1;
    c.lastErrorAt = new Date().toISOString();
    c.lastErrorMessage = message;
  }

  setCircuitState(
    provider: ApiProviderName,
    state: "CLOSED" | "OPEN" | "HALF_OPEN",
    consecutiveFailures: number
  ) {
    const c = this.get(provider);
    c.circuitState = state;
    c.consecutiveFailures = consecutiveFailures;
  }

  getUptimeSeconds(): number {
    return Math.max(1, Math.floor((Date.now() - this.startedAt) / 1000));
  }

  getSnapshots(): ProviderTelemetrySnapshot[] {
    return PROVIDERS.map((provider) => {
      const c = this.get(provider);
      const hitRatePercent =
        c.totalRequests > 0
          ? Math.round((c.cacheHits / c.totalRequests) * 100)
          : 0;
      const avgLatencyMs =
        c.upstreamCalls > 0 ? Math.round(c.totalLatencyMs / c.upstreamCalls) : 0;

      return {
        provider,
        circuitState: c.circuitState,
        consecutiveFailures: c.consecutiveFailures,
        totalRequests: c.totalRequests,
        cacheHits: c.cacheHits,
        cacheMisses: c.cacheMisses,
        staleFallbacks: c.staleFallbacks,
        upstreamCalls: c.upstreamCalls,
        retries: c.retries,
        failures: c.failures,
        avgLatencyMs,
        lastSuccessAt: c.lastSuccessAt,
        lastErrorAt: c.lastErrorAt,
        lastErrorMessage: c.lastErrorMessage,
        hitRatePercent,
      };
    });
  }

  reset() {
    for (const p of PROVIDERS) {
      this.counters.set(p, createInitialCounters());
    }
  }
}

// Persist singleton across Next.js hot reloads in development
const globalForTelemetry = globalThis as unknown as {
  __meridianTelemetry?: TelemetryStore;
};

export const telemetry =
  globalForTelemetry.__meridianTelemetry ?? new TelemetryStore();

if (process.env.NODE_ENV !== "production") {
  globalForTelemetry.__meridianTelemetry = telemetry;
}
