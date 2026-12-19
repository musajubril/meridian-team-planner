import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  ApiProviderName,
  CacheEntrySummary,
  ClashSeverity,
  ScheduledMeeting,
  TeamMember,
} from "@/lib/types";
import type { Database, Json } from "./database.types";
import type {
  CreateMeetingInput,
  CreateTeamMemberInput,
  DataRepository,
  StoredCacheRecord,
  UpdateTeamMemberInput,
} from "./types";

type TeamMemberRow = Database["public"]["Tables"]["team_members"]["Row"];
type ScheduledMeetingRow = Database["public"]["Tables"]["scheduled_meetings"]["Row"];
type ApiCacheRow = Database["public"]["Tables"]["api_cache"]["Row"];

function mapMember(row: TeamMemberRow): TeamMember {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    city: row.city,
    displayLocation: row.display_location,
    country: row.country,
    countryCode: row.country_code.trim().toUpperCase(),
    regionCode: row.region_code,
    latitude: row.latitude,
    longitude: row.longitude,
    timezone: row.timezone,
    workStartHour: row.work_start_hour,
    workEndHour: row.work_end_hour,
    avatarColor: row.avatar_color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMeeting(row: ScheduledMeetingRow): ScheduledMeeting {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    scheduledDate: row.scheduled_date,
    scheduledTime: row.scheduled_time,
    hostTimezone: row.host_timezone,
    startUtc: row.start_utc,
    durationMinutes: row.duration_minutes,
    attendeeIds: row.attendee_ids ?? [],
    lastSeverity: row.last_severity as ClashSeverity,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Production Supabase Postgres repository strongly typed with generated `Database` types.
 * Runs exclusively server-side using the secret / service_role key; browser clients never talk directly to Supabase.
 */
export class SupabaseRepository implements DataRepository {
  readonly mode = "supabase" as const;
  private readonly client: SupabaseClient<Database>;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient<Database>(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  async listMembers(): Promise<TeamMember[]> {
    const { data, error } = await this.client
      .from("team_members")
      .select("*")
      .order("name", { ascending: true });

    if (error) throw new Error(`Supabase listMembers failed: ${error.message}`);
    return (data ?? []).map(mapMember);
  }

  async getMemberById(id: string): Promise<TeamMember | null> {
    const { data, error } = await this.client
      .from("team_members")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw new Error(`Supabase getMemberById failed: ${error.message}`);
    return data ? mapMember(data) : null;
  }

  async createMember(input: CreateTeamMemberInput): Promise<TeamMember> {
    const { data, error } = await this.client
      .from("team_members")
      .insert({
        name: input.name,
        role: input.role,
        city: input.city,
        display_location: input.displayLocation,
        country: input.country,
        country_code: input.countryCode.toUpperCase(),
        region_code: input.regionCode,
        latitude: input.latitude,
        longitude: input.longitude,
        timezone: input.timezone,
        work_start_hour: input.workStartHour,
        work_end_hour: input.workEndHour,
        avatar_color: input.avatarColor,
      })
      .select("*")
      .single();

    if (error) throw new Error(`Supabase createMember failed: ${error.message}`);
    return mapMember(data);
  }

  async updateMember(
    id: string,
    input: UpdateTeamMemberInput
  ): Promise<TeamMember | null> {
    const patch: Database["public"]["Tables"]["team_members"]["Update"] = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.role !== undefined) patch.role = input.role;
    if (input.workStartHour !== undefined) patch.work_start_hour = input.workStartHour;
    if (input.workEndHour !== undefined) patch.work_end_hour = input.workEndHour;
    if (input.avatarColor !== undefined) patch.avatar_color = input.avatarColor;

    const { data, error } = await this.client
      .from("team_members")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (error) throw new Error(`Supabase updateMember failed: ${error.message}`);
    return data ? mapMember(data) : null;
  }

  async deleteMember(id: string): Promise<boolean> {
    const { error, count } = await this.client
      .from("team_members")
      .delete({ count: "exact" })
      .eq("id", id);

    if (error) throw new Error(`Supabase deleteMember failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async listMeetings(): Promise<ScheduledMeeting[]> {
    const { data, error } = await this.client
      .from("scheduled_meetings")
      .select("*")
      .order("start_utc", { ascending: true });

    if (error) throw new Error(`Supabase listMeetings failed: ${error.message}`);
    return (data ?? []).map(mapMeeting);
  }

  async getMeetingById(id: string): Promise<ScheduledMeeting | null> {
    const { data, error } = await this.client
      .from("scheduled_meetings")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw new Error(`Supabase getMeetingById failed: ${error.message}`);
    return data ? mapMeeting(data) : null;
  }

  async createMeeting(input: CreateMeetingInput): Promise<ScheduledMeeting> {
    const { data, error } = await this.client
      .from("scheduled_meetings")
      .insert({
        title: input.title,
        notes: input.notes,
        scheduled_date: input.scheduledDate,
        scheduled_time: input.scheduledTime,
        host_timezone: input.hostTimezone,
        start_utc: input.startUtc,
        duration_minutes: input.durationMinutes,
        attendee_ids: input.attendeeIds,
        last_severity: input.lastSeverity,
      })
      .select("*")
      .single();

    if (error) throw new Error(`Supabase createMeeting failed: ${error.message}`);
    return mapMeeting(data);
  }

  async updateMeetingSeverity(id: string, severity: ClashSeverity): Promise<void> {
    const { error } = await this.client
      .from("scheduled_meetings")
      .update({ last_severity: severity })
      .eq("id", id);

    if (error) {
      throw new Error(`Supabase updateMeetingSeverity failed: ${error.message}`);
    }
  }

  async deleteMeeting(id: string): Promise<boolean> {
    const { error, count } = await this.client
      .from("scheduled_meetings")
      .delete({ count: "exact" })
      .eq("id", id);

    if (error) throw new Error(`Supabase deleteMeeting failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async getCache(cacheKey: string): Promise<StoredCacheRecord | null> {
    const { data, error } = await this.client
      .from("api_cache")
      .select("*")
      .eq("cache_key", cacheKey)
      .gte("stale_until", new Date().toISOString())
      .maybeSingle();

    if (error || !data) return null;
    const row: ApiCacheRow = data;
    return {
      cacheKey: row.cache_key,
      provider: row.provider as ApiProviderName,
      payload: row.payload,
      fetchedAt: row.fetched_at,
      expiresAt: row.expires_at,
      staleUntil: row.stale_until,
      hitCount: row.hit_count,
    };
  }

  async setCache(record: StoredCacheRecord): Promise<void> {
    const { error } = await this.client.from("api_cache").upsert(
      {
        cache_key: record.cacheKey,
        provider: record.provider,
        payload: (record.payload ?? {}) as NonNullable<Json>,
        fetched_at: record.fetchedAt,
        expires_at: record.expiresAt,
        stale_until: record.staleUntil,
        hit_count: record.hitCount,
      },
      { onConflict: "cache_key" }
    );

    if (error) {
      console.warn(`[SupabaseCache] upsert failed for ${record.cacheKey}: ${error.message}`);
    }
  }

  async incrementCacheHit(cacheKey: string): Promise<void> {
    const { error } = await this.client.rpc("increment_api_cache_hit", {
      p_cache_key: cacheKey,
    });
    if (error) {
      const existing = await this.getCache(cacheKey);
      if (!existing) return;
      await this.client
        .from("api_cache")
        .update({ hit_count: existing.hitCount + 1 })
        .eq("cache_key", cacheKey);
    }
  }

  async listCacheSummaries(): Promise<CacheEntrySummary[]> {
    const nowIso = new Date().toISOString();
    const { data, error } = await this.client
      .from("api_cache")
      .select("cache_key, provider, fetched_at, expires_at, hit_count")
      .gte("stale_until", nowIso)
      .order("fetched_at", { ascending: false })
      .limit(60);

    if (error || !data) return [];
    const nowMs = Date.now();
    return data.map((r) => {
      const expiresMs = Date.parse(r.expires_at);
      return {
        key: r.cache_key,
        provider: r.provider as ApiProviderName,
        fetchedAt: r.fetched_at,
        expiresAt: r.expires_at,
        isExpired: expiresMs <= nowMs,
        ttlRemainingSeconds: Math.max(0, Math.floor((expiresMs - nowMs) / 1000)),
        hitCount: r.hit_count,
      };
    });
  }

  async purgeExpiredCache(): Promise<number> {
    const { data, error } = await this.client.rpc("purge_expired_api_cache");
    if (error) return 0;
    return typeof data === "number" ? data : 0;
  }
}
