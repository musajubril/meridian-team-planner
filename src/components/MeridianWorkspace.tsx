"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  Clock,
  Compass,
  Database,
  Globe,
  RefreshCw,
  ShieldAlert,
  UserPlus,
} from "lucide-react";
import type { EnrichedTeamMember, OverviewPayload } from "@/lib/types";
import { AddMemberDialog } from "./AddMemberDialog";
import { FormValidationBridge } from "./FormValidationBridge";
import { HolidayRadar } from "./HolidayRadar";
import { MeetingAnalyzer } from "./MeetingAnalyzer";
import { MemberDetailDialog } from "./MemberDetailDialog";
import { SystemHealthDrawer } from "./SystemHealthDrawer";
import { ThemeToggle } from "./ThemeToggle";
import { TimezoneMatrix } from "./TimezoneMatrix";

type WorkspaceTab = "matrix" | "scheduler" | "holidays";

interface MeridianWorkspaceProps {
  initialOverview: OverviewPayload;
}

export function MeridianWorkspace({ initialOverview }: MeridianWorkspaceProps) {
  const [overview, setOverview] = useState<OverviewPayload>(initialOverview);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("matrix");
  const [referenceTimezone, setReferenceTimezone] = useState("UTC");
  const [refreshing, setRefreshing] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);

  const [draftSlot, setDraftSlot] = useState(() => {
    const firstMeeting = initialOverview.meetings[0]?.meeting;
    return {
      date: firstMeeting?.scheduledDate ?? initialOverview.generatedAt.slice(0, 10),
      time: firstMeeting?.scheduledTime ?? "14:00",
      hostTimezone: firstMeeting?.hostTimezone ?? "UTC",
    };
  });

  const refreshOverview = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/overview", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as OverviewPayload;
        setOverview(next);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleDeleteMember = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/members/${id}`, { method: "DELETE" });
      if (res.ok) {
        await refreshOverview();
      }
    },
    [refreshOverview]
  );

  const handleDeleteMeeting = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/meetings/${id}`, { method: "DELETE" });
      if (res.ok) {
        await refreshOverview();
      }
    },
    [refreshOverview]
  );

  const selectedMember: EnrichedTeamMember | null = useMemo(
    () => overview.members.find((m) => m.id === selectedMemberId) ?? null,
    [overview.members, selectedMemberId]
  );

  const kpis = useMemo(() => {
    const distinctTimezones = new Set(overview.members.map((m) => m.timezone)).size;
    const clashingMeetingsCount = overview.meetings.filter(
      (m) =>
        m.analysis.summary.holidayConflicts > 0 ||
        m.analysis.summary.severeWeatherConflicts > 0
    ).length;
    const severeWeatherCities = overview.members.filter(
      (m) =>
        m.weather.current &&
        (m.weather.current.severity === "critical" ||
          m.weather.current.severity === "warning")
    ).length;

    return {
      distinctTimezones,
      clashingMeetingsCount,
      severeWeatherCities,
      upcomingHolidaysCount: overview.upcomingHolidays.length,
    };
  }, [overview]);

  return (
    <div className="min-h-screen flex flex-col">
      <FormValidationBridge />

      {/* Top Navigation Header */}
      <header
        className="sticky top-0 z-20 backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg-surface) 88%, transparent)",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-fg)" }}
              aria-hidden="true"
            >
              <Compass className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight">Meridian</span>
                <span
                  className="hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-mono-tabular font-semibold"
                  style={{
                    backgroundColor: "var(--bg-subtle)",
                    color: "var(--text-secondary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <Database className="w-2.5 h-2.5" aria-hidden="true" />
                  {overview.storageMode === "supabase" ? "Supabase" : "Local Dev Store"}
                </span>
              </div>
              <p
                className="text-xs truncate hidden sm:block"
                style={{ color: "var(--text-secondary)" }}
              >
                Remote Team Holiday, Severe Weather &amp; Timezone Planner
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHealthOpen(true)}
              className="btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              title="Inspect live API proxy cache hit rates, TTLs, retries, and Nominatim rate limiter"
            >
              <Activity className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} aria-hidden="true" />
              <span className="hidden md:inline">API Health &amp; Cache</span>
            </button>

            <button
              type="button"
              onClick={() => void refreshOverview()}
              disabled={refreshing}
              className="btn-secondary w-9 h-9 inline-flex items-center justify-center cursor-pointer"
              aria-label="Refresh workspace data"
              title="Refresh workspace data"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>

            <ThemeToggle />

            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Teammate</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Degraded Upstream Fallback Notice */}
        {overview.degradedNotices.length > 0 ? (
          <div
            role="status"
            className="badge-warning rounded-2xl p-4 flex items-start gap-3 text-xs"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <strong className="font-semibold block">
                Upstream Resilience Mode Active
              </strong>
              {overview.degradedNotices.map((notice) => (
                <p key={notice}>{notice}</p>
              ))}
            </div>
          </div>
        ) : null}

        {/* Executive Overview KPI Cards */}
        <section
          aria-label="Team Readiness Summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3.5"
        >
          <div className="surface-card p-4">
            <div className="flex items-center justify-between">
              <span
                className="text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Distributed Footprint
              </span>
              <Globe className="w-4 h-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono-tabular text-2xl font-bold">
                {overview.members.length}
              </span>
              <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                members across {kpis.distinctTimezones} time zones
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("scheduler")}
            className="surface-card p-4 text-left cursor-pointer transition-colors hover:brightness-98"
            style={
              kpis.clashingMeetingsCount > 0
                ? { borderColor: "var(--critical-border)" }
                : undefined
            }
          >
            <div className="flex items-center justify-between">
              <span
                className="text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Meetings With Clashes
              </span>
              <ShieldAlert
                className="w-4 h-4"
                style={{
                  color:
                    kpis.clashingMeetingsCount > 0
                      ? "var(--critical-text)"
                      : "var(--clear-text)",
                }}
                aria-hidden="true"
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className="font-mono-tabular text-2xl font-bold"
                style={{
                  color:
                    kpis.clashingMeetingsCount > 0
                      ? "var(--critical-text)"
                      : "var(--text-primary)",
                }}
              >
                {kpis.clashingMeetingsCount}
              </span>
              <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                of {overview.meetings.length} scheduled
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("holidays")}
            className="surface-card p-4 text-left cursor-pointer transition-colors hover:brightness-98"
          >
            <div className="flex items-center justify-between">
              <span
                className="text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Holidays (Next 90d)
              </span>
              <CalendarDays
                className="w-4 h-4"
                style={{ color: "var(--accent)" }}
                aria-hidden="true"
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono-tabular text-2xl font-bold">
                {kpis.upcomingHolidaysCount}
              </span>
              <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                tracked via Nager.Date
              </span>
            </div>
          </button>

          <div className="surface-card p-4">
            <div className="flex items-center justify-between">
              <span
                className="text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Live Severe Weather
              </span>
              <AlertTriangle
                className="w-4 h-4"
                style={{
                  color:
                    kpis.severeWeatherCities > 0
                      ? "var(--warning-text)"
                      : "var(--clear-text)",
                }}
                aria-hidden="true"
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono-tabular text-2xl font-bold">
                {kpis.severeWeatherCities}
              </span>
              <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {kpis.severeWeatherCities === 1 ? "city" : "cities"} with alerts now
              </span>
            </div>
          </div>
        </section>

        {/* Primary View Tabs */}
        <div
          role="tablist"
          aria-label="Planner views"
          className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl"
          style={{
            backgroundColor: "var(--bg-subtle)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          {(
            [
              { id: "matrix", label: "Timezone Overlap Matrix", icon: Clock },
              {
                id: "scheduler",
                label: "Meeting Clash Analyzer",
                icon: ShieldAlert,
                badge:
                  kpis.clashingMeetingsCount > 0
                    ? String(kpis.clashingMeetingsCount)
                    : undefined,
              },
              {
                id: "holidays",
                label: "90-Day Holiday Radar",
                icon: CalendarDays,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className="px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
                style={{
                  backgroundColor: selected ? "var(--bg-surface)" : "transparent",
                  color: selected ? "var(--text-primary)" : "var(--text-secondary)",
                  boxShadow: selected
                    ? "0 1px 3px rgba(15, 23, 42, 0.08)"
                    : "none",
                }}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
                {"badge" in tab && tab.badge ? (
                  <span className="badge-critical rounded-full px-1.5 py-0 text-[10px] font-mono-tabular">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Active Tab View */}
        {activeTab === "matrix" ? (
          <TimezoneMatrix
            members={overview.members}
            referenceTimezone={referenceTimezone}
            onReferenceTimezoneChange={setReferenceTimezone}
            onSelectMember={(member) => setSelectedMemberId(member.id)}
            onScheduleAtHour={(date, time, hostTimezone) => {
              setDraftSlot({ date, time, hostTimezone });
              setActiveTab("scheduler");
            }}
          />
        ) : activeTab === "scheduler" ? (
          <MeetingAnalyzer
            key={`${draftSlot.date}-${draftSlot.time}-${draftSlot.hostTimezone}`}
            members={overview.members}
            meetings={overview.meetings}
            draftSlot={draftSlot}
            onMeetingCreated={refreshOverview}
            onMeetingDeleted={handleDeleteMeeting}
          />
        ) : (
          <HolidayRadar
            holidays={overview.upcomingHolidays}
            onCheckDate={(date) => {
              setDraftSlot((prev) => ({ ...prev, date }));
              setActiveTab("scheduler");
            }}
          />
        )}
      </main>

      {/* Subtle Technical Footer */}
      <footer
        className="mt-10 py-5 text-xs"
        style={{
          borderTop: "1px solid var(--border-subtle)",
          color: "var(--text-muted)",
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <p>
            Meridian proxies{" "}
            <span className="font-mono-tabular">Nominatim</span>,{" "}
            <span className="font-mono-tabular">Nager.Date</span>, and{" "}
            <span className="font-mono-tabular">Open-Meteo</span> exclusively via
            server-side Next.js Route Handlers with Zod schema validation &amp; multi-tier
            TTL caching.
          </p>
          <p className="font-mono-tabular">
            Updated {overview.generatedAt.slice(11, 19)} UTC
          </p>
        </div>
      </footer>

      {/* Native <dialog> Modals */}
      <AddMemberDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={refreshOverview}
      />

      <MemberDetailDialog
        key={selectedMember?.id ?? "none"}
        member={selectedMember}
        onClose={() => setSelectedMemberId(null)}
        onUpdated={refreshOverview}
        onDeleted={handleDeleteMember}
      />

      <SystemHealthDrawer open={healthOpen} onClose={() => setHealthOpen(false)} />
    </div>
  );
}
