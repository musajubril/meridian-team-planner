import { z } from "zod";

const ServerEnvSchema = z.object({
  SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(10).optional().or(z.literal("")),
  NOMINATIM_USER_AGENT: z
    .string()
    .min(5)
    .default("MeridianRemotePlanner/1.0 (https://github.com/meridian-team-planner)"),
  UPSTREAM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export interface ServerConfig {
  supabaseUrl: string | null;
  supabaseServiceRoleKey: string | null;
  storageMode: "supabase" | "local";
  nominatimUserAgent: string;
  upstreamTimeoutMs: number;
  nodeEnv: "development" | "test" | "production";
}

let cachedConfig: ServerConfig | null = null;

export function getServerConfig(): ServerConfig {
  if (cachedConfig) return cachedConfig;

  const parsed = ServerEnvSchema.safeParse({
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY:
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY,
    NOMINATIM_USER_AGENT: process.env.NOMINATIM_USER_AGENT || undefined,
    UPSTREAM_TIMEOUT_MS: process.env.UPSTREAM_TIMEOUT_MS || undefined,
    NODE_ENV: process.env.NODE_ENV || "development",
  });

  const env = parsed.success
    ? parsed.data
    : {
        SUPABASE_URL: "",
        SUPABASE_SERVICE_ROLE_KEY: "",
        NOMINATIM_USER_AGENT:
          "MeridianRemotePlanner/1.0 (https://github.com/meridian-team-planner)",
        UPSTREAM_TIMEOUT_MS: 8000,
        NODE_ENV: "development" as const,
      };

  const supabaseUrl = env.SUPABASE_URL?.trim() || null;
  const supabaseServiceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
  const storageMode =
    supabaseUrl && supabaseServiceRoleKey ? "supabase" : "local";

  // Guard against Nominatim blocking User-Agents containing example.com
  const safeUa = env.NOMINATIM_USER_AGENT.includes("example.com")
    ? "MeridianRemotePlanner/1.0 (https://github.com/meridian-team-planner)"
    : env.NOMINATIM_USER_AGENT;

  cachedConfig = {
    supabaseUrl,
    supabaseServiceRoleKey,
    storageMode,
    nominatimUserAgent: safeUa,
    upstreamTimeoutMs: env.UPSTREAM_TIMEOUT_MS,
    nodeEnv: env.NODE_ENV,
  };

  return cachedConfig;
}

export const CACHE_TTLS_MS = {
  nominatim: 30 * 24 * 60 * 60 * 1000, // 30 days (geocoded city coords rarely change)
  nagerDate: 7 * 24 * 60 * 60 * 1000, // 7 days (public holidays are stable year-round)
  openMeteo: 30 * 60 * 1000, // 30 minutes (live weather + forecast freshness)
} as const;

export const STALE_RETENTION_MS = {
  nominatim: 90 * 24 * 60 * 60 * 1000,
  nagerDate: 30 * 24 * 60 * 60 * 1000,
  openMeteo: 24 * 60 * 60 * 1000, // serve up to 24h stale weather during an outage
} as const;
