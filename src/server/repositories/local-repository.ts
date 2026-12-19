import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import type {
  CacheEntrySummary,
  ClashSeverity,
  ScheduledMeeting,
  TeamMember,
} from "@/lib/types";
import type {
  CreateMeetingInput,
  CreateTeamMemberInput,
  DataRepository,
  StoredCacheRecord,
  UpdateTeamMemberInput,
} from "./types";
import { buildSeedMeetings, SEED_TEAM_MEMBERS } from "./seed-data";

interface LocalStoreFile {
  members: TeamMember[];
  meetings: ScheduledMeeting[];
  cache: Record<string, StoredCacheRecord>;
}

/**
 * Zero-config persistent JSON file repository used automatically when Supabase
 * credentials are not configured. Uses `.local-data/store.json` locally and falls
 * back to `os.tmpdir()` on read-only serverless filesystems (e.g. Vercel).
 */
export class LocalFileRepository implements DataRepository {
  readonly mode = "local" as const;
  private readonly filePath: string;
  private state: LocalStoreFile | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath?: string) {
    if (filePath) {
      this.filePath = filePath;
    } else if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      this.filePath = path.join(os.tmpdir(), "meridian-local-data", "store.json");
    } else {
      this.filePath = path.join(process.cwd(), ".local-data", "store.json");
    }
  }

  private async ensureLoaded(): Promise<LocalStoreFile> {
    if (this.state) return this.state;

    try {
      const raw = await fs.readFile(this.filePath, "utf-8");
      const parsed = JSON.parse(raw) as Partial<LocalStoreFile>;
      this.state = {
        members: Array.isArray(parsed.members) ? parsed.members : [...SEED_TEAM_MEMBERS],
        meetings: Array.isArray(parsed.meetings) ? parsed.meetings : buildSeedMeetings(),
        cache: parsed.cache && typeof parsed.cache === "object" ? parsed.cache : {},
      };
    } catch {
      this.state = {
        members: [...SEED_TEAM_MEMBERS],
        meetings: buildSeedMeetings(),
        cache: {},
      };
      await this.persist();
    }

    return this.state;
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.state, null, 2);
    this.writeQueue = this.writeQueue
      .catch(() => {})
      .then(async () => {
        try {
          const dir = path.dirname(this.filePath);
          await fs.mkdir(dir, { recursive: true });
          const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
          await fs.writeFile(tmp, snapshot, "utf-8");
          await fs.rename(tmp, this.filePath);
        } catch (err) {
          // Never crash serverless demo mode if ephemeral disk write fails; state stays in memory
          console.warn(
            `[LocalFileRepository] Skipping disk persistence (${
              err instanceof Error ? err.message : "write error"
            })`
          );
        }
      });
    return this.writeQueue;
  }

  async listMembers(): Promise<TeamMember[]> {
    const store = await this.ensureLoaded();
    return [...store.members].sort((a, b) => a.name.localeCompare(b.name));
  }

  async getMemberById(id: string): Promise<TeamMember | null> {
    const store = await this.ensureLoaded();
    return store.members.find((m) => m.id === id) ?? null;
  }

  async createMember(input: CreateTeamMemberInput): Promise<TeamMember> {
    const store = await this.ensureLoaded();
    const now = new Date().toISOString();
    const member: TeamMember = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    store.members.push(member);
    await this.persist();
    return member;
  }

  async updateMember(
    id: string,
    input: UpdateTeamMemberInput
  ): Promise<TeamMember | null> {
    const store = await this.ensureLoaded();
    const index = store.members.findIndex((m) => m.id === id);
    if (index === -1) return null;

    const existing = store.members[index];
    const updated: TeamMember = {
      ...existing,
      ...input,
      updatedAt: new Date().toISOString(),
    };
    store.members[index] = updated;
    await this.persist();
    return updated;
  }

  async deleteMember(id: string): Promise<boolean> {
    const store = await this.ensureLoaded();
    const before = store.members.length;
    store.members = store.members.filter((m) => m.id !== id);
    if (store.members.length === before) return false;

    // Remove deleted member from meeting attendee lists
    store.meetings = store.meetings.map((meeting) => ({
      ...meeting,
      attendeeIds: meeting.attendeeIds.filter((aid) => aid !== id),
    }));
    await this.persist();
    return true;
  }

  async listMeetings(): Promise<ScheduledMeeting[]> {
    const store = await this.ensureLoaded();
    return [...store.meetings].sort((a, b) =>
      a.startUtc.localeCompare(b.startUtc)
    );
  }

  async getMeetingById(id: string): Promise<ScheduledMeeting | null> {
    const store = await this.ensureLoaded();
    return store.meetings.find((m) => m.id === id) ?? null;
  }

  async createMeeting(input: CreateMeetingInput): Promise<ScheduledMeeting> {
    const store = await this.ensureLoaded();
    const now = new Date().toISOString();
    const meeting: ScheduledMeeting = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    store.meetings.push(meeting);
    await this.persist();
    return meeting;
  }

  async updateMeetingSeverity(id: string, severity: ClashSeverity): Promise<void> {
    const store = await this.ensureLoaded();
    const target = store.meetings.find((m) => m.id === id);
    if (!target || target.lastSeverity === severity) return;
    target.lastSeverity = severity;
    target.updatedAt = new Date().toISOString();
    await this.persist();
  }

  async deleteMeeting(id: string): Promise<boolean> {
    const store = await this.ensureLoaded();
    const before = store.meetings.length;
    store.meetings = store.meetings.filter((m) => m.id !== id);
    if (store.meetings.length === before) return false;
    await this.persist();
    return true;
  }

  async getCache(cacheKey: string): Promise<StoredCacheRecord | null> {
    const store = await this.ensureLoaded();
    const record = store.cache[cacheKey];
    if (!record) return null;

    if (Date.parse(record.staleUntil) < Date.now()) {
      delete store.cache[cacheKey];
      void this.persist();
      return null;
    }

    return record;
  }

  async setCache(record: StoredCacheRecord): Promise<void> {
    const store = await this.ensureLoaded();
    store.cache[record.cacheKey] = record;

    // Bound local cache file size to most recent 250 entries
    const keys = Object.keys(store.cache);
    if (keys.length > 250) {
      const sorted = keys.sort(
        (a, b) =>
          Date.parse(store.cache[a].fetchedAt) - Date.parse(store.cache[b].fetchedAt)
      );
      for (const oldest of sorted.slice(0, keys.length - 250)) {
        delete store.cache[oldest];
      }
    }

    await this.persist();
  }

  async incrementCacheHit(cacheKey: string): Promise<void> {
    const store = await this.ensureLoaded();
    const record = store.cache[cacheKey];
    if (!record) return;
    record.hitCount += 1;
    // Defer disk flush lightly without blocking caller
    void this.persist();
  }

  async listCacheSummaries(): Promise<CacheEntrySummary[]> {
    const store = await this.ensureLoaded();
    const now = Date.now();
    return Object.values(store.cache)
      .filter((r) => Date.parse(r.staleUntil) >= now)
      .map((r) => {
        const expiresMs = Date.parse(r.expiresAt);
        const remaining = Math.max(0, Math.floor((expiresMs - now) / 1000));
        return {
          key: r.cacheKey,
          provider: r.provider,
          fetchedAt: r.fetchedAt,
          expiresAt: r.expiresAt,
          isExpired: expiresMs <= now,
          ttlRemainingSeconds: remaining,
          hitCount: r.hitCount,
        };
      })
      .sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt))
      .slice(0, 60);
  }

  async purgeExpiredCache(): Promise<number> {
    const store = await this.ensureLoaded();
    const now = Date.now();
    let purged = 0;
    for (const [key, rec] of Object.entries(store.cache)) {
      if (Date.parse(rec.staleUntil) < now) {
        delete store.cache[key];
        purged += 1;
      }
    }
    if (purged > 0) {
      await this.persist();
    }
    return purged;
  }
}
