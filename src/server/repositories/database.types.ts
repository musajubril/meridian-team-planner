export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "17.2";
  };
  public: {
    Tables: {
      api_cache: {
        Row: {
          cache_key: string;
          expires_at: string;
          fetched_at: string;
          hit_count: number;
          payload: NonNullable<Json>;
          provider: string;
          stale_until: string;
        };
        Insert: {
          cache_key: string;
          expires_at: string;
          fetched_at?: string;
          hit_count?: number;
          payload: NonNullable<Json>;
          provider: string;
          stale_until: string;
        };
        Update: {
          cache_key?: string;
          expires_at?: string;
          fetched_at?: string;
          hit_count?: number;
          payload?: NonNullable<Json>;
          provider?: string;
          stale_until?: string;
        };
        Relationships: [];
      };
      scheduled_meetings: {
        Row: {
          attendee_ids: string[];
          created_at: string;
          duration_minutes: number;
          host_timezone: string;
          id: string;
          last_severity: string;
          notes: string;
          scheduled_date: string;
          scheduled_time: string;
          start_utc: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          attendee_ids?: string[];
          created_at?: string;
          duration_minutes?: number;
          host_timezone: string;
          id?: string;
          last_severity?: string;
          notes?: string;
          scheduled_date: string;
          scheduled_time: string;
          start_utc: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          attendee_ids?: string[];
          created_at?: string;
          duration_minutes?: number;
          host_timezone?: string;
          id?: string;
          last_severity?: string;
          notes?: string;
          scheduled_date?: string;
          scheduled_time?: string;
          start_utc?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      team_members: {
        Row: {
          avatar_color: string;
          city: string;
          country: string;
          country_code: string;
          created_at: string;
          display_location: string;
          id: string;
          latitude: number;
          longitude: number;
          name: string;
          region_code: string | null;
          role: string;
          timezone: string;
          updated_at: string;
          work_end_hour: number;
          work_start_hour: number;
        };
        Insert: {
          avatar_color?: string;
          city: string;
          country: string;
          country_code: string;
          created_at?: string;
          display_location: string;
          id?: string;
          latitude: number;
          longitude: number;
          name: string;
          region_code?: string | null;
          role?: string;
          timezone: string;
          updated_at?: string;
          work_end_hour?: number;
          work_start_hour?: number;
        };
        Update: {
          avatar_color?: string;
          city?: string;
          country?: string;
          country_code?: string;
          created_at?: string;
          display_location?: string;
          id?: string;
          latitude?: number;
          longitude?: number;
          name?: string;
          region_code?: string | null;
          role?: string;
          timezone?: string;
          updated_at?: string;
          work_end_hour?: number;
          work_start_hour?: number;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      increment_api_cache_hit: {
        Args: { p_cache_key: string };
        Returns: undefined;
      };
      purge_expired_api_cache: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
