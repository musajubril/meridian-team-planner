import type {
  WeatherCurrent,
  WeatherDailySlot,
  WeatherForecastResult,
  WeatherHourlySlot,
} from "@/lib/types";
import { evaluateWeatherRisk } from "@/lib/weather-codes";
import { CACHE_TTLS_MS, STALE_RETENTION_MS } from "@/server/config";
import { getCacheService } from "@/server/cache/cache-service";
import { getRepository } from "@/server/repositories";
import {
  fetchUpstreamJson,
  UpstreamValidationError,
} from "@/server/resilience/http-client";
import {
  OpenMeteoResponseSchema,
  type OpenMeteoRawResponse,
} from "@/server/schemas/external";

interface CachedWeatherPayload {
  latitude: number;
  longitude: number;
  timezone: string;
  utcOffsetSeconds: number;
  current: WeatherCurrent;
  daily: WeatherDailySlot[];
  hourly: WeatherHourlySlot[];
}

function roundCoordinate(value: number): number {
  // 2 decimal places (~1.1 km grid) allows teammates in the same metro area to share cache entries
  return Math.round(value * 100) / 100;
}

function transformOpenMeteo(raw: OpenMeteoRawResponse): CachedWeatherPayload {
  const currentEval = evaluateWeatherRisk({
    weatherCode: raw.current.weather_code,
    temperatureC: raw.current.temperature_2m,
    windGustsKmh: raw.current.wind_gusts_10m ?? 0,
    precipitationMm: raw.current.precipitation ?? 0,
  });

  const current: WeatherCurrent = {
    time: raw.current.time,
    temperatureC: raw.current.temperature_2m,
    apparentTemperatureC:
      raw.current.apparent_temperature ?? raw.current.temperature_2m,
    weatherCode: raw.current.weather_code,
    windSpeedKmh: raw.current.wind_speed_10m ?? 0,
    windGustsKmh: raw.current.wind_gusts_10m ?? 0,
    precipitationMm: raw.current.precipitation ?? 0,
    severity: currentEval.severity,
    conditionLabel: currentEval.codeInfo.label,
    shortLabel: currentEval.codeInfo.shortLabel,
    iconKey: currentEval.codeInfo.iconKey,
    reasons: currentEval.reasons,
  };

  const daily: WeatherDailySlot[] = raw.daily.time.map((date, idx) => {
    const code = raw.daily.weather_code[idx] ?? 0;
    const tempMax = raw.daily.temperature_2m_max[idx] ?? 20;
    const tempMin = raw.daily.temperature_2m_min[idx] ?? 10;
    const precip = raw.daily.precipitation_sum[idx] ?? 0;
    const precipProb = raw.daily.precipitation_probability_max?.[idx] ?? 0;
    const windMax = raw.daily.wind_speed_10m_max[idx] ?? 0;
    const gustsMax = raw.daily.wind_gusts_10m_max[idx] ?? 0;

    // Evaluate worst temperature extreme for the day (extreme heat OR extreme cold)
    const extremeTemp = Math.abs(tempMax) >= Math.abs(tempMin) ? tempMax : tempMin;
    const evalMax = evaluateWeatherRisk({
      weatherCode: code,
      temperatureC: tempMax,
      windGustsKmh: gustsMax,
      precipitationMm: precip,
    });
    const evalMin = evaluateWeatherRisk({
      weatherCode: code,
      temperatureC: tempMin,
      windGustsKmh: gustsMax,
      precipitationMm: precip,
    });
    const chosen =
      evalMin.reasons.length > evalMax.reasons.length && extremeTemp === tempMin
        ? evalMin
        : evalMax;

    return {
      date,
      weatherCode: code,
      tempMaxC: tempMax,
      tempMinC: tempMin,
      precipitationSumMm: precip,
      precipitationProbMax: precipProb,
      windSpeedMaxKmh: windMax,
      windGustsMaxKmh: gustsMax,
      severity: chosen.severity,
      conditionLabel: chosen.codeInfo.label,
      shortLabel: chosen.codeInfo.shortLabel,
      iconKey: chosen.codeInfo.iconKey,
      reasons: chosen.reasons,
    };
  });

  const hourly: WeatherHourlySlot[] = raw.hourly.time.map((time, idx) => ({
    time,
    temperatureC: raw.hourly.temperature_2m[idx] ?? current.temperatureC,
    weatherCode: raw.hourly.weather_code[idx] ?? current.weatherCode,
    precipitationMm: raw.hourly.precipitation[idx] ?? 0,
    windSpeedKmh: raw.hourly.wind_speed_10m[idx] ?? 0,
    windGustsKmh: raw.hourly.wind_gusts_10m[idx] ?? 0,
  }));

  return {
    latitude: raw.latitude,
    longitude: raw.longitude,
    timezone: raw.timezone,
    utcOffsetSeconds: raw.utc_offset_seconds,
    current,
    daily,
    hourly,
  };
}

/**
 * Fetches 16-day hourly + daily weather forecast AND authoritative IANA timezone
 * from Open-Meteo, proxied strictly through the backend with 30-minute L1+L2 caching.
 */
export async function getWeatherForecast(
  lat: number,
  lon: number
): Promise<WeatherForecastResult> {
  const roundedLat = roundCoordinate(lat);
  const roundedLon = roundCoordinate(lon);
  const cacheKey = `open-meteo:forecast:v1:${roundedLat.toFixed(2)},${roundedLon.toFixed(2)}`;
  const repo = getRepository();
  const cache = getCacheService(repo);

  const resolved = await cache.resolve<CachedWeatherPayload>({
    key: cacheKey,
    provider: "open-meteo",
    ttlMs: CACHE_TTLS_MS.openMeteo,
    staleRetentionMs: STALE_RETENTION_MS.openMeteo,
    validateCached: (raw) => {
      if (
        raw &&
        typeof raw === "object" &&
        "timezone" in raw &&
        "current" in raw &&
        "daily" in raw &&
        "hourly" in raw
      ) {
        return raw as CachedWeatherPayload;
      }
      return null;
    },
    fetcher: async () => {
      const params = new URLSearchParams({
        latitude: String(roundedLat),
        longitude: String(roundedLon),
        current:
          "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,precipitation",
        daily:
          "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max",
        hourly:
          "temperature_2m,weather_code,precipitation,wind_speed_10m,wind_gusts_10m",
        timezone: "auto",
        forecast_days: "16",
      });

      const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
      const { data } = await fetchUpstreamJson({
        provider: "open-meteo",
        url,
        maxRetries: 2,
      });

      const parsed = OpenMeteoResponseSchema.safeParse(data);
      if (!parsed.success) {
        throw new UpstreamValidationError(
          "open-meteo",
          `Open-Meteo response for (${roundedLat}, ${roundedLon}) failed Zod validation`,
          parsed.error.issues
        );
      }

      return transformOpenMeteo(parsed.data);
    },
  });

  return {
    ...resolved.data,
    freshness: resolved.freshness,
    fetchedAt: resolved.fetchedAt,
    ttlRemainingSeconds: resolved.ttlRemainingSeconds,
    note: resolved.staleReason,
  };
}
