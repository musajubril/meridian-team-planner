import type {
  EnrichedTeamMember,
  OverviewPayload,
  PublicHoliday,
  SystemHealthSnapshot,
  TeamMember,
} from "@/lib/types";
import { getTemporal, toMemberLocalTime } from "@/lib/temporal";
import { getCacheService } from "@/server/cache/cache-service";
import {
  findHolidayOnDate,
  getPublicHolidays,
  holidayAppliesToMember,
} from "@/server/clients/nager-date";
import { getWeatherForecast } from "@/server/clients/open-meteo";
import { getRepository } from "@/server/repositories";
import { nominatimRateLimiter } from "@/server/resilience/rate-limiter";
import { telemetry } from "@/server/telemetry";
import { analyzeMeetingConflicts } from "./conflict-engine";

/**
 * Enriches a list of team members with live/cached weather and upcoming 90-day holidays
 * via concurrent deduplicated server-side calls. Never throws if one upstream provider degrades.
 */
export async function enrichTeamMembers(
  members: TeamMember[]
): Promise<{ enriched: EnrichedTeamMember[]; degradedNotices: string[] }> {
  const degradedNotices: string[] = [];
  const noticeSet = new Set<string>();
  const addNotice = (msg: string) => {
    if (!noticeSet.has(msg)) {
      noticeSet.add(msg);
      degradedNotices.push(msg);
    }
  };

  const Temporal = await getTemporal();
  const nowInstant = Temporal.Now.instant();
  const currentYear = nowInstant.toZonedDateTimeISO("UTC").year;
  const nextYear = currentYear + 1;

  // Fetch holidays for current year + next year (so Dec -> Feb 90-day radar is seamless)
  const countryCodes = Array.from(new Set(members.map((m) => m.countryCode)));
  const holidayResults = new Map<
    string,
    {
      status: "live" | "cache" | "stale" | "unavailable";
      supported: boolean;
      holidays: PublicHoliday[];
      note?: string;
    }
  >();

  await Promise.all(
    countryCodes.map(async (cc) => {
      try {
        const [y1, y2] = await Promise.all([
          getPublicHolidays(cc, currentYear),
          getPublicHolidays(cc, nextYear),
        ]);
        const merged = [...y1.holidays, ...y2.holidays].sort((a, b) =>
          a.date.localeCompare(b.date)
        );
        const status =
          y1.freshness === "stale" || y2.freshness === "stale"
            ? "stale"
            : y1.freshness === "live" || y2.freshness === "live"
              ? "live"
              : "cache";
        const note = y1.note ?? y2.note;
        if (status === "stale" && note) addNotice(note);

        holidayResults.set(cc, {
          status,
          supported: y1.supported || y2.supported,
          holidays: merged,
          note,
        });
      } catch (err) {
        const msg = `Holiday API degraded for ${cc}: ${
          err instanceof Error ? err.message : "unknown error"
        }`;
        addNotice(msg);
        holidayResults.set(cc, {
          status: "unavailable",
          supported: false,
          holidays: [],
          note: "Temporarily unavailable",
        });
      }
    })
  );

  // Deduplicate weather lookups across teammates in the same metro
  const coordKeys = new Map<string, { lat: number; lon: number }>();
  for (const m of members) {
    coordKeys.set(`${m.latitude.toFixed(2)},${m.longitude.toFixed(2)}`, {
      lat: m.latitude,
      lon: m.longitude,
    });
  }

  const weatherResults = new Map<
    string,
    Awaited<ReturnType<typeof getWeatherForecast>> | null
  >();

  await Promise.all(
    Array.from(coordKeys.entries()).map(async ([key, { lat, lon }]) => {
      try {
        const w = await getWeatherForecast(lat, lon);
        weatherResults.set(key, w);
        if (w.freshness === "stale" && w.note) addNotice(w.note);
      } catch (err) {
        weatherResults.set(key, null);
        addNotice(
          `Weather API degraded for (${lat.toFixed(2)}, ${lon.toFixed(2)}): ${
            err instanceof Error ? err.message : "unknown error"
          }`
        );
      }
    })
  );

  const enriched: EnrichedTeamMember[] = await Promise.all(
    members.map(async (member) => {
      const localNow = await toMemberLocalTime(
        nowInstant.toString(),
        member.timezone
      );
      const todayIso = localNow.localDate;
      const horizonDate = Temporal.PlainDate.from(todayIso)
        .add({ days: 90 })
        .toString();

      const hData = holidayResults.get(member.countryCode);
      const applicableHolidays = (hData?.holidays ?? []).filter((h) =>
        holidayAppliesToMember(h, member.regionCode)
      );
      const todayHoliday = findHolidayOnDate(
        applicableHolidays,
        todayIso,
        member.regionCode
      );
      const upcoming = applicableHolidays
        .filter((h) => h.date >= todayIso && h.date <= horizonDate)
        .slice(0, 8);

      const coordKey = `${member.latitude.toFixed(2)},${member.longitude.toFixed(2)}`;
      const forecast = weatherResults.get(coordKey) ?? null;

      return {
        ...member,
        weather: {
          status: forecast ? forecast.freshness : "unavailable",
          current: forecast?.current ?? null,
          daily: forecast?.daily.slice(0, 7) ?? [],
          note: forecast ? forecast.note : "Weather forecast temporarily unavailable",
        },
        holidays: {
          status: hData?.status ?? "unavailable",
          supported: hData?.supported ?? false,
          upcoming,
          todayHoliday,
          note: hData?.note,
        },
      };
    })
  );

  return { enriched, degradedNotices };
}

/**
 * Builds the unified workspace overview payload: enriched team members,
 * live-analyzed scheduled meetings, and 90-day global holiday radar.
 */
export async function getWorkspaceOverview(): Promise<OverviewPayload> {
  const repo = getRepository();
  const [members, meetings] = await Promise.all([
    repo.listMembers(),
    repo.listMeetings(),
  ]);

  const { enriched, degradedNotices } = await enrichTeamMembers(members);
  const memberById = new Map(members.map((m) => [m.id, m]));

  const analyzedMeetings = await Promise.all(
    meetings.map(async (meeting) => {
      const attendees =
        meeting.attendeeIds.length > 0
          ? meeting.attendeeIds
              .map((id) => memberById.get(id))
              .filter((m): m is TeamMember => Boolean(m))
          : members;

      const analysis = await analyzeMeetingConflicts({
        title: meeting.title,
        scheduledDate: meeting.scheduledDate,
        scheduledTime: meeting.scheduledTime,
        hostTimezone: meeting.hostTimezone,
        durationMinutes: meeting.durationMinutes,
        members: attendees.length > 0 ? attendees : members,
        includeAlternatives: false,
      });

      if (analysis.overallSeverity !== meeting.lastSeverity) {
        void repo
          .updateMeetingSeverity(meeting.id, analysis.overallSeverity)
          .catch(() => {});
      }

      for (const w of analysis.degradedWarnings) {
        if (!degradedNotices.includes(w)) degradedNotices.push(w);
      }

      return {
        meeting: {
          ...meeting,
          lastSeverity: analysis.overallSeverity,
        },
        analysis,
      };
    })
  );

  // Aggregate 90-day upcoming holiday radar across the whole team
  const radarMap = new Map<
    string,
    OverviewPayload["upcomingHolidays"][number]
  >();

  for (const member of enriched) {
    for (const holiday of member.holidays.upcoming) {
      const key = `${holiday.date}|${holiday.countryCode}|${holiday.name}`;
      let entry = radarMap.get(key);
      if (!entry) {
        entry = {
          date: holiday.date,
          name: holiday.name,
          localName: holiday.localName,
          countryCode: holiday.countryCode,
          global: holiday.global,
          affectedMembers: [],
          clashingMeetings: [],
        };
        radarMap.set(key, entry);
      }

      if (!entry.affectedMembers.some((m) => m.id === member.id)) {
        entry.affectedMembers.push({
          id: member.id,
          name: member.name,
          city: member.city,
          avatarColor: member.avatarColor,
        });
      }
    }
  }

  // Link any scheduled meetings that clash with each holiday in the radar
  for (const { meeting, analysis } of analyzedMeetings) {
    for (const memberRep of analysis.members) {
      if (!memberRep.holidayClash) continue;
      const key = `${memberRep.holidayClash.date}|${memberRep.holidayClash.countryCode}|${memberRep.holidayClash.name}`;
      const radarEntry = radarMap.get(key);
      if (
        radarEntry &&
        !radarEntry.clashingMeetings.some((cm) => cm.id === meeting.id)
      ) {
        radarEntry.clashingMeetings.push({
          id: meeting.id,
          title: meeting.title,
          scheduledTime: meeting.scheduledTime,
          hostTimezone: meeting.hostTimezone,
        });
      }
    }
  }

  const upcomingHolidays = Array.from(radarMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return {
    storageMode: repo.mode,
    members: enriched,
    meetings: analyzedMeetings,
    upcomingHolidays,
    degradedNotices,
    generatedAt: new Date().toISOString(),
  };
}

export async function getSystemHealth(): Promise<SystemHealthSnapshot> {
  const repo = getRepository();
  const cache = getCacheService(repo);
  const providers = telemetry.getSnapshots();
  const l2Entries = await repo.listCacheSummaries();

  const hasDegradedProvider = providers.some(
    (p) => p.circuitState !== "CLOSED" || p.consecutiveFailures > 0
  );

  return {
    status: hasDegradedProvider ? "degraded" : "healthy",
    storageMode: repo.mode,
    uptimeSeconds: telemetry.getUptimeSeconds(),
    nominatimRateLimit: nominatimRateLimiter.getStats(),
    providers,
    cacheSummary: {
      l1Entries: cache.getL1Count(),
      l2Entries: l2Entries.length,
      entries: l2Entries,
    },
    timestamp: new Date().toISOString(),
  };
}
