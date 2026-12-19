import type { HolidayFeedResult, PublicHoliday } from "@/lib/types";
import { CACHE_TTLS_MS, STALE_RETENTION_MS } from "@/server/config";
import { getCacheService } from "@/server/cache/cache-service";
import { getRepository } from "@/server/repositories";
import {
  fetchUpstreamJson,
  UpstreamValidationError,
} from "@/server/resilience/http-client";
import {
  NagerAvailableCountriesResponseSchema,
  NagerHolidaysResponseSchema,
} from "@/server/schemas/external";

interface CachedHolidayPayload {
  supported: boolean;
  holidays: PublicHoliday[];
  note?: string;
}

/**
 * Fetches & caches the list of ISO country codes supported by Nager.Date.
 */
export async function getSupportedHolidayCountries(): Promise<Set<string>> {
  const repo = getRepository();
  const cache = getCacheService(repo);

  try {
    const resolved = await cache.resolve<string[]>({
      key: "nager-date:available-countries:v1",
      provider: "nager-date",
      ttlMs: CACHE_TTLS_MS.nagerDate,
      staleRetentionMs: STALE_RETENTION_MS.nagerDate,
      validateCached: (raw) => (Array.isArray(raw) ? (raw as string[]) : null),
      fetcher: async () => {
        const { data } = await fetchUpstreamJson({
          provider: "nager-date",
          url: "https://date.nager.at/api/v3/AvailableCountries",
          maxRetries: 2,
        });

        const parsed = NagerAvailableCountriesResponseSchema.safeParse(data);
        if (!parsed.success) {
          throw new UpstreamValidationError(
            "nager-date",
            "Nager.Date AvailableCountries returned invalid schema",
            parsed.error.issues
          );
        }

        return parsed.data.map((c) => c.countryCode.toUpperCase());
      },
    });

    return new Set(resolved.data);
  } catch {
    // If AvailableCountries fails transiently, allow individual country fetches to proceed
    return new Set<string>();
  }
}

/**
 * Fetches public holidays for a given ISO 3166-1 alpha-2 country and year via Nager.Date.
 * Handles unsupported countries gracefully (returning `supported: false` without failing).
 */
export async function getPublicHolidays(
  rawCountryCode: string,
  year: number
): Promise<HolidayFeedResult> {
  const countryCode = rawCountryCode.trim().toUpperCase();
  const cacheKey = `nager-date:holidays:v1:${countryCode}:${year}`;
  const repo = getRepository();
  const cache = getCacheService(repo);

  const resolved = await cache.resolve<CachedHolidayPayload>({
    key: cacheKey,
    provider: "nager-date",
    ttlMs: CACHE_TTLS_MS.nagerDate,
    staleRetentionMs: STALE_RETENTION_MS.nagerDate,
    validateCached: (raw) => {
      if (
        raw &&
        typeof raw === "object" &&
        "supported" in raw &&
        "holidays" in raw &&
        Array.isArray((raw as CachedHolidayPayload).holidays)
      ) {
        return raw as CachedHolidayPayload;
      }
      return null;
    },
    fetcher: async () => {
      const supportedSet = await getSupportedHolidayCountries();
      if (supportedSet.size > 0 && !supportedSet.has(countryCode)) {
        return {
          supported: false,
          holidays: [],
          note: `Nager.Date does not publish a holiday calendar for country code ${countryCode}.`,
        };
      }

      const url = `https://date.nager.at/api/v3/PublicHolidays/${year}/${encodeURIComponent(
        countryCode
      )}`;

      const { status, data } = await fetchUpstreamJson({
        provider: "nager-date",
        url,
        allowedErrorStatuses: [204, 404],
        maxRetries: 2,
      });

      if (status === 404 || status === 204 || data === null) {
        return {
          supported: false,
          holidays: [],
          note: `No public holiday dataset available from Nager.Date for ${countryCode} (${year}).`,
        };
      }

      const parsed = NagerHolidaysResponseSchema.safeParse(data);
      if (!parsed.success) {
        throw new UpstreamValidationError(
          "nager-date",
          `Nager.Date holiday payload for ${countryCode}/${year} failed schema validation`,
          parsed.error.issues
        );
      }

      const holidays: PublicHoliday[] = parsed.data.map((item) => ({
        date: item.date,
        localName: item.localName,
        name: item.name,
        countryCode: item.countryCode.toUpperCase(),
        fixed: item.fixed,
        global: item.global,
        counties: item.counties,
        types: item.types ?? ["Public"],
      }));

      return {
        supported: true,
        holidays,
      };
    },
  });

  return {
    countryCode,
    year,
    supported: resolved.data.supported,
    holidays: resolved.data.holidays,
    freshness: resolved.freshness,
    fetchedAt: resolved.fetchedAt,
    ttlRemainingSeconds: resolved.ttlRemainingSeconds,
    note: resolved.staleReason ?? resolved.data.note,
  };
}

/**
 * Checks whether a Nager.Date holiday applies to a specific team member's location.
 * National/global holidays apply to everyone in the country; regional holidays (`counties`)
 * apply only when matching the member's ISO 3166-2 `regionCode` (or when regionCode is unknown
 * and the holiday covers all constituent subdivisions, e.g. GB-ENG/SCT/WLS/NIR).
 */
export function holidayAppliesToMember(
  holiday: PublicHoliday,
  regionCode: string | null
): boolean {
  if (holiday.global || !holiday.counties || holiday.counties.length === 0) {
    return true;
  }
  if (!regionCode) {
    // If we have no regional subdivision on file, only flag holidays that are explicitly global
    return false;
  }
  const normalizedRegion = regionCode.toUpperCase();
  return holiday.counties.some((county) => county.toUpperCase() === normalizedRegion);
}

export function findHolidayOnDate(
  holidays: PublicHoliday[],
  localDate: string,
  regionCode: string | null
): PublicHoliday | null {
  const matches = holidays.filter(
    (h) => h.date === localDate && holidayAppliesToMember(h, regionCode)
  );
  if (matches.length === 0) return null;
  // Prefer national/global holidays if multiple entries exist on the same date
  return matches.find((h) => h.global) ?? matches[0];
}
