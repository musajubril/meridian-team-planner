import type {
  ApiProviderName,
  CacheEntrySummary,
  ClashSeverity,
  ScheduledMeeting,
  TeamMember,
} from "@/lib/types";

export interface StoredCacheRecord {
  cacheKey: string;
  provider: ApiProviderName;
  payload: unknown;
  fetchedAt: string;
  expiresAt: string;
  staleUntil: string;
  hitCount: number;
}

export interface CreateTeamMemberInput {
  name: string;
  role: string;
  city: string;
  displayLocation: string;
  country: string;
  countryCode: string;
  regionCode: string | null;
  latitude: number;
  longitude: number;
  timezone: string;
  workStartHour: number;
  workEndHour: number;
  avatarColor: string;
}

export interface UpdateTeamMemberInput {
  name?: string;
  role?: string;
  workStartHour?: number;
  workEndHour?: number;
  avatarColor?: string;
}

export interface CreateMeetingInput {
  title: string;
  notes: string;
  scheduledDate: string;
  scheduledTime: string;
  hostTimezone: string;
  startUtc: string;
  durationMinutes: number;
  attendeeIds: string[];
  lastSeverity: ClashSeverity;
}

export interface CachePersistence {
  getCache(cacheKey: string): Promise<StoredCacheRecord | null>;
  setCache(record: StoredCacheRecord): Promise<void>;
  incrementCacheHit(cacheKey: string): Promise<void>;
  listCacheSummaries(): Promise<CacheEntrySummary[]>;
  purgeExpiredCache(): Promise<number>;
}

export interface DataRepository extends CachePersistence {
  readonly mode: "supabase" | "local";
  listMembers(): Promise<TeamMember[]>;
  getMemberById(id: string): Promise<TeamMember | null>;
  createMember(input: CreateTeamMemberInput): Promise<TeamMember>;
  updateMember(id: string, input: UpdateTeamMemberInput): Promise<TeamMember | null>;
  deleteMember(id: string): Promise<boolean>;

  listMeetings(): Promise<ScheduledMeeting[]>;
  getMeetingById(id: string): Promise<ScheduledMeeting | null>;
  createMeeting(input: CreateMeetingInput): Promise<ScheduledMeeting>;
  updateMeetingSeverity(id: string, severity: ClashSeverity): Promise<void>;
  deleteMeeting(id: string): Promise<boolean>;
}
