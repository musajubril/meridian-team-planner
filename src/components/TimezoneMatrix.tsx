"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  ChevronRight,
  Clock,
  MapPin,
  Sparkles,
  Sun,
  Moon,
} from "lucide-react";
import type { EnrichedTeamMember } from "@/lib/types";
import { getTemporal, type TemporalApi } from "@/lib/temporal";
import { WeatherIcon, severityBadgeClass } from "./WeatherIcon";

interface TimezoneMatrixProps {
  members: EnrichedTeamMember[];
  referenceTimezone: string;
  onReferenceTimezoneChange: (tz: string) => void;
  onSelectMember: (member: EnrichedTeamMember) => void;
  onScheduleAtHour: (date: string, time: string, hostTimezone: string) => void;
}

const REFERENCE_TIMEZONES = [
  "UTC",
  "Europe/London",
  "Europe/Berlin",
  "Africa/Lagos",
  "America/New_York",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Australia/Sydney",
];

interface MemberRowClock {
  currentFormatted: string;
  currentDate: string;
  offset: string;
  hourCells: Array<{
    refHour: number;
    localHour: number;
    localDate: string;
    isWorking: boolean;
    isShoulder: boolean;
    isNight: boolean;
    isDayChange: boolean;
    isTodayHoliday: boolean;
  }>;
}

function formatHourCompact(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  if (h === 0) return "12a";
  if (h === 12) return "12p";
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

export function TimezoneMatrix({
  members,
  referenceTimezone,
  onReferenceTimezoneChange,
  onSelectMember,
  onScheduleAtHour,
}: TimezoneMatrixProps) {
  const [temporal, setTemporal] = useState<TemporalApi | null>(null);
  const [nowEpochMs, setNowEpochMs] = useState<number>(() => Date.now());
  const [selectedHour, setSelectedHour] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    void getTemporal().then((api) => {
      if (active) setTemporal(api);
    });
    const timer = setInterval(() => setNowEpochMs(Date.now()), 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const matrixData = useMemo(() => {
    if (!temporal) return null;

    const nowInstant = temporal.Instant.fromEpochMilliseconds(nowEpochMs);
    const refNow = nowInstant.toZonedDateTimeISO(referenceTimezone);
    const refDate = refNow.toPlainDate().toString();
    const currentRefHour = refNow.hour;
    const refStartOfDay = temporal.ZonedDateTime.from(
      `${refDate}T00:00:00[${referenceTimezone}]`,
      { disambiguation: "compatible" }
    );

    const hours = Array.from({ length: 24 }, (_, h) =>
      refStartOfDay.add({ hours: h })
    );

    const rows = new Map<string, MemberRowClock>();
    const workingCountPerHour = Array<number>(24).fill(0);

    for (const member of members) {
      const memberNow = nowInstant.toZonedDateTimeISO(member.timezone);
      const holidayDates = new Set(member.holidays.upcoming.map((h) => h.date));

      const hourCells = hours.map((slotZoned, refHour) => {
        const local = slotZoned.withTimeZone(member.timezone);
        const h = local.hour;
        const localDate = local.toPlainDate().toString();
        const isWorking = h >= member.workStartHour && h < member.workEndHour;
        const isShoulder =
          !isWorking &&
          ((h >= member.workStartHour - 2 && h < member.workStartHour) ||
            (h >= member.workEndHour && h < member.workEndHour + 2));
        const isNight = !isWorking && !isShoulder;

        if (isWorking) {
          workingCountPerHour[refHour] += 1;
        }

        return {
          refHour,
          localHour: h,
          localDate,
          isWorking,
          isShoulder,
          isNight,
          isDayChange: h === 0,
          isTodayHoliday: holidayDates.has(localDate),
        };
      });

      rows.set(member.id, {
        currentFormatted: memberNow.toLocaleString("en-US", {
          hour: "numeric",
          minute: "2-digit",
        }),
        currentDate: memberNow.toLocaleString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
        }),
        offset: memberNow.offset,
        hourCells,
      });
    }

    const maxOverlap = Math.max(0, ...workingCountPerHour);
    const goldenHours = workingCountPerHour
      .map((count, hour) => ({ count, hour }))
      .filter((item) => item.count === maxOverlap && maxOverlap > 0)
      .map((item) => item.hour);

    return {
      refDate,
      currentRefHour,
      rows,
      workingCountPerHour,
      maxOverlap,
      goldenHours,
    };
  }, [temporal, nowEpochMs, referenceTimezone, members]);

  const activeHour = selectedHour ?? matrixData?.goldenHours[0] ?? matrixData?.currentRefHour ?? 14;

  const timezoneOptions = useMemo(() => {
    const set = new Set<string>(REFERENCE_TIMEZONES);
    set.add(referenceTimezone);
    for (const m of members) set.add(m.timezone);
    return Array.from(set).sort();
  }, [members, referenceTimezone]);

  if (members.length === 0) {
    return (
      <div className="surface-card p-10 text-center">
        <MapPin className="w-8 h-8 mx-auto mb-3 opacity-60" aria-hidden="true" />
        <h2 className="text-base font-semibold">No team members yet</h2>
        <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>
          Add your first teammate&apos;s city to geocode coordinates, fetch local public
          holidays, and map timezone overlap windows.
        </p>
      </div>
    );
  }

  return (
    <section aria-label="Team Timezone Overlap Matrix" className="space-y-4">
      {/* Control Bar & Golden Window Summary */}
      <div className="surface-card p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <label
              htmlFor="matrix-ref-tz"
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Reference Grid
            </label>
          </div>
          <select
            id="matrix-ref-tz"
            value={referenceTimezone}
            onChange={(e) => onReferenceTimezoneChange(e.target.value)}
            className="meridian-select !w-auto text-xs font-mono-tabular py-1.5"
          >
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>

          {matrixData && matrixData.goldenHours.length > 0 ? (
            <div className="badge-clear inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Best overlap:{" "}
                <strong className="font-mono-tabular">
                  {matrixData.goldenHours
                    .slice(0, 3)
                    .map((h) => `${String(h).padStart(2, "0")}:00`)
                    .join(", ")}
                </strong>{" "}
                ({matrixData.maxOverlap}/{members.length} in working hours)
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-3 text-xs" style={{ color: "var(--text-secondary)" }}>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm inline-block"
                style={{ backgroundColor: "var(--clear-text)" }}
              />
              Core hours
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm inline-block"
                style={{ backgroundColor: "var(--warning-text)" }}
              />
              Shoulder
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm inline-block"
                style={{ backgroundColor: "var(--border-strong)" }}
              />
              Off-hours
            </span>
          </div>

          {matrixData ? (
            <button
              type="button"
              onClick={() =>
                onScheduleAtHour(
                  matrixData.refDate,
                  `${String(activeHour).padStart(2, "0")}:00`,
                  referenceTimezone
                )
              }
              className="btn-primary text-xs px-3.5 py-2 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>
                Check clash at {String(activeHour).padStart(2, "0")}:00
              </span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* 24-Hour Scrollable Grid */}
      <div className="surface-card overflow-hidden">
        <div className="meridian-scroller overflow-x-auto">
          <div className="min-w-[980px]">
            {/* Grid Header Row */}
            <div
              className="grid items-center px-4 py-2.5 text-xs font-medium"
              style={{
                gridTemplateColumns: "290px repeat(24, minmax(28px, 1fr))",
                backgroundColor: "var(--bg-subtle)",
                borderBottom: "1px solid var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <div className="pr-3 flex items-center justify-between">
                <span className="uppercase tracking-wider text-[11px] font-semibold">
                  Team Member · Local Time &amp; Weather
                </span>
              </div>
              {Array.from({ length: 24 }, (_, hour) => {
                const isSelected = activeHour === hour;
                const isGolden = matrixData?.goldenHours.includes(hour) ?? false;
                const isNow = matrixData?.currentRefHour === hour;
                return (
                  <button
                    key={hour}
                    type="button"
                    onClick={() => setSelectedHour(hour)}
                    className="flex flex-col items-center justify-center py-1 rounded-md transition-colors cursor-pointer"
                    style={{
                      backgroundColor: isSelected
                        ? "var(--accent)"
                        : isGolden
                          ? "var(--clear-bg)"
                          : "transparent",
                      color: isSelected
                        ? "var(--accent-fg)"
                        : isGolden
                          ? "var(--clear-text)"
                          : "var(--text-secondary)",
                    }}
                    title={`Select ${String(hour).padStart(2, "0")}:00 ${referenceTimezone} (${
                      matrixData?.workingCountPerHour[hour] ?? 0
                    }/${members.length} teammates in core hours)`}
                  >
                    <span className="font-mono-tabular text-[11px] font-semibold">
                      {String(hour).padStart(2, "0")}
                    </span>
                    <span className="text-[9px] opacity-80">
                      {isNow ? "NOW" : `${matrixData?.workingCountPerHour[hour] ?? 0}/${members.length}`}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Team Member Rows */}
            <div className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
              {members.map((member) => {
                const clock = matrixData?.rows.get(member.id);
                const weather = member.weather.current;
                const nextHoliday = member.holidays.upcoming[0];
                const isSevereNow =
                  weather &&
                  (weather.severity === "critical" || weather.severity === "warning");

                return (
                  <div
                    key={member.id}
                    className="grid items-center px-4 py-3 transition-colors"
                    style={{
                      gridTemplateColumns: "290px repeat(24, minmax(28px, 1fr))",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    {/* Member Info Cell */}
                    <button
                      type="button"
                      onClick={() => onSelectMember(member)}
                      className="pr-3 text-left group cursor-pointer focus-visible:outline-none"
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold text-white shrink-0 mt-0.5"
                          style={{ backgroundColor: member.avatarColor }}
                          aria-hidden="true"
                        >
                          {member.name
                            .split(" ")
                            .map((p) => p[0])
                            .slice(0, 2)
                            .join("")
                            .toUpperCase()}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold truncate group-hover:underline">
                              {member.name}
                            </span>
                            <span className="font-mono-tabular text-xs font-semibold shrink-0">
                              {clock?.currentFormatted ?? "—"}
                            </span>
                          </div>

                          <div
                            className="flex items-center justify-between gap-1 text-xs mt-0.5"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            <span className="truncate">
                              {member.city}, {member.countryCode}
                            </span>
                            <span className="font-mono-tabular text-[11px] shrink-0">
                              UTC{clock?.offset ?? ""}
                            </span>
                          </div>

                          {/* Live Weather + Holiday Status Chips */}
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {weather ? (
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                                  isSevereNow
                                    ? severityBadgeClass(weather.severity)
                                    : ""
                                }`}
                                style={
                                  !isSevereNow
                                    ? {
                                        backgroundColor: "var(--bg-subtle)",
                                        color: "var(--text-secondary)",
                                      }
                                    : undefined
                                }
                                title={`${weather.conditionLabel} · Wind gusts ${Math.round(
                                  weather.windGustsKmh
                                )} km/h (${member.weather.status})`}
                              >
                                <WeatherIcon iconKey={weather.iconKey} className="w-3 h-3" />
                                <span className="tabular-nums">
                                  {Math.round(weather.temperatureC)}°C
                                </span>
                                {isSevereNow ? (
                                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                ) : null}
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                                style={{
                                  backgroundColor: "var(--bg-subtle)",
                                  color: "var(--text-muted)",
                                }}
                              >
                                Weather N/A
                              </span>
                            )}

                            {member.holidays.todayHoliday ? (
                              <span className="badge-critical inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium truncate max-w-[145px]">
                                <Calendar className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  Holiday: {member.holidays.todayHoliday.name}
                                </span>
                              </span>
                            ) : nextHoliday ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] truncate max-w-[145px]"
                                style={{
                                  backgroundColor: "var(--bg-subtle)",
                                  color: "var(--text-secondary)",
                                }}
                                title={`Next holiday: ${nextHoliday.name} on ${nextHoliday.date}`}
                              >
                                <Calendar className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {nextHoliday.date.slice(5)} · {nextHoliday.name}
                                </span>
                              </span>
                            ) : !member.holidays.supported ? (
                              <span
                                className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px]"
                                style={{
                                  backgroundColor: "var(--bg-subtle)",
                                  color: "var(--text-muted)",
                                }}
                              >
                                No holiday feed
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </button>

                    {/* 24 Hourly Timeline Cells */}
                    {clock
                      ? clock.hourCells.map((cell) => {
                          const isColSelected = activeHour === cell.refHour;
                          let bg = "var(--bg-subtle)";
                          let fg = "var(--text-muted)";

                          if (cell.isTodayHoliday) {
                            bg = "var(--critical-bg)";
                            fg = "var(--critical-text)";
                          } else if (cell.isWorking) {
                            bg = "var(--clear-bg)";
                            fg = "var(--clear-text)";
                          } else if (cell.isShoulder) {
                            bg = "var(--warning-bg)";
                            fg = "var(--warning-text)";
                          }

                          return (
                            <button
                              key={cell.refHour}
                              type="button"
                              onClick={() => setSelectedHour(cell.refHour)}
                              className="h-11 mx-[1px] rounded-md flex flex-col items-center justify-center transition-all cursor-pointer relative"
                              style={{
                                backgroundColor: bg,
                                color: fg,
                                outline: isColSelected
                                  ? "2px solid var(--accent)"
                                  : "none",
                                outlineOffset: "-1px",
                              }}
                              title={`${member.name} (${member.city}): ${formatHourCompact(
                                cell.localHour
                              )} on ${cell.localDate}${
                                cell.isTodayHoliday
                                  ? " — Public Holiday"
                                  : cell.isWorking
                                    ? " — Working hours"
                                    : cell.isShoulder
                                      ? " — Shoulder hour"
                                      : " — Off-hours"
                              }`}
                            >
                              <span className="font-mono-tabular text-[10px] font-semibold leading-none">
                                {cell.localHour}
                              </span>
                              <span className="mt-1 opacity-75">
                                {cell.localHour >= 6 && cell.localHour < 19 ? (
                                  <Sun className="w-2.5 h-2.5" aria-hidden="true" />
                                ) : (
                                  <Moon className="w-2.5 h-2.5" aria-hidden="true" />
                                )}
                              </span>
                            </button>
                          );
                        })
                      : Array.from({ length: 24 }, (_, i) => (
                          <div
                            key={i}
                            className="h-11 mx-[1px] rounded-md animate-pulse"
                            style={{ backgroundColor: "var(--bg-subtle)" }}
                          />
                        ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
