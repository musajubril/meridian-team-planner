"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Database, Gauge, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import type { SystemHealthSnapshot } from "@/lib/types";
import { AccessibleDialog } from "./AccessibleDialog";

interface SystemHealthDrawerProps {
  open: boolean;
  onClose: () => void;
}

function formatTtl(seconds: number): string {
  if (seconds <= 0) return "Stale";
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)}d ${Math.floor((seconds % 86400) / 3600)}h`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${seconds}s`;
}

export function SystemHealthDrawer({ open, onClose }: SystemHealthDrawerProps) {
  const [health, setHealth] = useState<SystemHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as SystemHealthSnapshot;
        setHealth(data);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch("/api/health", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as SystemHealthSnapshot;
          setHealth(data);
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    })();

    return () => controller.abort();
  }, [open]);

  return (
    <AccessibleDialog
      open={open}
      onClose={onClose}
      title="Backend Resilience & Cache Telemetry"
      subtitle="Live observability for Next.js API Route proxies, Zod contract checks, circuit breakers, Nominatim rate limiter, and multi-tier TTL cache."
      wide
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {health ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`rounded-full px-2.5 py-1 font-semibold inline-flex items-center gap-1.5 ${
                  health.status === "healthy" ? "badge-clear" : "badge-warning"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Status: {health.status.toUpperCase()}
              </span>
              <span className="surface-subtle rounded-full px-2.5 py-1 font-mono-tabular inline-flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                {health.storageMode === "supabase"
                  ? "Supabase PostgreSQL"
                  : "Local Dev Store (Zero-Config)"}
              </span>
              <span className="surface-subtle rounded-full px-2.5 py-1 font-mono-tabular">
                Uptime: {health.uptimeSeconds}s
              </span>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={loading}
            className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Refresh</span>
          </button>
        </div>

        {health ? (
          <>
            {/* Nominatim Outbound Rate Limiter Stats */}
            <div className="surface-subtle rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Gauge className="w-4 h-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
                <span>Nominatim Outbound Rate Limiter (1 req/sec OSM Fair-Use Policy)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono-tabular">
                <div>
                  <span className="block text-[11px] font-sans" style={{ color: "var(--text-muted)" }}>
                    Min Spacing
                  </span>
                  <strong>{health.nominatimRateLimit.minIntervalMs} ms</strong>
                </div>
                <div>
                  <span className="block text-[11px] font-sans" style={{ color: "var(--text-muted)" }}>
                    Active Queue
                  </span>
                  <strong>{health.nominatimRateLimit.queuedRequests}</strong>
                </div>
                <div>
                  <span className="block text-[11px] font-sans" style={{ color: "var(--text-muted)" }}>
                    Throttled Calls
                  </span>
                  <strong>{health.nominatimRateLimit.totalThrottledRequests}</strong>
                </div>
                <div>
                  <span className="block text-[11px] font-sans" style={{ color: "var(--text-muted)" }}>
                    Total Queue Wait
                  </span>
                  <strong>{health.nominatimRateLimit.totalWaitMs} ms</strong>
                </div>
              </div>
            </div>

            {/* Per-Provider Circuit Breaker & Cache Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {health.providers.map((p) => (
                <div key={p.provider} className="surface-subtle rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold font-mono-tabular uppercase">
                      {p.provider}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-mono-tabular font-semibold ${
                        p.circuitState === "CLOSED"
                          ? "badge-clear"
                          : p.circuitState === "HALF_OPEN"
                            ? "badge-warning"
                            : "badge-critical"
                      }`}
                    >
                      {p.circuitState}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-y-1.5 text-xs font-mono-tabular">
                    <dt className="font-sans" style={{ color: "var(--text-muted)" }}>
                      Cache Hit Rate
                    </dt>
                    <dd className="text-right font-semibold">{p.hitRatePercent}%</dd>
                    <dt className="font-sans" style={{ color: "var(--text-muted)" }}>
                      Hits / Misses
                    </dt>
                    <dd className="text-right">
                      {p.cacheHits} / {p.cacheMisses}
                    </dd>
                    <dt className="font-sans" style={{ color: "var(--text-muted)" }}>
                      Avg Latency
                    </dt>
                    <dd className="text-right">{p.avgLatencyMs} ms</dd>
                    <dt className="font-sans" style={{ color: "var(--text-muted)" }}>
                      Retries / Stale
                    </dt>
                    <dd className="text-right">
                      {p.retries} / {p.staleFallbacks}
                    </dd>
                  </dl>
                  {p.lastErrorMessage ? (
                    <p
                      className="text-[11px] truncate pt-1 border-t"
                      style={{
                        color: "var(--critical-text)",
                        borderColor: "var(--border-subtle)",
                      }}
                      title={p.lastErrorMessage}
                    >
                      Last err: {p.lastErrorMessage}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>

            {/* L1 + L2 Active Cache Entries */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold inline-flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                  Active Cached Keys (L1: {health.cacheSummary.l1Entries} · L2:{" "}
                  {health.cacheSummary.l2Entries})
                </span>
              </div>

              {health.cacheSummary.entries.length === 0 ? (
                <p className="text-xs surface-subtle rounded-xl p-3" style={{ color: "var(--text-secondary)" }}>
                  No cached entries recorded yet.
                </p>
              ) : (
                <div
                  className="meridian-scroller max-h-56 overflow-y-auto rounded-xl"
                  style={{ border: "1px solid var(--border-subtle)" }}
                >
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          color: "var(--text-secondary)",
                        }}
                      >
                        <th className="px-3 py-2 font-semibold">Cache Key</th>
                        <th className="px-3 py-2 font-semibold">Provider</th>
                        <th className="px-3 py-2 font-semibold text-right">Hits</th>
                        <th className="px-3 py-2 font-semibold text-right">TTL Left</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                      {health.cacheSummary.entries.map((entry) => (
                        <tr key={entry.key}>
                          <td className="px-3 py-2 font-mono-tabular text-[11px] max-w-[260px] truncate" title={entry.key}>
                            {entry.key}
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-[11px]">
                            {entry.provider}
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-[11px] text-right">
                            {entry.hitCount}
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-[11px] text-right">
                            <span
                              className={
                                entry.isExpired ? "badge-warning rounded px-1.5 py-0.5" : ""
                              }
                            >
                              {formatTtl(entry.ttlRemainingSeconds)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin" style={{ color: "var(--accent)" }} />
          </div>
        )}
      </div>
    </AccessibleDialog>
  );
}
