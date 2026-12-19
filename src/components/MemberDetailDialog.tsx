"use client";

import { useState } from "react";
import { Calendar, Clock, Loader2, MapPin, Trash2, Wind } from "lucide-react";
import type { EnrichedTeamMember } from "@/lib/types";
import { AccessibleDialog } from "./AccessibleDialog";
import { WeatherIcon, severityBadgeClass } from "./WeatherIcon";

interface MemberDetailDialogProps {
  member: EnrichedTeamMember | null;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onDeleted: (id: string) => Promise<void>;
}

export function MemberDetailDialog({
  member,
  onClose,
  onUpdated,
  onDeleted,
}: MemberDetailDialogProps) {
  const [workStart, setWorkStart] = useState(member?.workStartHour ?? 9);
  const [workEnd, setWorkEnd] = useState(member?.workEndHour ?? 17);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!member) {
    return (
      <AccessibleDialog open={false} onClose={onClose} title="Member Details">
        <div />
      </AccessibleDialog>
    );
  }

  const handleSaveHours = async () => {
    if (workEnd <= workStart) {
      setError("End hour must be later than start hour.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workStartHour: workStart, workEndHour: workEnd }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Failed to update working hours");
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AccessibleDialog
      open={Boolean(member)}
      onClose={onClose}
      title={member.name}
      subtitle={`${member.role} · ${member.displayLocation}`}
      wide
    >
      <div className="space-y-5">
        {/* Location & Working Hours Strip */}
        <div
          className="rounded-xl p-4 flex flex-wrap items-center justify-between gap-4"
          style={{
            backgroundColor: "var(--bg-subtle)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="space-y-1 text-xs">
            <div className="flex items-center gap-1.5 font-semibold">
              <MapPin className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
              <span>{member.timezone}</span>
              {member.regionCode ? (
                <span className="font-mono-tabular opacity-75">({member.regionCode})</span>
              ) : null}
            </div>
            <div className="font-mono-tabular" style={{ color: "var(--text-secondary)" }}>
              Coords: {member.latitude.toFixed(4)}, {member.longitude.toFixed(4)}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Clock className="w-3.5 h-3.5" style={{ color: "var(--text-muted)" }} />
            <select
              aria-label="Work start hour"
              value={workStart}
              onChange={(e) => setWorkStart(Number(e.target.value))}
              className="meridian-select !w-auto py-1 font-mono-tabular text-xs"
            >
              {Array.from({ length: 18 }, (_, i) => i + 5).map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </select>
            <span>–</span>
            <select
              aria-label="Work end hour"
              value={workEnd}
              onChange={(e) => setWorkEnd(Number(e.target.value))}
              className="meridian-select !w-auto py-1 font-mono-tabular text-xs"
            >
              {Array.from({ length: 17 }, (_, i) => i + 7).map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={
                saving ||
                (workStart === member.workStartHour && workEnd === member.workEndHour)
              }
              onClick={() => void handleSaveHours()}
              className="btn-primary px-3 py-1.5 text-xs cursor-pointer"
            >
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>

        {error ? (
          <p className="text-xs font-medium" style={{ color: "var(--critical-text)" }}>
            {error}
          </p>
        ) : null}

        {/* 7-Day Weather Forecast */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-secondary)" }}>
              7-Day Local Weather Outlook (Open-Meteo)
            </h2>
            <span className="font-mono-tabular text-[11px]" style={{ color: "var(--text-muted)" }}>
              Source: {member.weather.status}
            </span>
          </div>

          {member.weather.daily.length === 0 ? (
            <p className="text-xs surface-subtle rounded-xl p-3" style={{ color: "var(--text-secondary)" }}>
              {member.weather.note ?? "Weather forecast currently unavailable."}
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {member.weather.daily.map((day) => {
                const isAlert =
                  day.severity === "critical" || day.severity === "warning";
                return (
                  <div
                    key={day.date}
                    className={`rounded-xl p-2.5 text-center space-y-1.5 ${
                      isAlert ? severityBadgeClass(day.severity) : "surface-subtle"
                    }`}
                  >
                    <div className="font-mono-tabular text-[11px] font-semibold">
                      {day.date.slice(5)}
                    </div>
                    <div className="flex justify-center">
                      <WeatherIcon iconKey={day.iconKey} className="w-5 h-5" />
                    </div>
                    <div className="font-mono-tabular text-xs font-bold">
                      {Math.round(day.tempMaxC)}° / {Math.round(day.tempMinC)}°
                    </div>
                    <div className="text-[10px] leading-tight opacity-85 truncate" title={day.conditionLabel}>
                      {day.shortLabel}
                    </div>
                    <div className="flex items-center justify-center gap-1 text-[10px] font-mono-tabular opacity-75">
                      <Wind className="w-2.5 h-2.5" aria-hidden="true" />
                      <span>{Math.round(day.windGustsMaxKmh)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Upcoming Public Holidays */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-secondary)" }}>
              Upcoming Local Public Holidays (90 Days)
            </h2>
            <span className="font-mono-tabular text-[11px]" style={{ color: "var(--text-muted)" }}>
              Source: {member.holidays.status}
            </span>
          </div>

          {!member.holidays.supported ? (
            <p className="text-xs surface-subtle rounded-xl p-3" style={{ color: "var(--text-secondary)" }}>
              {member.holidays.note ?? `Holiday feed unavailable for ${member.countryCode}.`}
            </p>
          ) : member.holidays.upcoming.length === 0 ? (
            <p className="text-xs surface-subtle rounded-xl p-3" style={{ color: "var(--text-secondary)" }}>
              No public holidays scheduled in {member.city} within the next 90 days.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {member.holidays.upcoming.map((h) => (
                <li
                  key={`${h.date}-${h.name}`}
                  className="surface-subtle rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Calendar
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: "var(--accent)" }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <span className="font-semibold">{h.name}</span>
                      {h.localName !== h.name ? (
                        <span className="ml-1.5 opacity-75">({h.localName})</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] opacity-75">
                      {h.global ? "National" : "Regional"}
                    </span>
                    <span className="font-mono-tabular font-semibold">{h.date}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Footer Delete Action */}
        <div
          className="flex items-center justify-between pt-3"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <button
            type="button"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true);
              try {
                await onDeleted(member.id);
                onClose();
              } finally {
                setDeleting(false);
              }
            }}
            className="badge-critical rounded-lg px-3 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {deleting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Remove Team Member</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="btn-secondary px-4 py-2 text-xs cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </AccessibleDialog>
  );
}
