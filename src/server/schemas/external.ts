import { z } from "zod";

// =============================================================================
// 1. NOMINATIM (OpenStreetMap Geocoding API)
// =============================================================================
export const NominatimAddressSchema = z
  .object({
    city: z.string().optional(),
    town: z.string().optional(),
    village: z.string().optional(),
    municipality: z.string().optional(),
    county: z.string().optional(),
    state: z.string().optional(),
    state_district: z.string().optional(),
    region: z.string().optional(),
    country: z.string().optional(),
    country_code: z.string().min(2).max(2).optional(),
    "ISO3166-2-lvl4": z.string().optional(),
    "ISO3166-2-lvl6": z.string().optional(),
  })
  .passthrough();

export const NominatimPlaceSchema = z.object({
  place_id: z.coerce.number().int(),
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  name: z.string().optional().default(""),
  display_name: z.string().min(1),
  importance: z.coerce.number().optional().default(0),
  addresstype: z.string().optional(),
  type: z.string().optional(),
  address: NominatimAddressSchema.optional(),
});

export const NominatimResponseSchema = z.array(NominatimPlaceSchema);

export type NominatimPlace = z.infer<typeof NominatimPlaceSchema>;

// =============================================================================
// 2. NAGER.DATE (Public Holidays v3 API)
// =============================================================================
export const NagerHolidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  localName: z.string().min(1),
  name: z.string().min(1),
  countryCode: z.string().length(2),
  fixed: z.boolean().optional().default(false),
  global: z.boolean().optional().default(true),
  counties: z.array(z.string()).nullable().optional().default(null),
  launchYear: z.number().int().nullable().optional(),
  types: z.array(z.string()).nullable().optional().default(["Public"]),
});

export const NagerHolidaysResponseSchema = z.array(NagerHolidaySchema);

export const NagerAvailableCountrySchema = z.object({
  countryCode: z.string().length(2),
  name: z.string().min(1),
});

export const NagerAvailableCountriesResponseSchema = z.array(
  NagerAvailableCountrySchema
);

// =============================================================================
// 3. OPEN-METEO (Forecast & Timezone API)
// =============================================================================
const OpenMeteoCurrentSchema = z.object({
  time: z.string(),
  temperature_2m: z.number(),
  apparent_temperature: z.number().optional(),
  weather_code: z.number().int(),
  wind_speed_10m: z.number().optional().default(0),
  wind_gusts_10m: z.number().optional().default(0),
  precipitation: z.number().optional().default(0),
});

const OpenMeteoDailySchema = z
  .object({
    time: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
    weather_code: z.array(z.number().int().nullable()),
    temperature_2m_max: z.array(z.number().nullable()),
    temperature_2m_min: z.array(z.number().nullable()),
    precipitation_sum: z.array(z.number().nullable()),
    precipitation_probability_max: z.array(z.number().nullable()).optional(),
    wind_speed_10m_max: z.array(z.number().nullable()),
    wind_gusts_10m_max: z.array(z.number().nullable()),
  })
  .refine(
    (d) =>
      d.time.length === d.weather_code.length &&
      d.time.length === d.temperature_2m_max.length &&
      d.time.length === d.temperature_2m_min.length,
    { message: "Open-Meteo daily arrays have mismatched lengths" }
  );

const OpenMeteoHourlySchema = z
  .object({
    time: z.array(z.string()),
    temperature_2m: z.array(z.number().nullable()),
    weather_code: z.array(z.number().int().nullable()),
    precipitation: z.array(z.number().nullable()),
    wind_speed_10m: z.array(z.number().nullable()),
    wind_gusts_10m: z.array(z.number().nullable()),
  })
  .refine(
    (h) =>
      h.time.length === h.temperature_2m.length &&
      h.time.length === h.weather_code.length,
    { message: "Open-Meteo hourly arrays have mismatched lengths" }
  );

export const OpenMeteoResponseSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  utc_offset_seconds: z.number().int().optional().default(0),
  timezone: z.string().min(1),
  current: OpenMeteoCurrentSchema,
  daily: OpenMeteoDailySchema,
  hourly: OpenMeteoHourlySchema,
});

export type OpenMeteoRawResponse = z.infer<typeof OpenMeteoResponseSchema>;
