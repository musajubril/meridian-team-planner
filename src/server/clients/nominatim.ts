import type { DataFreshness, GeocodedCity } from "@/lib/types";
import { CACHE_TTLS_MS, getServerConfig, STALE_RETENTION_MS } from "@/server/config";
import { getCacheService } from "@/server/cache/cache-service";
import { getRepository } from "@/server/repositories";
import {
  fetchUpstreamJson,
  UpstreamValidationError,
} from "@/server/resilience/http-client";
import { nominatimRateLimiter } from "@/server/resilience/rate-limiter";
import {
  NominatimResponseSchema,
  type NominatimPlace,
} from "@/server/schemas/external";

export interface GeocodeSearchResponse {
  query: string;
  results: GeocodedCity[];
  freshness: DataFreshness;
  fetchedAt: string;
  ttlRemainingSeconds: number;
  note?: string;
}

function normalizePlace(place: NominatimPlace): GeocodedCity | null {
  const addr = place.address;
  const countryCode = addr?.country_code?.trim().toUpperCase();
  if (!countryCode || countryCode.length !== 2) {
    return null;
  }

  const city =
    addr?.city ||
    addr?.town ||
    addr?.municipality ||
    addr?.village ||
    place.name ||
    place.display_name.split(",")[0]?.trim();

  if (!city) return null;

  const country = addr?.country || countryCode;
  const regionLabel = addr?.state || addr?.region || addr?.county;
  const displayLocation =
    regionLabel && regionLabel.toLowerCase() !== city.toLowerCase()
      ? `${city}, ${regionLabel}, ${country}`
      : `${city}, ${country}`;

  const regionCode =
    addr?.["ISO3166-2-lvl4"] || addr?.["ISO3166-2-lvl6"] || null;

  return {
    placeId: place.place_id,
    city,
    displayLocation,
    country,
    countryCode,
    regionCode,
    latitude: Number(place.lat.toFixed(4)),
    longitude: Number(place.lon.toFixed(4)),
    importance: place.importance ?? 0,
  };
}

function dedupeCities(cities: GeocodedCity[], limit: number): GeocodedCity[] {
  const seen = new Set<string>();
  const deduped: GeocodedCity[] = [];

  for (const c of cities.sort((a, b) => b.importance - a.importance)) {
    const dedupeKey = `${c.city.toLowerCase()}|${c.countryCode}|${c.regionCode ?? ""}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    deduped.push(c);
    if (deduped.length >= limit) break;
  }

  return deduped;
}

/**
 * Proxies OpenStreetMap Nominatim search strictly server-side with:
 * - Custom User-Agent per OSM Usage Policy
 * - Serialized 1 req/sec outbound rate limiter (only consumed on cache misses)
 * - 30-day L1+L2 TTL caching with stale-on-error fallback
 * - Zod validation of upstream JSON before returning to callers
 */
export async function searchCities(
  rawQuery: string,
  limit = 5
): Promise<GeocodeSearchResponse> {
  const normalizedQuery = rawQuery.trim().replace(/\s+/g, " ");
  const cacheKey = `nominatim:search:v1:${normalizedQuery.toLowerCase()}:${limit}`;
  const repo = getRepository();
  const cache = getCacheService(repo);
  const config = getServerConfig();

  const resolved = await cache.resolve<GeocodedCity[]>({
    key: cacheKey,
    provider: "nominatim",
    ttlMs: CACHE_TTLS_MS.nominatim,
    staleRetentionMs: STALE_RETENTION_MS.nominatim,
    validateCached: (raw) => (Array.isArray(raw) ? (raw as GeocodedCity[]) : null),
    fetcher: async () => {
      const executeSearch = (featureType?: string) =>
        nominatimRateLimiter.schedule(async () => {
          const params = new URLSearchParams({
            q: normalizedQuery,
            format: "jsonv2",
            addressdetails: "1",
            limit: String(Math.min(10, limit * 2)),
          });
          if (featureType) {
            params.set("featuretype", featureType);
          }

          const url = `https://nominatim.openstreetmap.org/search?${params.toString()}`;
          const { data } = await fetchUpstreamJson({
            provider: "nominatim",
            url,
            headers: {
              "User-Agent": config.nominatimUserAgent,
              "Accept-Language": "en",
            },
            maxRetries: 2,
            baseDelayMs: 1100,
          });

          const parsed = NominatimResponseSchema.safeParse(data);
          if (!parsed.success) {
            throw new UpstreamValidationError(
              "nominatim",
              "Nominatim returned an unexpected response schema",
              parsed.error.issues
            );
          }

          return parsed.data
            .map(normalizePlace)
            .filter((c): c is GeocodedCity => c !== null);
        });

      const primaryCities = await executeSearch("city");
      if (primaryCities.length > 0) {
        return dedupeCities(primaryCities, limit);
      }

      // If strict featuretype=city returned 0 results (e.g. town/district/island),
      // run a broadened query as a separate rate-limited slot (never nested!).
      const broadenedCities = await executeSearch();
      return dedupeCities(broadenedCities, limit);
    },
  });

  return {
    query: normalizedQuery,
    results: resolved.data,
    freshness: resolved.freshness,
    fetchedAt: resolved.fetchedAt,
    ttlRemainingSeconds: resolved.ttlRemainingSeconds,
    note: resolved.staleReason,
  };
}
