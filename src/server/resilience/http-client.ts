import type { ApiProviderName } from "@/lib/types";
import { getServerConfig } from "@/server/config";
import { telemetry } from "@/server/telemetry";
import { getCircuitBreaker, type CircuitBreaker } from "./circuit-breaker";

export class UpstreamHttpError extends Error {
  constructor(
    public readonly provider: ApiProviderName,
    public readonly status: number,
    message: string,
    public readonly retryable: boolean
  ) {
    super(message);
    this.name = "UpstreamHttpError";
  }
}

export class UpstreamValidationError extends Error {
  constructor(
    public readonly provider: ApiProviderName,
    message: string,
    public readonly issues: unknown
  ) {
    super(message);
    this.name = "UpstreamValidationError";
  }
}

export interface ResilientFetchOptions {
  provider: ApiProviderName;
  url: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  /** HTTP status codes treated as intentional non-error responses (e.g. 404 on Nager.Date unsupported countries) */
  allowedErrorStatuses?: number[];
  circuitBreaker?: CircuitBreaker;
  fetchImpl?: typeof fetch;
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 10_000);
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, Math.min(dateMs - Date.now(), 10_000));
  }
  return null;
}

function computeBackoffDelay(attempt: number, baseDelayMs: number): number {
  const exponential = baseDelayMs * 2 ** attempt;
  // Full jitter prevents thundering-herd retry storms against rate-limited upstream APIs
  const jitter = Math.floor(Math.random() * Math.max(50, exponential * 0.4));
  return Math.min(exponential + jitter, 5_000);
}

export interface ResilientJsonResponse {
  status: number;
  data: unknown;
  latencyMs: number;
}

/**
 * Fetches JSON from an upstream API with:
 * - Circuit breaker protection
 * - Per-attempt AbortController timeout
 * - Exponential backoff + jitter for transient failures (429, 5xx, network/timeout)
 * - Retry-After header compliance
 * - Telemetry instrumentation
 */
export async function fetchUpstreamJson(
  options: ResilientFetchOptions
): Promise<ResilientJsonResponse> {
  const {
    provider,
    url,
    headers = {},
    timeoutMs = getServerConfig().upstreamTimeoutMs,
    maxRetries = 2,
    baseDelayMs = 350,
    allowedErrorStatuses = [],
    circuitBreaker = getCircuitBreaker(provider),
    fetchImpl = fetch,
  } = options;

  const startedAt = Date.now();

  return circuitBreaker.execute(async () => {
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetchImpl(url, {
          method: "GET",
          headers: {
            Accept: "application/json",
            ...headers,
          },
          signal: controller.signal,
          cache: "no-store",
        });

        clearTimeout(timer);

        if (allowedErrorStatuses.includes(res.status)) {
          const latencyMs = Date.now() - startedAt;
          telemetry.recordUpstreamSuccess(provider, latencyMs);
          return { status: res.status, data: null, latencyMs };
        }

        if (!res.ok) {
          const retryable = isRetryableStatus(res.status);
          const bodyPreview = (await res.text().catch(() => "")).slice(0, 180);
          const err = new UpstreamHttpError(
            provider,
            res.status,
            `${provider} returned HTTP ${res.status}${bodyPreview ? `: ${bodyPreview}` : ""}`,
            retryable
          );

          if (retryable && attempt < maxRetries) {
            telemetry.recordRetry(provider);
            const retryAfter = parseRetryAfterMs(res.headers.get("retry-after"));
            const delay = retryAfter ?? computeBackoffDelay(attempt, baseDelayMs);
            await new Promise((r) => setTimeout(r, delay));
            continue;
          }

          telemetry.recordUpstreamFailure(provider, err.message, Date.now() - startedAt);
          throw err;
        }

        const text = await res.text();
        if (!text.trim()) {
          const latencyMs = Date.now() - startedAt;
          telemetry.recordUpstreamSuccess(provider, latencyMs);
          return { status: res.status, data: null, latencyMs };
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          const err = new UpstreamHttpError(
            provider,
            502,
            `${provider} returned invalid JSON payload`,
            true
          );
          if (attempt < maxRetries) {
            telemetry.recordRetry(provider);
            await new Promise((r) => setTimeout(r, computeBackoffDelay(attempt, baseDelayMs)));
            continue;
          }
          telemetry.recordUpstreamFailure(provider, err.message, Date.now() - startedAt);
          throw err;
        }

        const latencyMs = Date.now() - startedAt;
        telemetry.recordUpstreamSuccess(provider, latencyMs);
        return { status: res.status, data: parsed, latencyMs };
      } catch (err) {
        clearTimeout(timer);
        lastError = err;

        if (err instanceof UpstreamHttpError && !err.retryable) {
          throw err;
        }

        const isAbort =
          err instanceof Error &&
          (err.name === "AbortError" || err.message.toLowerCase().includes("abort"));
        const message = isAbort
          ? `${provider} request timed out after ${timeoutMs}ms`
          : err instanceof Error
            ? err.message
            : `Unknown network error calling ${provider}`;

        if (attempt < maxRetries) {
          telemetry.recordRetry(provider);
          await new Promise((r) => setTimeout(r, computeBackoffDelay(attempt, baseDelayMs)));
          continue;
        }

        telemetry.recordUpstreamFailure(provider, message, Date.now() - startedAt);
        if (err instanceof UpstreamHttpError) {
          throw err;
        }
        throw new UpstreamHttpError(provider, isAbort ? 504 : 502, message, true);
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new UpstreamHttpError(provider, 502, `Failed calling ${provider}`, true);
  });
}
