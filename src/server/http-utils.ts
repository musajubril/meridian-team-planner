import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { inboundApiLimiter } from "@/server/resilience/rate-limiter";
import { CircuitOpenError } from "@/server/resilience/circuit-breaker";
import {
  UpstreamHttpError,
  UpstreamValidationError,
} from "@/server/resilience/http-client";
import { formatZodError } from "@/server/schemas/api";

export function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return req.headers.get("x-real-ip") || "local-client";
}

export function checkInboundRateLimit(req: NextRequest): NextResponse | null {
  const result = inboundApiLimiter.consume(getClientKey(req));
  if (!result.allowed) {
    return NextResponse.json(
      {
        error: "Rate limit exceeded. Please slow down and try again shortly.",
        retryAfterSeconds: result.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(result.retryAfterSeconds),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }
  return null;
}

export function handleRouteError(err: unknown, context: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: formatZodError(err),
      },
      { status: 400 }
    );
  }

  if (err instanceof CircuitOpenError) {
    return NextResponse.json(
      {
        error: `Upstream service (${err.provider}) is temporarily paused after repeated failures.`,
        code: "UPSTREAM_CIRCUIT_OPEN",
        provider: err.provider,
        retryAfterSeconds: Math.ceil(err.retryAfterMs / 1000),
      },
      {
        status: 503,
        headers: {
          "Retry-After": String(Math.ceil(err.retryAfterMs / 1000)),
        },
      }
    );
  }

  if (err instanceof UpstreamValidationError) {
    return NextResponse.json(
      {
        error: `Upstream API (${err.provider}) returned data that failed schema validation.`,
        code: "UPSTREAM_SCHEMA_MISMATCH",
        provider: err.provider,
      },
      { status: 502 }
    );
  }

  if (err instanceof UpstreamHttpError) {
    const status = err.status === 429 ? 503 : err.status >= 500 ? 502 : 502;
    return NextResponse.json(
      {
        error: err.message,
        code: "UPSTREAM_HTTP_ERROR",
        provider: err.provider,
      },
      { status }
    );
  }

  console.error(`[API:${context}]`, err);
  return NextResponse.json(
    {
      error: err instanceof Error ? err.message : "Internal server error",
      code: "INTERNAL_ERROR",
    },
    { status: 500 }
  );
}
