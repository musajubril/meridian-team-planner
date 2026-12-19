import type {
  AlternativeSlotSuggestion,
  ClashSeverity,
  DataFreshness,
  HolidayFeedResult,
  MeetingAnalysisReport,
  MemberConflictReport,
  TeamMember,
  WeatherForecastResult,
} from "@/lib/types";
import {
  getTemporal,
  resolveMeetingZonedTime,
  toMemberLocalTime,
} from "@/lib/temporal";
import { evaluateWeatherRisk, type WeatherSeverity } from "@/lib/weather-codes";
import {
  findHolidayOnDate,
  getPublicHolidays,
} from "@/server/clients/nager-date";
import { getWeatherForecast } from "@/server/clients/open-meteo";

const CLASH_RANK: Record<ClashSeverity, number> = {
  clear: 0,
  advisory: 1,
  warning: 2,
  critical: 3,
};

export function maxClashSeverity(a: ClashSeverity, b: ClashSeverity): ClashSeverity {
  return CLASH_RANK[a] >= CLASH_RANK[b] ? a : b;
}

export interface ConflictDataProviders {
  getHolidays: (countryCode: string, year: number) => Promise<HolidayFeedResult>;
  getWeather: (lat: number, lon: number) => Promise<WeatherForecastResult>;
}

const DEFAULT_PROVIDERS: ConflictDataProviders = {
  getHolidays: getPublicHolidays,
  getWeather: getWeatherForecast,
};

function formatHourShort(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  if (normalized === 0) return "12 AM";
  if (normalized === 12) return "12 PM";
  return normalized < 12 ? `${normalized} AM` : `${normalized - 12} PM`;
}

function findWeatherAtLocalSlot(
  forecast: WeatherForecastResult,
  localDate: string,
  localHour: number
): MemberConflictReport["weatherClash"] | null {
  const paddedHour = String(localHour).padStart(2, "0");
  const targetPrefix = `${localDate}T${paddedHour}:`;

  const hourlyMatch = forecast.hourly.find((slot) =>
    slot.time.startsWith(targetPrefix)
  );

  if (hourlyMatch) {
    const risk = evaluateWeatherRisk({
      weatherCode: hourlyMatch.weatherCode,
      temperatureC: hourlyMatch.temperatureC,
      windGustsKmh: hourlyMatch.windGustsKmh,
      precipitationMm: hourlyMatch.precipitationMm,
    });

    return {
      severity: risk.severity,
      headline: risk.headline,
      reasons: risk.reasons,
      temperatureC: hourlyMatch.temperatureC,
      windGustsKmh: hourlyMatch.windGustsKmh,
      precipitationMm: hourlyMatch.precipitationMm,
      iconKey: risk.codeInfo.iconKey,
      source: "hourly",
    };
  }

  const dailyMatch = forecast.daily.find((day) => day.date === localDate);
  if (dailyMatch) {
    return {
      severity: dailyMatch.severity,
      headline: dailyMatch.reasons[0] ?? dailyMatch.conditionLabel,
      reasons: dailyMatch.reasons,
      temperatureC: dailyMatch.tempMaxC,
      windGustsKmh: dailyMatch.windGustsMaxKmh,
      precipitationMm: dailyMatch.precipitationSumMm,
      iconKey: dailyMatch.iconKey,
      source: "daily",
    };
  }

  return null;
}

function weatherToClashSeverity(severity: WeatherSeverity): ClashSeverity {
  if (severity === "critical") return "critical";
  if (severity === "warning") return "warning";
  return "clear";
}

function scoreMemberReport(report: MemberConflictReport): number {
  let penalty = 0;
  if (report.holidayClash) penalty += 45;
  if (report.weatherClash?.severity === "critical") penalty += 35;
  else if (report.weatherClash?.severity === "warning") penalty += 20;
  if (report.isWeekend) penalty += 25;
  if (report.isOutsideWorkingHours) {
    // Late night (22:00-06:59) penalized more harshly than early morning / early evening
    const isDeepNight = report.localHour >= 22 || report.localHour < 7;
    penalty += isDeepNight ? 24 : 12;
  }
  return Math.max(0, 100 - penalty);
}

export interface AnalyzeMeetingInput {
  title: string;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:MM
  hostTimezone: string;
  durationMinutes: number;
  members: TeamMember[];
  includeAlternatives?: boolean;
  providers?: ConflictDataProviders;
}

/**
 * Evaluates a proposed meeting against every attendee's exact local date & clock hour
 * (handling cross-midnight shifts and DST transitions via Temporal.ZonedDateTime),
 * local public holidays (Nager.Date, including ISO 3166-2 regional subdivision matching),
 * local severe weather forecasts (Open-Meteo), and individual working-hours windows.
 */
export async function analyzeMeetingConflicts(
  input: AnalyzeMeetingInput
): Promise<MeetingAnalysisReport> {
  const providers = input.providers ?? DEFAULT_PROVIDERS;
  const resolvedHost = await resolveMeetingZonedTime(
    input.scheduledDate,
    input.scheduledTime,
    input.hostTimezone
  );

  const degradedWarnings: string[] = [];
  const warningSet = new Set<string>();
  const addDegradedWarning = (msg: string) => {
    if (!warningSet.has(msg)) {
      warningSet.add(msg);
      degradedWarnings.push(msg);
    }
  };

  // Pre-compute each member's local time so we know exact years & dates needed
  const memberTimes = await Promise.all(
    input.members.map(async (member) => ({
      member,
      local: await toMemberLocalTime(resolvedHost.zoned, member.timezone),
    }))
  );

  // Deduplicate holiday fetches by countryCode:year (also include next year if near Dec/Jan boundary)
  const holidayKeys = new Map<string, { countryCode: string; year: number }>();
  for (const { member, local } of memberTimes) {
    const key = `${member.countryCode}:${local.year}`;
    holidayKeys.set(key, { countryCode: member.countryCode, year: local.year });
    // Pre-fetch next year too when evaluating late-December dates or alternatives
    if (local.localDate.slice(5, 7) === "12") {
      const nextKey = `${member.countryCode}:${local.year + 1}`;
      holidayKeys.set(nextKey, {
        countryCode: member.countryCode,
        year: local.year + 1,
      });
    }
  }

  const holidayMap = new Map<string, HolidayFeedResult | null>();
  await Promise.all(
    Array.from(holidayKeys.entries()).map(async ([key, { countryCode, year }]) => {
      try {
        const res = await providers.getHolidays(countryCode, year);
        holidayMap.set(key, res);
        if (res.freshness === "stale" && res.note) {
          addDegradedWarning(res.note);
        }
      } catch (err) {
        holidayMap.set(key, null);
        addDegradedWarning(
          `Holiday feed unavailable for ${countryCode} (${year}): ${
            err instanceof Error ? err.message : "upstream error"
          }`
        );
      }
    })
  );

  // Deduplicate weather fetches by rounded coordinate
  const weatherKeys = new Map<string, { lat: number; lon: number }>();
  for (const member of input.members) {
    const coordKey = `${member.latitude.toFixed(2)},${member.longitude.toFixed(2)}`;
    weatherKeys.set(coordKey, { lat: member.latitude, lon: member.longitude });
  }

  const weatherMap = new Map<string, WeatherForecastResult | null>();
  await Promise.all(
    Array.from(weatherKeys.entries()).map(async ([key, { lat, lon }]) => {
      try {
        const forecast = await providers.getWeather(lat, lon);
        weatherMap.set(key, forecast);
        if (forecast.freshness === "stale" && forecast.note) {
          addDegradedWarning(forecast.note);
        }
      } catch (err) {
        weatherMap.set(key, null);
        addDegradedWarning(
          `Weather forecast unavailable for (${lat.toFixed(2)}, ${lon.toFixed(2)}): ${
            err instanceof Error ? err.message : "upstream error"
          }`
        );
      }
    })
  );

  const evaluateSlotForMembers = async (
    slotZoned: Awaited<ReturnType<typeof resolveMeetingZonedTime>>["zoned"]
  ): Promise<MemberConflictReport[]> => {
    return Promise.all(
      input.members.map(async (member) => {
        const local = await toMemberLocalTime(slotZoned, member.timezone);
        const meetingEndDecimal = local.decimalHour + input.durationMinutes / 60;
        const isOutsideWorkingHours =
          local.decimalHour < member.workStartHour ||
          meetingEndDecimal > member.workEndHour;

        const holidayFeed = holidayMap.get(`${member.countryCode}:${local.year}`) ?? null;
        const holidayDataStatus: DataFreshness = holidayFeed
          ? holidayFeed.freshness
          : "unavailable";
        const holidayClash = holidayFeed
          ? findHolidayOnDate(holidayFeed.holidays, local.localDate, member.regionCode)
          : null;

        const coordKey = `${member.latitude.toFixed(2)},${member.longitude.toFixed(2)}`;
        const forecast = weatherMap.get(coordKey) ?? null;
        const weatherDataStatus: DataFreshness = forecast
          ? forecast.freshness
          : "unavailable";

        const weatherClash = forecast
          ? findWeatherAtLocalSlot(forecast, local.localDate, local.hour)
          : null;

        let weatherCoverageNote: string | undefined;
        if (!forecast) {
          weatherCoverageNote = "Live weather provider temporarily unreachable";
        } else if (!weatherClash) {
          weatherCoverageNote = "Beyond Open-Meteo 16-day forecast horizon";
        } else if (forecast.freshness === "stale") {
          weatherCoverageNote = "Using cached forecast snapshot";
        }

        let holidayCoverageNote: string | undefined;
        if (!holidayFeed) {
          holidayCoverageNote = "Holiday provider temporarily unreachable";
        } else if (!holidayFeed.supported) {
          holidayCoverageNote =
            holidayFeed.note ?? `No holiday feed published for ${member.countryCode}`;
        }

        const issues: MemberConflictReport["issues"] = [];
        let overallSeverity: ClashSeverity = "clear";

        if (holidayClash) {
          overallSeverity = maxClashSeverity(overallSeverity, "critical");
          const scopeLabel = holidayClash.global ? "National holiday" : "Regional holiday";
          issues.push({
            type: "holiday",
            severity: "critical",
            title: `${scopeLabel}: ${holidayClash.name}`,
            detail:
              holidayClash.localName !== holidayClash.name
                ? `${holidayClash.localName} (${holidayClash.name}) on ${local.localDate} in ${member.city}.`
                : `${holidayClash.name} on ${local.localDate} in ${member.city}.`,
          });
        }

        if (
          weatherClash &&
          (weatherClash.severity === "critical" || weatherClash.severity === "warning")
        ) {
          const wSev = weatherToClashSeverity(weatherClash.severity);
          overallSeverity = maxClashSeverity(overallSeverity, wSev);
          issues.push({
            type: "weather",
            severity: wSev,
            title: `Severe weather: ${weatherClash.headline}`,
            detail: `${weatherClash.reasons.join(" · ")} (${Math.round(
              weatherClash.temperatureC
            )}°C, gusts ${Math.round(weatherClash.windGustsKmh)} km/h) in ${member.city}.`,
          });
        }

        if (local.isWeekend) {
          overallSeverity = maxClashSeverity(overallSeverity, "warning");
          issues.push({
            type: "weekend",
            severity: "warning",
            title: "Falls on local weekend",
            detail: `${local.formattedDateTime} is during ${member.name}'s weekend in ${member.city}.`,
          });
        }

        if (isOutsideWorkingHours) {
          const isDeepNight = local.hour >= 22 || local.hour < 7;
          const offSev: ClashSeverity = isDeepNight ? "warning" : "advisory";
          overallSeverity = maxClashSeverity(overallSeverity, offSev);
          issues.push({
            type: "off-hours",
            severity: offSev,
            title: isDeepNight ? "Late-night / pre-dawn local time" : "Outside working hours",
            detail: `${local.formattedTime} ${member.city} time (working window ${formatHourShort(
              member.workStartHour
            )}–${formatHourShort(member.workEndHour)}).`,
          });
        }

        return {
          memberId: member.id,
          memberName: member.name,
          role: member.role,
          city: member.city,
          countryCode: member.countryCode,
          timezone: member.timezone,
          avatarColor: member.avatarColor,
          localDate: local.localDate,
          localTimeFormatted: local.formattedTime,
          localDateTimeFormatted: local.formattedDateTime,
          localHour: local.hour,
          utcOffset: local.offset,
          isWeekend: local.isWeekend,
          isOutsideWorkingHours,
          workHoursLabel: `${formatHourShort(member.workStartHour)}–${formatHourShort(
            member.workEndHour
          )}`,
          holidayClash,
          holidayDataStatus,
          holidayCoverageNote,
          weatherClash,
          weatherDataStatus,
          weatherCoverageNote,
          overallSeverity,
          issues,
        };
      })
    );
  };

  const memberReports = await evaluateSlotForMembers(resolvedHost.zoned);

  let overallSeverity: ClashSeverity = "clear";
  let holidayConflicts = 0;
  let severeWeatherConflicts = 0;
  let weekendConflicts = 0;
  let offHoursConflicts = 0;
  let clearAttendees = 0;
  let totalScore = 0;

  for (const rep of memberReports) {
    overallSeverity = maxClashSeverity(overallSeverity, rep.overallSeverity);
    if (rep.holidayClash) holidayConflicts += 1;
    if (
      rep.weatherClash &&
      (rep.weatherClash.severity === "critical" ||
        rep.weatherClash.severity === "warning")
    ) {
      severeWeatherConflicts += 1;
    }
    if (rep.isWeekend) weekendConflicts += 1;
    if (rep.isOutsideWorkingHours) offHoursConflicts += 1;
    if (rep.overallSeverity === "clear") clearAttendees += 1;
    totalScore += scoreMemberReport(rep);
  }

  if (resolvedHost.hasDstTransitionWarning) {
    overallSeverity = maxClashSeverity(overallSeverity, "warning");
  }

  const readinessScore =
    memberReports.length > 0 ? Math.round(totalScore / memberReports.length) : 100;

  // Suggest top 3 conflict-free (or lowest-severity) alternative slots when requested
  const alternatives: AlternativeSlotSuggestion[] = [];
  if (input.includeAlternatives && input.members.length > 0) {
    const Temporal = await getTemporal();
    const baseDate = Temporal.PlainDate.from(input.scheduledDate);
    const candidateHours = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
    const scoredCandidates: AlternativeSlotSuggestion[] = [];

    for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
      const candidateDate = baseDate.add({ days: dayOffset });
      if (candidateDate.dayOfWeek === 6 || candidateDate.dayOfWeek === 7) continue;
      const dateStr = candidateDate.toString();

      for (const hour of candidateHours) {
        const timeStr = `${String(hour).padStart(2, "0")}:00`;
        if (dateStr === input.scheduledDate && timeStr === input.scheduledTime) {
          continue;
        }

        const candZoned = Temporal.ZonedDateTime.from(
          `${dateStr}T${timeStr}:00[${input.hostTimezone}]`,
          { disambiguation: "compatible" }
        );
        const reports = await evaluateSlotForMembers(candZoned);

        let candSeverity: ClashSeverity = "clear";
        let candHolidays = 0;
        let candWeather = 0;
        let inWork = 0;
        let sumScore = 0;

        for (const r of reports) {
          candSeverity = maxClashSeverity(candSeverity, r.overallSeverity);
          if (r.holidayClash) candHolidays += 1;
          if (
            r.weatherClash &&
            (r.weatherClash.severity === "critical" ||
              r.weatherClash.severity === "warning")
          ) {
            candWeather += 1;
          }
          if (!r.isOutsideWorkingHours && !r.isWeekend) inWork += 1;
          sumScore += scoreMemberReport(r);
        }

        const avgScore = Math.round(sumScore / reports.length);
        // Only surface alternatives strictly better than current slot (or high scoring >= 75)
        if (avgScore <= readinessScore && overallSeverity === "clear") continue;

        const summaryParts: string[] = [];
        if (candHolidays === 0 && candWeather === 0) {
          summaryParts.push("Zero holiday or weather clashes");
        } else {
          if (candHolidays > 0) summaryParts.push(`${candHolidays} holiday clash`);
          if (candWeather > 0) summaryParts.push(`${candWeather} weather alert`);
        }
        summaryParts.push(`${inWork}/${reports.length} in core hours`);

        scoredCandidates.push({
          date: dateStr,
          time: timeStr,
          hostTimezone: input.hostTimezone,
          startUtc: candZoned.toInstant().toString(),
          formattedHost: candZoned.toLocaleString("en-US", {
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          }),
          severity: candSeverity,
          score: avgScore,
          summary: summaryParts.join(" · "),
          inWorkingHoursCount: inWork,
          totalAttendees: reports.length,
          holidayConflicts: candHolidays,
          severeWeatherConflicts: candWeather,
        });
      }
    }

    scoredCandidates.sort((a, b) => {
      if (a.holidayConflicts !== b.holidayConflicts) {
        return a.holidayConflicts - b.holidayConflicts;
      }
      if (a.severeWeatherConflicts !== b.severeWeatherConflicts) {
        return a.severeWeatherConflicts - b.severeWeatherConflicts;
      }
      if (b.score !== a.score) return b.score - a.score;
      return a.startUtc.localeCompare(b.startUtc);
    });

    // Pick top 3 spread across distinct dates/times
    const seenDates = new Set<string>();
    for (const cand of scoredCandidates) {
      if (alternatives.length >= 3) break;
      if (seenDates.has(cand.date) && scoredCandidates.length > 6) continue;
      seenDates.add(cand.date);
      alternatives.push(cand);
    }
    if (alternatives.length < 3) {
      for (const cand of scoredCandidates) {
        if (alternatives.length >= 3) break;
        if (!alternatives.some((a) => a.startUtc === cand.startUtc)) {
          alternatives.push(cand);
        }
      }
    }
  }

  return {
    title: input.title,
    scheduledDate: input.scheduledDate,
    scheduledTime: input.scheduledTime,
    hostTimezone: input.hostTimezone,
    startUtc: resolvedHost.utcIso,
    durationMinutes: input.durationMinutes,
    overallSeverity,
    readinessScore,
    dstTransitionWarning: resolvedHost.dstWarningMessage ?? null,
    summary: {
      totalAttendees: memberReports.length,
      holidayConflicts,
      severeWeatherConflicts,
      weekendConflicts,
      offHoursConflicts,
      clearAttendees,
    },
    degradedWarnings,
    members: memberReports,
    alternatives,
    analyzedAt: new Date().toISOString(),
  };
}
