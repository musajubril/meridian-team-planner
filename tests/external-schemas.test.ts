import { describe, expect, it } from "vitest";
import {
  NagerHolidaysResponseSchema,
  NominatimResponseSchema,
  OpenMeteoResponseSchema,
} from "@/server/schemas/external";

describe("External API Zod contract schemas", () => {
  it("accepts a valid Nominatim geocoding response and coerces numeric coords", () => {
    const sample = [
      {
        place_id: 324244721,
        lat: "37.7879363",
        lon: "-122.4075201",
        name: "San Francisco",
        display_name: "San Francisco, California, United States",
        importance: 0.78,
        address: {
          city: "San Francisco",
          state: "California",
          "ISO3166-2-lvl4": "US-CA",
          country: "United States",
          country_code: "us",
        },
      },
    ];

    const parsed = NominatimResponseSchema.safeParse(sample);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data[0].lat).toBeCloseTo(37.7879, 3);
      expect(parsed.data[0].address?.["ISO3166-2-lvl4"]).toBe("US-CA");
    }
  });

  it("rejects Nominatim responses with out-of-range latitude", () => {
    const invalid = [
      {
        place_id: 1,
        lat: "145.0",
        lon: "10.0",
        display_name: "Nowhere",
      },
    ];

    const parsed = NominatimResponseSchema.safeParse(invalid);
    expect(parsed.success).toBe(false);
  });

  it("validates Nager.Date public holidays with regional counties", () => {
    const sample = [
      {
        date: "2026-01-01",
        localName: "New Year's Day",
        name: "New Year's Day",
        countryCode: "GB",
        fixed: false,
        global: false,
        counties: ["GB-ENG", "GB-NIR", "GB-SCT", "GB-WLS"],
        launchYear: null,
        types: ["Public"],
      },
    ];

    const parsed = NagerHolidaysResponseSchema.safeParse(sample);
    expect(parsed.success).toBe(true);
  });

  it("rejects malformed Nager.Date holiday date formats", () => {
    const malformed = [
      {
        date: "01/01/2026",
        localName: "Bad Date",
        name: "Bad Date",
        countryCode: "GB",
      },
    ];

    expect(NagerHolidaysResponseSchema.safeParse(malformed).success).toBe(false);
  });

  it("validates Open-Meteo responses and rejects mismatched daily array lengths", () => {
    const valid = {
      latitude: 51.5,
      longitude: -0.12,
      utc_offset_seconds: 0,
      timezone: "Europe/London",
      current: {
        time: "2026-12-18T19:00",
        temperature_2m: 8.8,
        apparent_temperature: 6.3,
        weather_code: 3,
        wind_speed_10m: 10.1,
        wind_gusts_10m: 22,
        precipitation: 0,
      },
      daily: {
        time: ["2026-12-18", "2026-12-19"],
        weather_code: [3, 95],
        temperature_2m_max: [10, 9],
        temperature_2m_min: [4, 2],
        precipitation_sum: [0, 14.5],
        wind_speed_10m_max: [15, 40],
        wind_gusts_10m_max: [25, 78],
      },
      hourly: {
        time: ["2026-12-18T19:00"],
        temperature_2m: [8.8],
        weather_code: [3],
        precipitation: [0],
        wind_speed_10m: [10.1],
        wind_gusts_10m: [22],
      },
    };

    expect(OpenMeteoResponseSchema.safeParse(valid).success).toBe(true);

    const mismatched = {
      ...valid,
      daily: {
        ...valid.daily,
        weather_code: [3], // length mismatch vs time length 2
      },
    };
    expect(OpenMeteoResponseSchema.safeParse(mismatched).success).toBe(false);
  });
});
