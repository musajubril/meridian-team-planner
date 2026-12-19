import { describe, expect, it } from "vitest";
import type {
  HolidayFeedResult,
  TeamMember,
  WeatherForecastResult,
} from "@/lib/types";
import {
  analyzeMeetingConflicts,
  type ConflictDataProviders,
} from "@/server/services/conflict-engine";

const LONDON_MEMBER: TeamMember = {
  id: "m-london",
  name: "Clara Vance",
  role: "Engineering Manager",
  city: "London",
  displayLocation: "London, United Kingdom",
  country: "United Kingdom",
  countryCode: "GB",
  regionCode: "GB-ENG",
  latitude: 51.51,
  longitude: -0.13,
  timezone: "Europe/London",
  workStartHour: 9,
  workEndHour: 17,
  avatarColor: "#4f46e5",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const TOKYO_MEMBER: TeamMember = {
  id: "m-tokyo",
  name: "Kenji Takahashi",
  role: "Systems Architect",
  city: "Tokyo",
  displayLocation: "Tokyo, Japan",
  country: "Japan",
  countryCode: "JP",
  regionCode: "JP-13",
  latitude: 35.68,
  longitude: 139.65,
  timezone: "Asia/Tokyo",
  workStartHour: 9,
  workEndHour: 18,
  avatarColor: "#be123c",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

function makeCalmForecast(
  lat: number,
  lon: number,
  timezone: string,
  overrides?: Partial<WeatherForecastResult>
): WeatherForecastResult {
  return {
    latitude: lat,
    longitude: lon,
    timezone,
    utcOffsetSeconds: 0,
    current: {
      time: "2026-12-31T12:00",
      temperatureC: 12,
      apparentTemperatureC: 11,
      weatherCode: 1,
      windSpeedKmh: 8,
      windGustsKmh: 14,
      precipitationMm: 0,
      severity: "clear",
      conditionLabel: "Mainly clear",
      shortLabel: "Mostly clear",
      iconKey: "partly-cloudy",
      reasons: [],
    },
    daily: [],
    hourly: [],
    freshness: "cache",
    fetchedAt: "2026-12-31T00:00:00Z",
    ttlRemainingSeconds: 1800,
    ...overrides,
  };
}

describe("Meeting conflict engine", () => {
  it("detects cross-midnight national holiday clashes (20:00 UTC Dec 31 is Jan 1 in Tokyo)", async () => {
    const providers: ConflictDataProviders = {
      getHolidays: async (cc, year): Promise<HolidayFeedResult> => ({
        countryCode: cc,
        year,
        supported: true,
        holidays:
          cc === "JP" && year === 2027
            ? [
                {
                  date: "2027-01-01",
                  localName: "元日",
                  name: "New Year's Day",
                  countryCode: "JP",
                  fixed: true,
                  global: true,
                  counties: null,
                  types: ["Public"],
                },
              ]
            : [],
        freshness: "cache",
        fetchedAt: "2026-12-31T00:00:00Z",
        ttlRemainingSeconds: 3600,
      }),
      getWeather: async (lat, lon) =>
        makeCalmForecast(lat, lon, lat > 40 ? "Europe/London" : "Asia/Tokyo"),
    };

    const report = await analyzeMeetingConflicts({
      title: "Year-End Cutover",
      scheduledDate: "2026-12-31",
      scheduledTime: "20:00",
      hostTimezone: "UTC",
      durationMinutes: 60,
      members: [LONDON_MEMBER, TOKYO_MEMBER],
      includeAlternatives: false,
      providers,
    });

    expect(report.overallSeverity).toBe("critical");
    expect(report.summary.holidayConflicts).toBe(1);

    const tokyo = report.members.find((m) => m.memberId === "m-tokyo");
    const london = report.members.find((m) => m.memberId === "m-london");
    expect(tokyo?.localDate).toBe("2027-01-01");
    expect(tokyo?.holidayClash?.name).toBe("New Year's Day");
    expect(london?.localDate).toBe("2026-12-31");
    expect(london?.holidayClash).toBeNull();
  });

  it("matches regional ISO 3166-2 holidays precisely without false positives across regions", async () => {
    const providers: ConflictDataProviders = {
      getHolidays: async (cc, year): Promise<HolidayFeedResult> => ({
        countryCode: cc,
        year,
        supported: true,
        holidays: [
          {
            date: "2026-01-02",
            localName: "2 January",
            name: "2 January (Scotland)",
            countryCode: "GB",
            fixed: false,
            global: false,
            counties: ["GB-SCT"], // Scotland only — should NOT clash with London GB-ENG!
            types: ["Public"],
          },
        ],
        freshness: "cache",
        fetchedAt: "2026-01-01T00:00:00Z",
        ttlRemainingSeconds: 3600,
      }),
      getWeather: async (lat, lon) => makeCalmForecast(lat, lon, "Europe/London"),
    };

    const report = await analyzeMeetingConflicts({
      title: "UK Team Standup",
      scheduledDate: "2026-01-02",
      scheduledTime: "10:00",
      hostTimezone: "Europe/London",
      durationMinutes: 30,
      members: [LONDON_MEMBER],
      includeAlternatives: false,
      providers,
    });

    expect(report.summary.holidayConflicts).toBe(0);
    expect(report.overallSeverity).toBe("clear");
  });

  it("flags critical severe local weather alerts (thunderstorm + damaging wind gusts) and recommends alternatives", async () => {
    const providers: ConflictDataProviders = {
      getHolidays: async (cc, year): Promise<HolidayFeedResult> => ({
        countryCode: cc,
        year,
        supported: true,
        holidays: [],
        freshness: "cache",
        fetchedAt: "2026-06-10T00:00:00Z",
        ttlRemainingSeconds: 3600,
      }),
      getWeather: async (lat, lon) =>
        makeCalmForecast(lat, lon, "Europe/London", {
          hourly: [
            {
              time: "2026-06-10T14:00",
              temperatureC: 19,
              weatherCode: 95, // Thunderstorm
              precipitationMm: 18.2,
              windSpeedKmh: 50,
              windGustsKmh: 84, // Damaging gusts
            },
            {
              time: "2026-06-11T10:00",
              temperatureC: 21,
              weatherCode: 1,
              precipitationMm: 0,
              windSpeedKmh: 10,
              windGustsKmh: 16,
            },
          ],
        }),
    };

    const report = await analyzeMeetingConflicts({
      title: "Product Demo",
      scheduledDate: "2026-06-10",
      scheduledTime: "14:00",
      hostTimezone: "Europe/London",
      durationMinutes: 60,
      members: [LONDON_MEMBER],
      includeAlternatives: true,
      providers,
    });

    expect(report.overallSeverity).toBe("critical");
    expect(report.summary.severeWeatherConflicts).toBe(1);
    const london = report.members[0];
    expect(london.weatherClash?.severity).toBe("critical");
    expect(london.issues.some((i) => i.type === "weather")).toBe(true);
    expect(report.alternatives.length).toBeGreaterThan(0);
    expect(report.alternatives[0].severeWeatherConflicts).toBe(0);
  });

  it("warns managers when a scheduled slot falls inside a DST skipped hour using Temporal", async () => {
    const providers: ConflictDataProviders = {
      getHolidays: async (cc, year): Promise<HolidayFeedResult> => ({
        countryCode: cc,
        year,
        supported: true,
        holidays: [],
        freshness: "cache",
        fetchedAt: "2027-03-14T00:00:00Z",
        ttlRemainingSeconds: 3600,
      }),
      getWeather: async (lat, lon) => makeCalmForecast(lat, lon, "Europe/London"),
    };

    const report = await analyzeMeetingConflicts({
      title: "Maintenance Window",
      scheduledDate: "2027-03-14",
      scheduledTime: "02:30", // Skipped hour during America/New_York Spring Forward
      hostTimezone: "America/New_York",
      durationMinutes: 30,
      members: [LONDON_MEMBER],
      includeAlternatives: false,
      providers,
    });

    expect(report.dstTransitionWarning).toContain("Daylight Saving Time transition");
    expect(report.overallSeverity).not.toBe("clear");
  });
});
