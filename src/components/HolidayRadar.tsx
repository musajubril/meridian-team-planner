"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Calendar, Globe2 } from "lucide-react";
import type { OverviewPayload } from "@/lib/types";

interface HolidayRadarProps {
  holidays: OverviewPayload["upcomingHolidays"];
  onCheckDate: (date: string) => void;
}

function daysUntil(dateIso: string): number {
  const target = Date.parse(`${dateIso}T00:00:00Z`);
  const now = new Date();
  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  return Math.round((target - todayUtc) / (24 * 60 * 60 * 1000));
}

export function HolidayRadar({ holidays, onCheckDate }: HolidayRadarProps) {
  const [countryFilter, setCountryFilter] = useState<string>("ALL");
  const [onlyClashing, setOnlyClashing] = useState(false);

  const countries = useMemo(
    () => Array.from(new Set(holidays.map((h) => h.countryCode))).sort(),
    [holidays]
  );

  const filtered = useMemo(() => {
    return holidays.filter((h) => {
      if (countryFilter !== "ALL" && h.countryCode !== countryFilter) return false;
      if (onlyClashing && h.clashingMeetings.length === 0) return false;
      return true;
    });
  }, [holidays, countryFilter, onlyClashing]);

  return (
    <section aria-label="90-Day Distributed Holiday Radar" className="space-y-4">
      <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Globe2 className="w-4 h-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold">
              90-Day Public Holiday Radar ({filtered.length})
            </h2>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Synced from Nager.Date with ISO 3166-2 regional subdivision filtering and
              7-day server-side caching.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter holidays by country"
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="meridian-select !w-auto text-xs font-mono-tabular py-1.5"
          >
            <option value="ALL">All countries ({countries.length})</option>
            {countries.map((cc) => (
              <option key={cc} value={cc}>
                {cc}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={onlyClashing}
              onChange={(e) => setOnlyClashing(e.target.checked)}
              className="w-4 h-4"
            />
            <span>Meeting clashes only</span>
          </label>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="surface-card p-10 text-center">
          <Calendar className="w-7 h-7 mx-auto mb-2 opacity-60" aria-hidden="true" />
          <p className="text-sm font-medium">No matching public holidays in the next 90 days.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filtered.map((item) => {
            const delta = daysUntil(item.date);
            const hasClash = item.clashingMeetings.length > 0;
            const countdown =
              delta <= 0
                ? "Today"
                : delta === 1
                  ? "Tomorrow"
                  : `In ${delta} days`;

            return (
              <article
                key={`${item.date}-${item.countryCode}-${item.name}`}
                className="surface-card p-4 flex flex-col justify-between gap-3"
                style={
                  hasClash
                    ? { borderColor: "var(--critical-border)" }
                    : undefined
                }
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-xs font-semibold">
                      {item.date}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        delta <= 7 ? "badge-warning" : "surface-subtle"
                      }`}
                    >
                      {countdown}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold leading-snug">
                      {item.name}
                    </h3>
                    {item.localName !== item.name ? (
                      <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                        {item.localName}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="surface-subtle rounded-md px-2 py-0.5 font-mono-tabular font-semibold">
                      {item.countryCode}
                    </span>
                    <span
                      className="rounded-md px-2 py-0.5"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {item.global ? "National" : "Regional"}
                    </span>
                  </div>

                  {/* Affected Teammates */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {item.affectedMembers.map((m) => (
                      <span
                        key={m.id}
                        className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: m.avatarColor }}
                          aria-hidden="true"
                        />
                        <span>
                          {m.name} ({m.city})
                        </span>
                      </span>
                    ))}
                  </div>

                  {hasClash ? (
                    <div className="badge-critical rounded-lg p-2.5 text-xs space-y-1">
                      <div className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Clashes with scheduled meeting:</span>
                      </div>
                      {item.clashingMeetings.map((cm) => (
                        <div key={cm.id} className="font-mono-tabular text-[11px]">
                          {cm.title} ({cm.scheduledTime} {cm.hostTimezone})
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => onCheckDate(item.date)}
                  className="text-xs font-semibold text-left cursor-pointer pt-1"
                  style={{ color: "var(--accent)" }}
                >
                  Test meeting on this date →
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
