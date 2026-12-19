import type { WeatherSeverity } from "./weather-codes";

export type ApiProviderName = "nominatim" | "nager-date" | "open-meteo";

export type DataFreshness = "live" | "cache" | "stale" | "unavailable";

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  city: string;
  displayLocation: string;
  country: string;
  countryCode: string; // ISO 3166-1 alpha-2 uppercase e.g. 'GB'
  regionCode: string | null; // ISO 3166-2 e.g. 'US-CA', 'GB-ENG'
  latitude: number;
  longitude: number;
  timezone: string; // IANA e.g. 'Europe/London'
  workStartHour: number; // 0-23
  workEndHour: number; // 1-24
  avatarColor: string;
  createdAt: string;
  updatedAt: string;
}

export interface GeocodedCity {
  placeId: number;
  city: string;
  displayLocation: string;
  country: string;
  countryCode: string;
  regionCode: string | null;
  latitude: number;
  longitude: number;
  importance: number;
  timezone?: string;
}

export interface PublicHoliday {
  date: string; // YYYY-MM-DD
  localName: string;
  name: string;
  countryCode: string;
  fixed: boolean;
  global: boolean;
  counties: string[] | null;
  types: string[];
}

export interface HolidayFeedResult {
  countryCode: string;
  year: number;
  supported: boolean;
  holidays: PublicHoliday[];
  freshness: DataFreshness;
  fetchedAt: string;
  ttlRemainingSeconds: number;
  note?: string;
}

export interface WeatherCurrent {
  time: string;
  temperatureC: number;
  apparentTemperatureC: number;
  weatherCode: number;
  windSpeedKmh: number;
  windGustsKmh: number;
  precipitationMm: number;
  severity: WeatherSeverity;
  conditionLabel: string;
  shortLabel: string;
  iconKey: string;
  reasons: string[];
}

export interface WeatherDailySlot {
  date: string; // YYYY-MM-DD
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  precipitationSumMm: number;
  precipitationProbMax: number;
  windSpeedMaxKmh: number;
  windGustsMaxKmh: number;
  severity: WeatherSeverity;
  conditionLabel: string;
  shortLabel: string;
  iconKey: string;
  reasons: string[];
}

export interface WeatherHourlySlot {
  time: string; // YYYY-MM-DDTHH:MM (local to forecast timezone)
  temperatureC: number;
  weatherCode: number;
  precipitationMm: number;
  windSpeedKmh: number;
  windGustsKmh: number;
}

export interface WeatherForecastResult {
  latitude: number;
  longitude: number;
  timezone: string;
  utcOffsetSeconds: number;
  current: WeatherCurrent;
  daily: WeatherDailySlot[];
  hourly: WeatherHourlySlot[];
  freshness: DataFreshness;
  fetchedAt: string;
  ttlRemainingSeconds: number;
  note?: string;
}

export interface EnrichedTeamMember extends TeamMember {
  weather: {
    status: DataFreshness;
    current: WeatherCurrent | null;
    daily: WeatherDailySlot[];
    note?: string;
  };
  holidays: {
    status: DataFreshness;
    supported: boolean;
    upcoming: PublicHoliday[];
    todayHoliday: PublicHoliday | null;
    note?: string;
  };
}

export type ClashSeverity = "clear" | "advisory" | "warning" | "critical";

export interface ScheduledMeeting {
  id: string;
  title: string;
  notes: string;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:MM
  hostTimezone: string;
  startUtc: string; // ISO-8601 UTC
  durationMinutes: number;
  attendeeIds: string[];
  lastSeverity: ClashSeverity;
  createdAt: string;
  updatedAt: string;
}

export interface MemberConflictReport {
  memberId: string;
  memberName: string;
  role: string;
  city: string;
  countryCode: string;
  timezone: string;
  avatarColor: string;
  localDate: string;
  localTimeFormatted: string;
  localDateTimeFormatted: string;
  localHour: number;
  utcOffset: string;
  isWeekend: boolean;
  isOutsideWorkingHours: boolean;
  workHoursLabel: string;
  holidayClash: PublicHoliday | null;
  holidayDataStatus: DataFreshness;
  holidayCoverageNote?: string;
  weatherClash: {
    severity: WeatherSeverity;
    headline: string;
    reasons: string[];
    temperatureC: number;
    windGustsKmh: number;
    precipitationMm: number;
    iconKey: string;
    source: "hourly" | "daily";
  } | null;
  weatherDataStatus: DataFreshness;
  weatherCoverageNote?: string;
  overallSeverity: ClashSeverity;
  issues: Array<{
    type: "holiday" | "weather" | "off-hours" | "weekend";
    severity: ClashSeverity;
    title: string;
    detail: string;
  }>;
}

export interface AlternativeSlotSuggestion {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  hostTimezone: string;
  startUtc: string;
  formattedHost: string;
  severity: ClashSeverity;
  score: number; // 0-100
  summary: string;
  inWorkingHoursCount: number;
  totalAttendees: number;
  holidayConflicts: number;
  severeWeatherConflicts: number;
}

export interface MeetingAnalysisReport {
  title: string;
  scheduledDate: string;
  scheduledTime: string;
  hostTimezone: string;
  startUtc: string;
  durationMinutes: number;
  overallSeverity: ClashSeverity;
  readinessScore: number; // 0-100
  dstTransitionWarning: string | null;
  summary: {
    totalAttendees: number;
    holidayConflicts: number;
    severeWeatherConflicts: number;
    weekendConflicts: number;
    offHoursConflicts: number;
    clearAttendees: number;
  };
  degradedWarnings: string[];
  members: MemberConflictReport[];
  alternatives: AlternativeSlotSuggestion[];
  analyzedAt: string;
}

export interface ProviderTelemetrySnapshot {
  provider: ApiProviderName;
  circuitState: "CLOSED" | "OPEN" | "HALF_OPEN";
  consecutiveFailures: number;
  totalRequests: number;
  cacheHits: number;
  cacheMisses: number;
  staleFallbacks: number;
  upstreamCalls: number;
  retries: number;
  failures: number;
  avgLatencyMs: number;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  hitRatePercent: number;
}

export interface CacheEntrySummary {
  key: string;
  provider: ApiProviderName;
  fetchedAt: string;
  expiresAt: string;
  isExpired: boolean;
  ttlRemainingSeconds: number;
  hitCount: number;
}

export interface SystemHealthSnapshot {
  status: "healthy" | "degraded";
  storageMode: "supabase" | "local";
  uptimeSeconds: number;
  nominatimRateLimit: {
    minIntervalMs: number;
    queuedRequests: number;
    totalThrottledRequests: number;
    totalWaitMs: number;
  };
  providers: ProviderTelemetrySnapshot[];
  cacheSummary: {
    l1Entries: number;
    l2Entries: number;
    entries: CacheEntrySummary[];
  };
  timestamp: string;
}

export interface OverviewPayload {
  storageMode: "supabase" | "local";
  members: EnrichedTeamMember[];
  meetings: Array<{
    meeting: ScheduledMeeting;
    analysis: MeetingAnalysisReport;
  }>;
  upcomingHolidays: Array<{
    date: string;
    name: string;
    localName: string;
    countryCode: string;
    global: boolean;
    affectedMembers: Array<{
      id: string;
      name: string;
      city: string;
      avatarColor: string;
    }>;
    clashingMeetings: Array<{
      id: string;
      title: string;
      scheduledTime: string;
      hostTimezone: string;
    }>;
  }>;
  degradedNotices: string[];
  generatedAt: string;
}
