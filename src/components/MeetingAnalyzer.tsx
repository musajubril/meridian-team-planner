"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CalendarCheck,
  CalendarX2,
  CheckCircle2,
  Clock,
  CloudLightning,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import type {
  EnrichedTeamMember,
  MeetingAnalysisReport,
  ScheduledMeeting,
} from "@/lib/types";
import { WeatherIcon, severityBadgeClass, severityLabel } from "./WeatherIcon";

interface MeetingAnalyzerProps {
  members: EnrichedTeamMember[];
  meetings: Array<{
    meeting: ScheduledMeeting;
    analysis: MeetingAnalysisReport;
  }>;
  draftSlot: {
    date: string;
    time: string;
    hostTimezone: string;
  };
  onMeetingCreated: () => Promise<void>;
  onMeetingDeleted: (id: string) => Promise<void>;
}

const HOST_TIMEZONES = [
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

export function MeetingAnalyzer({
  members,
  meetings,
  draftSlot,
  onMeetingCreated,
  onMeetingDeleted,
}: MeetingAnalyzerProps) {
  const titleId = useId();
  const titleErrorId = useId();
  const dateId = useId();
  const timeId = useId();
  const tzId = useId();
  const durationId = useId();
  const notesId = useId();

  const [title, setTitle] = useState("Global Engineering Sync");
  const [notes, setNotes] = useState("");
  const [scheduledDate, setScheduledDate] = useState(draftSlot.date);
  const [scheduledTime, setScheduledTime] = useState(draftSlot.time);
  const [hostTimezone, setHostTimezone] = useState(draftSlot.hostTimezone);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [selectedIdsRaw, setSelectedIdsRaw] = useState<string[] | null>(null);

  // Derive valid selected attendee IDs directly from props without effect synchronization
  const selectedIds = useMemo(() => {
    if (selectedIdsRaw === null) return members.map((m) => m.id);
    const validSet = new Set(members.map((m) => m.id));
    return selectedIdsRaw.filter((id) => validSet.has(id));
  }, [selectedIdsRaw, members]);

  const setSelectedIds = useCallback(
    (updater: string[] | ((prev: string[]) => string[])) => {
      setSelectedIdsRaw((prev) => {
        const current = prev === null ? members.map((m) => m.id) : prev;
        return typeof updater === "function" ? updater(current) : updater;
      });
    },
    [members]
  );

  const [analysis, setAnalysis] = useState<MeetingAnalysisReport | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const timezoneOptions = useMemo(() => {
    const set = new Set<string>(HOST_TIMEZONES);
    set.add(hostTimezone);
    for (const m of members) set.add(m.timezone);
    return Array.from(set).sort();
  }, [hostTimezone, members]);

  const runAnalysis = useCallback(
    async (overrides?: {
      date?: string;
      time?: string;
      tz?: string;
      attendees?: string[];
      meetingTitle?: string;
      duration?: number;
    }) => {
      if (members.length === 0) return;
      const targetAttendees = overrides?.attendees ?? selectedIds;
      if (targetAttendees.length === 0) {
        setErrorMsg("Select at least one team member to analyze.");
        return;
      }

      setAnalyzing(true);
      setErrorMsg(null);
      setSaveSuccess(null);

      try {
        const res = await fetch("/api/meetings/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: (overrides?.meetingTitle ?? title).trim() || "Team Sync",
            scheduledDate: overrides?.date ?? scheduledDate,
            scheduledTime: overrides?.time ?? scheduledTime,
            hostTimezone: overrides?.tz ?? hostTimezone,
            durationMinutes: overrides?.duration ?? durationMinutes,
            attendeeIds: targetAttendees,
            includeAlternatives: true,
          }),
        });

        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload.error || "Failed to analyze meeting conflicts");
        }
        setAnalysis(payload.analysis as MeetingAnalysisReport);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to run conflict analysis"
        );
      } finally {
        setAnalyzing(false);
      }
    },
    [
      members.length,
      selectedIds,
      title,
      scheduledDate,
      scheduledTime,
      hostTimezone,
      durationMinutes,
    ]
  );

  // Auto-run initial analysis asynchronously on mount for the initial draft slot
  useEffect(() => {
    if (members.length === 0) return;
    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch("/api/meetings/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            title: "Global Engineering Sync",
            scheduledDate: draftSlot.date,
            scheduledTime: draftSlot.time,
            hostTimezone: draftSlot.hostTimezone,
            durationMinutes: 60,
            attendeeIds: members.map((m) => m.id),
            includeAlternatives: true,
          }),
        });
        if (!res.ok) return;
        const payload = await res.json();
        setAnalysis(payload.analysis as MeetingAnalysisReport);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    })();

    return () => controller.abort();
  }, [draftSlot.date, draftSlot.time, draftSlot.hostTimezone, members]);

  const handleSaveMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg("Enter a meeting title before scheduling.");
      return;
    }
    if (selectedIds.length === 0) {
      setErrorMsg("Select at least one attendee.");
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setSaveSuccess(null);

    try {
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          notes: notes.trim(),
          scheduledDate,
          scheduledTime,
          hostTimezone,
          durationMinutes,
          attendeeIds: selectedIds,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || "Could not save meeting");
      }
      setAnalysis(payload.analysis as MeetingAnalysisReport);
      setSaveSuccess(`Scheduled "${title.trim()}" and saved conflict snapshot.`);
      setNotes("");
      await onMeetingCreated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to schedule meeting");
    } finally {
      setSaving(false);
    }
  };

  const toggleAttendee = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Next upcoming holiday across team for 1-click portfolio demo
  const nextTeamHolidayDate = useMemo(() => {
    const dates = members
      .flatMap((m) => m.holidays.upcoming.map((h) => h.date))
      .sort();
    return dates[0] ?? "2026-12-25";
  }, [members]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Meeting Planner Form */}
        <form
          onSubmit={handleSaveMeeting}
          className="xl:col-span-5 surface-card p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight">
                Schedule &amp; Clash Detector
              </h2>
              <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                Checks local national/regional holidays, severe weather, DST transitions,
                and core working hours via server-side API proxies.
              </p>
            </div>
          </div>

          {/* 1-Click Scenario Presets for Rapid Exploration */}
          <div
            className="rounded-xl p-3 space-y-2"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Quick Clash Scenarios
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setScheduledDate(nextTeamHolidayDate);
                  setScheduledTime("14:00");
                  setHostTimezone("UTC");
                  void runAnalysis({
                    date: nextTeamHolidayDate,
                    time: "14:00",
                    tz: "UTC",
                  });
                }}
                className="btn-secondary text-xs px-2.5 py-1 cursor-pointer"
              >
                Holiday clash ({nextTeamHolidayDate})
              </button>
              <button
                type="button"
                onClick={() => {
                  setScheduledDate("2026-12-31");
                  setScheduledTime("20:00");
                  setHostTimezone("UTC");
                  void runAnalysis({
                    date: "2026-12-31",
                    time: "20:00",
                    tz: "UTC",
                  });
                }}
                className="btn-secondary text-xs px-2.5 py-1 cursor-pointer"
                title="20:00 UTC on Dec 31 is already Jan 1 New Year's Day in Tokyo!"
              >
                Cross-midnight NYE → Tokyo
              </button>
              <button
                type="button"
                onClick={() => {
                  setScheduledDate("2027-03-14");
                  setScheduledTime("02:30");
                  setHostTimezone("America/New_York");
                  void runAnalysis({
                    date: "2027-03-14",
                    time: "02:30",
                    tz: "America/New_York",
                  });
                }}
                className="btn-secondary text-xs px-2.5 py-1 cursor-pointer"
                title="Tests Temporal.ZonedDateTime disambiguation: 'reject' on US Spring Forward skipped hour"
              >
                DST skipped hour
              </button>
            </div>
          </div>

          <div>
            <label htmlFor={titleId} className="block text-xs font-semibold mb-1">
              Meeting Title
            </label>
            <span className="meridian-field-hint">
              Short descriptive title (e.g. Sprint Planning, Incident Postmortem).
            </span>
            <input
              id={titleId}
              type="text"
              required
              minLength={2}
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              data-error={titleErrorId}
              className="meridian-input"
              placeholder="Global Architecture Review"
            />
            <div id={titleErrorId} className="meridian-error-msg">
              <span role="img" aria-label="Error">
                !
              </span>{" "}
              Enter a meeting title with at least 2 characters.
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={dateId} className="block text-xs font-semibold mb-1">
                Date
              </label>
              <input
                id={dateId}
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="meridian-input font-mono-tabular"
              />
            </div>
            <div>
              <label htmlFor={timeId} className="block text-xs font-semibold mb-1">
                Start Time
              </label>
              <input
                id={timeId}
                type="time"
                required
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="meridian-input font-mono-tabular"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor={tzId} className="block text-xs font-semibold mb-1">
                Host IANA Timezone
              </label>
              <select
                id={tzId}
                value={hostTimezone}
                onChange={(e) => setHostTimezone(e.target.value)}
                className="meridian-select font-mono-tabular text-xs"
              >
                {timezoneOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={durationId} className="block text-xs font-semibold mb-1">
                Duration
              </label>
              <select
                id={durationId}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="meridian-select text-xs"
              >
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
                <option value={90}>90 min</option>
                <option value={120}>2 hours</option>
              </select>
            </div>
          </div>

          {/* Attendee Selector */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                Attendees ({selectedIds.length}/{members.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.length === members.length
                      ? []
                      : members.map((m) => m.id)
                  )
                }
                className="text-xs font-medium cursor-pointer"
                style={{ color: "var(--accent)" }}
              >
                {selectedIds.length === members.length ? "Clear all" : "Select all"}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => {
                const active = selectedIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleAttendee(m.id)}
                    aria-pressed={active}
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? "var(--accent-soft)"
                        : "var(--bg-subtle)",
                      color: active ? "var(--accent)" : "var(--text-secondary)",
                      border: `1px solid ${
                        active ? "var(--accent)" : "var(--border-subtle)"
                      }`,
                    }}
                  >
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: m.avatarColor }}
                      aria-hidden="true"
                    />
                    <span>{m.name.split(" ")[0]}</span>
                    <span className="opacity-70">{m.countryCode}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor={notesId} className="block text-xs font-semibold mb-1">
              Agenda / Notes (Optional)
            </label>
            <textarea
              id={notesId}
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="meridian-textarea text-xs"
              placeholder="Key decisions or pre-read links..."
            />
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="badge-critical rounded-xl px-3 py-2 text-xs font-medium flex items-center gap-2"
            >
              <AlertOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {saveSuccess ? (
            <div
              role="status"
              className="badge-clear rounded-xl px-3 py-2 text-xs font-medium flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{saveSuccess}</span>
            </div>
          ) : null}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={analyzing || members.length === 0}
              onClick={() => void runAnalysis()}
              className="btn-secondary flex-1 py-2.5 px-3 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {analyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Analyze Clashes</span>
            </button>
            <button
              type="submit"
              disabled={saving || members.length === 0}
              className="btn-primary flex-1 py-2.5 px-3 text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Schedule Meeting</span>
            </button>
          </div>
        </form>

        {/* Right: Real-Time Conflict & Readiness Report */}
        <div className="xl:col-span-7 space-y-4">
          {analyzing && !analysis ? (
            <div className="surface-card p-8 flex flex-col items-center justify-center gap-3 text-sm">
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: "var(--accent)" }} />
              <p style={{ color: "var(--text-secondary)" }}>
                Evaluating local holidays, severe weather, and time zones...
              </p>
            </div>
          ) : analysis ? (
            <>
              {/* Readiness Summary Header */}
              <div className="surface-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${severityBadgeClass(
                          analysis.overallSeverity
                        )}`}
                      >
                        {analysis.overallSeverity === "clear" ? (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {severityLabel(analysis.overallSeverity)}
                      </span>
                      <span className="font-mono-tabular text-xs" style={{ color: "var(--text-muted)" }}>
                        {analysis.scheduledDate} · {analysis.scheduledTime} {analysis.hostTimezone}
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold mt-1.5">{analysis.title}</h3>
                  </div>

                  <div className="text-right">
                    <div
                      className="text-[11px] uppercase tracking-wider font-semibold"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Readiness Score
                    </div>
                    <div className="font-mono-tabular text-2xl font-bold leading-tight">
                      {analysis.readinessScore}
                      <span className="text-xs font-normal opacity-60">/100</span>
                    </div>
                  </div>
                </div>

                {/* KPI Mini-Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div
                    className={`rounded-xl p-3 ${
                      analysis.summary.holidayConflicts > 0
                        ? "badge-critical"
                        : "surface-subtle"
                    }`}
                  >
                    <div className="text-[11px] font-medium opacity-80">Holiday Clashes</div>
                    <div className="font-mono-tabular text-lg font-bold mt-0.5">
                      {analysis.summary.holidayConflicts}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl p-3 ${
                      analysis.summary.severeWeatherConflicts > 0
                        ? "badge-warning"
                        : "surface-subtle"
                    }`}
                  >
                    <div className="text-[11px] font-medium opacity-80">Severe Weather</div>
                    <div className="font-mono-tabular text-lg font-bold mt-0.5">
                      {analysis.summary.severeWeatherConflicts}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl p-3 ${
                      analysis.summary.offHoursConflicts > 0
                        ? "badge-advisory"
                        : "surface-subtle"
                    }`}
                  >
                    <div className="text-[11px] font-medium opacity-80">Off-Hours</div>
                    <div className="font-mono-tabular text-lg font-bold mt-0.5">
                      {analysis.summary.offHoursConflicts}
                    </div>
                  </div>
                  <div className="rounded-xl p-3 badge-clear">
                    <div className="text-[11px] font-medium opacity-80">Clear Attendees</div>
                    <div className="font-mono-tabular text-lg font-bold mt-0.5">
                      {analysis.summary.clearAttendees}/{analysis.summary.totalAttendees}
                    </div>
                  </div>
                </div>

                {/* DST Transition Alert */}
                {analysis.dstTransitionWarning ? (
                  <div className="badge-warning rounded-xl p-3 text-xs flex items-start gap-2.5">
                    <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <strong className="font-semibold block">
                        Daylight Saving Time Transition Detected (Temporal API)
                      </strong>
                      <span>{analysis.dstTransitionWarning}</span>
                    </div>
                  </div>
                ) : null}

                {/* Upstream Degraded / Stale Cache Warning */}
                {analysis.degradedWarnings.length > 0 ? (
                  <div className="badge-advisory rounded-xl p-3 text-xs space-y-1">
                    <strong className="font-semibold block">
                      Graceful Degradation Notice
                    </strong>
                    {analysis.degradedWarnings.map((w) => (
                      <p key={w}>{w}</p>
                    ))}
                  </div>
                ) : null}

                {/* Per-Attendee Breakdown */}
                <div className="space-y-2">
                  <h4
                    className="text-xs font-semibold uppercase tracking-wider"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Attendee Local Impact
                  </h4>
                  <div className="space-y-2">
                    {analysis.members.map((rep) => {
                      const shiftedDay = rep.localDate !== analysis.scheduledDate;
                      return (
                        <div
                          key={rep.memberId}
                          className="rounded-xl p-3.5 transition-colors"
                          style={{
                            backgroundColor: "var(--bg-subtle)",
                            border: "1px solid var(--border-subtle)",
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span
                                className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                                style={{ backgroundColor: rep.avatarColor }}
                                aria-hidden="true"
                              >
                                {rep.memberName
                                  .split(" ")
                                  .map((p) => p[0])
                                  .slice(0, 2)
                                  .join("")
                                  .toUpperCase()}
                              </span>
                              <div>
                                <div className="text-sm font-semibold leading-tight">
                                  {rep.memberName}{" "}
                                  <span
                                    className="font-normal text-xs"
                                    style={{ color: "var(--text-secondary)" }}
                                  >
                                    · {rep.city}, {rep.countryCode}
                                  </span>
                                </div>
                                <div
                                  className="text-xs font-mono-tabular mt-0.5 flex items-center gap-2"
                                  style={{ color: "var(--text-secondary)" }}
                                >
                                  <span>{rep.localDateTimeFormatted}</span>
                                  <span>(UTC{rep.utcOffset})</span>
                                  {shiftedDay ? (
                                    <span className="badge-advisory rounded px-1.5 py-0 text-[10px] font-sans font-semibold">
                                      Local date: {rep.localDate}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              {rep.weatherClash ? (
                                <span
                                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-mono-tabular"
                                  style={{
                                    backgroundColor: "var(--bg-surface)",
                                    border: "1px solid var(--border-subtle)",
                                  }}
                                >
                                  <WeatherIcon
                                    iconKey={rep.weatherClash.iconKey}
                                    className="w-3.5 h-3.5"
                                  />
                                  <span>{Math.round(rep.weatherClash.temperatureC)}°C</span>
                                </span>
                              ) : null}
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${severityBadgeClass(
                                  rep.overallSeverity
                                )}`}
                              >
                                {severityLabel(rep.overallSeverity)}
                              </span>
                            </div>
                          </div>

                          {rep.issues.length > 0 ? (
                            <ul className="mt-2.5 space-y-1.5">
                              {rep.issues.map((issue, idx) => (
                                <li
                                  key={`${rep.memberId}-${issue.type}-${idx}`}
                                  className={`rounded-lg px-2.5 py-1.5 text-xs flex items-start gap-2 ${severityBadgeClass(
                                    issue.severity
                                  )}`}
                                >
                                  {issue.type === "holiday" ? (
                                    <CalendarX2
                                      className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                      aria-hidden="true"
                                    />
                                  ) : issue.type === "weather" ? (
                                    <CloudLightning
                                      className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Clock
                                      className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <div>
                                    <span className="font-semibold">{issue.title}: </span>
                                    <span>{issue.detail}</span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div
                              className="mt-2 text-xs flex flex-wrap items-center gap-x-3 gap-y-1"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              <span>Within core hours ({rep.workHoursLabel})</span>
                              {rep.weatherCoverageNote ? (
                                <span>· {rep.weatherCoverageNote}</span>
                              ) : null}
                              {rep.holidayCoverageNote ? (
                                <span>· {rep.holidayCoverageNote}</span>
                              ) : null}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Smart Conflict-Free Alternative Slot Suggestions */}
                {analysis.alternatives.length > 0 ? (
                  <div
                    className="pt-3 space-y-2.5"
                    style={{ borderTop: "1px solid var(--border-subtle)" }}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Sparkles
                        className="w-4 h-4"
                        style={{ color: "var(--accent)" }}
                        aria-hidden="true"
                      />
                      <span>Recommended Conflict-Free Alternative Slots</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {analysis.alternatives.map((alt) => (
                        <button
                          key={alt.startUtc}
                          type="button"
                          onClick={() => {
                            setScheduledDate(alt.date);
                            setScheduledTime(alt.time);
                            void runAnalysis({
                              date: alt.date,
                              time: alt.time,
                              tz: alt.hostTimezone,
                            });
                          }}
                          className="text-left rounded-xl p-3 transition-all cursor-pointer hover:brightness-95"
                          style={{
                            backgroundColor: "var(--bg-subtle)",
                            border: "1px solid var(--border-strong)",
                          }}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold font-mono-tabular">
                              {alt.date} · {alt.time}
                            </span>
                            <span className="badge-clear rounded-full px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold">
                              {alt.score}/100
                            </span>
                          </div>
                          <div
                            className="text-[11px] mt-1"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {alt.summary}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>

      {/* Persisted Scheduled Meetings List */}
      <section aria-label="Scheduled Meetings" className="surface-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarCheck
              className="w-4 h-4"
              style={{ color: "var(--accent)" }}
              aria-hidden="true"
            />
            <h3 className="text-base font-semibold">
              Scheduled Team Meetings ({meetings.length})
            </h3>
          </div>
          <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
            Re-evaluated live against cached holidays &amp; forecasts
          </span>
        </div>

        {meetings.length === 0 ? (
          <p className="text-sm py-4 text-center" style={{ color: "var(--text-secondary)" }}>
            No meetings scheduled yet. Use the planner above to run a clash check and save
            a meeting.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {meetings.map(({ meeting, analysis: liveAnalysis }) => (
              <div
                key={meeting.id}
                className="rounded-xl p-4 flex flex-col justify-between gap-3"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-semibold">{meeting.title}</h4>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${severityBadgeClass(
                        liveAnalysis.overallSeverity
                      )}`}
                    >
                      {severityLabel(liveAnalysis.overallSeverity)}
                    </span>
                  </div>
                  <div
                    className="text-xs font-mono-tabular"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {meeting.scheduledDate} at {meeting.scheduledTime} ({meeting.hostTimezone})
                    · {meeting.durationMinutes}m
                  </div>
                  {meeting.notes ? (
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      {meeting.notes}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                    {liveAnalysis.summary.holidayConflicts > 0 ? (
                      <span className="badge-critical rounded-md px-2 py-0.5 font-medium">
                        {liveAnalysis.summary.holidayConflicts} holiday clash
                        {liveAnalysis.summary.holidayConflicts > 1 ? "es" : ""}
                      </span>
                    ) : null}
                    {liveAnalysis.summary.severeWeatherConflicts > 0 ? (
                      <span className="badge-warning rounded-md px-2 py-0.5 font-medium">
                        {liveAnalysis.summary.severeWeatherConflicts} weather alert
                        {liveAnalysis.summary.severeWeatherConflicts > 1 ? "s" : ""}
                      </span>
                    ) : null}
                    {liveAnalysis.summary.holidayConflicts === 0 &&
                    liveAnalysis.summary.severeWeatherConflicts === 0 ? (
                      <span className="badge-clear rounded-md px-2 py-0.5 font-medium">
                        No holiday or severe weather clashes
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: "var(--border-subtle)" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setTitle(meeting.title);
                      setScheduledDate(meeting.scheduledDate);
                      setScheduledTime(meeting.scheduledTime);
                      setHostTimezone(meeting.hostTimezone);
                      setDurationMinutes(meeting.durationMinutes);
                      setSelectedIds(meeting.attendeeIds);
                      void runAnalysis({
                        meetingTitle: meeting.title,
                        date: meeting.scheduledDate,
                        time: meeting.scheduledTime,
                        tz: meeting.hostTimezone,
                        duration: meeting.durationMinutes,
                        attendees: meeting.attendeeIds,
                      });
                    }}
                    className="text-xs font-semibold cursor-pointer"
                    style={{ color: "var(--accent)" }}
                  >
                    Inspect breakdown &amp; alternatives →
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === meeting.id}
                    onClick={async () => {
                      setDeletingId(meeting.id);
                      try {
                        await onMeetingDeleted(meeting.id);
                      } finally {
                        setDeletingId(null);
                      }
                    }}
                    aria-label={`Delete meeting ${meeting.title}`}
                    className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md cursor-pointer"
                    style={{ color: "var(--critical-text)" }}
                  >
                    {deletingId === meeting.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
