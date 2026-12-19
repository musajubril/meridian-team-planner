import type { ScheduledMeeting, TeamMember } from "@/lib/types";

const BASE_TIMESTAMP = "2026-01-15T09:00:00.000Z";

export const SEED_TEAM_MEMBERS: TeamMember[] = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    name: "Tunde Adeyemi",
    role: "Staff Backend Engineer",
    city: "Lagos",
    displayLocation: "Lagos, Nigeria",
    country: "Nigeria",
    countryCode: "NG",
    regionCode: "NG-LA",
    latitude: 6.5244,
    longitude: 3.3792,
    timezone: "Africa/Lagos",
    workStartHour: 9,
    workEndHour: 17,
    avatarColor: "#0f766e",
    createdAt: BASE_TIMESTAMP,
    updatedAt: BASE_TIMESTAMP,
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    name: "Clara Vance",
    role: "Engineering Manager",
    city: "London",
    displayLocation: "London, United Kingdom",
    country: "United Kingdom",
    countryCode: "GB",
    regionCode: "GB-ENG",
    latitude: 51.5074,
    longitude: -0.1278,
    timezone: "Europe/London",
    workStartHour: 9,
    workEndHour: 17,
    avatarColor: "#4f46e5",
    createdAt: BASE_TIMESTAMP,
    updatedAt: BASE_TIMESTAMP,
  },
  {
    id: "11111111-1111-4111-8111-111111111103",
    name: "Kenji Takahashi",
    role: "Principal Systems Architect",
    city: "Tokyo",
    displayLocation: "Tokyo, Japan",
    country: "Japan",
    countryCode: "JP",
    regionCode: "JP-13",
    latitude: 35.6762,
    longitude: 139.6503,
    timezone: "Asia/Tokyo",
    workStartHour: 9,
    workEndHour: 18,
    avatarColor: "#be123c",
    createdAt: BASE_TIMESTAMP,
    updatedAt: BASE_TIMESTAMP,
  },
  {
    id: "11111111-1111-4111-8111-111111111104",
    name: "Maya Chen",
    role: "Senior Product Designer",
    city: "San Francisco",
    displayLocation: "San Francisco, United States",
    country: "United States",
    countryCode: "US",
    regionCode: "US-CA",
    latitude: 37.7749,
    longitude: -122.4194,
    timezone: "America/Los_Angeles",
    workStartHour: 9,
    workEndHour: 17,
    avatarColor: "#c2410c",
    createdAt: BASE_TIMESTAMP,
    updatedAt: BASE_TIMESTAMP,
  },
  {
    id: "11111111-1111-4111-8111-111111111105",
    name: "Lucas Ferreira",
    role: "Staff Frontend Engineer",
    city: "São Paulo",
    displayLocation: "São Paulo, Brazil",
    country: "Brazil",
    countryCode: "BR",
    regionCode: "BR-SP",
    latitude: -23.5505,
    longitude: -46.6333,
    timezone: "America/Sao_Paulo",
    workStartHour: 9,
    workEndHour: 18,
    avatarColor: "#1d4ed8",
    createdAt: BASE_TIMESTAMP,
    updatedAt: BASE_TIMESTAMP,
  },
  {
    id: "11111111-1111-4111-8111-111111111106",
    name: "Elena Weber",
    role: "Lead SRE",
    city: "Berlin",
    displayLocation: "Berlin, Germany",
    country: "Germany",
    countryCode: "DE",
    regionCode: "DE-BE",
    latitude: 52.52,
    longitude: 13.405,
    timezone: "Europe/Berlin",
    workStartHour: 8,
    workEndHour: 17,
    avatarColor: "#6d28d9",
    createdAt: BASE_TIMESTAMP,
    updatedAt: BASE_TIMESTAMP,
  },
];

function formatDateIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function nextWeekdayDate(daysAhead: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return formatDateIso(d);
}

function nextMajorGlobalHolidayDate(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const candidates = [
    new Date(Date.UTC(year, 11, 25)), // Dec 25
    new Date(Date.UTC(year + 1, 0, 1)), // Jan 1
    new Date(Date.UTC(year, 4, 1)), // May 1
    new Date(Date.UTC(year + 1, 4, 1)), // Next May 1
  ]
    .filter((d) => d.getTime() >= now.getTime() - 24 * 60 * 60 * 1000)
    .sort((a, b) => a.getTime() - b.getTime());

  return formatDateIso(candidates[0] ?? new Date(Date.UTC(year + 1, 0, 1)));
}

export function buildSeedMeetings(): ScheduledMeeting[] {
  const syncDate = nextWeekdayDate(3);
  const holidayDate = nextMajorGlobalHolidayDate();
  const nowIso = new Date().toISOString();

  return [
    {
      id: "22222222-2222-4222-8222-222222222201",
      title: "Platform Architecture Sync",
      notes: "Review multi-region failover checklist and Q1 capacity targets.",
      scheduledDate: syncDate,
      scheduledTime: "15:00",
      hostTimezone: "Europe/London",
      startUtc: `${syncDate}T15:00:00Z`,
      durationMinutes: 60,
      attendeeIds: [
        SEED_TEAM_MEMBERS[0].id,
        SEED_TEAM_MEMBERS[1].id,
        SEED_TEAM_MEMBERS[3].id,
        SEED_TEAM_MEMBERS[4].id,
        SEED_TEAM_MEMBERS[5].id,
      ],
      lastSeverity: "clear",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "22222222-2222-4222-8222-222222222202",
      title: "Global Release Go/No-Go",
      notes: "Cross-region release sign-off — intentionally scheduled on an upcoming public holiday to demonstrate clash detection.",
      scheduledDate: holidayDate,
      scheduledTime: "14:00",
      hostTimezone: "UTC",
      startUtc: `${holidayDate}T14:00:00Z`,
      durationMinutes: 45,
      attendeeIds: SEED_TEAM_MEMBERS.map((m) => m.id),
      lastSeverity: "critical",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}
