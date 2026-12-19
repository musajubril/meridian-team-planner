-- Meridian Remote Team Holiday & Timezone Planner
-- Supabase / PostgreSQL 17 Initial Schema Migration

-- =============================================================================
-- 1. TEAM MEMBERS
-- =============================================================================
create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120),
  role text not null default 'Engineer' check (char_length(trim(role)) between 1 and 120),
  city text not null check (char_length(trim(city)) between 1 and 160),
  display_location text not null,
  country text not null,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  region_code text, -- ISO 3166-2 subdivision e.g. 'US-CA', 'GB-ENG', 'DE-BE'
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  timezone text not null, -- IANA timezone e.g. 'Africa/Lagos', 'Asia/Tokyo'
  work_start_hour smallint not null default 9 check (work_start_hour between 0 and 23),
  work_end_hour smallint not null default 17 check (work_end_hour between 1 and 24),
  avatar_color text not null default '#4f46e5',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_hours_order check (work_end_hour > work_start_hour)
);

create index if not exists idx_team_members_country_code on public.team_members (country_code);
create index if not exists idx_team_members_timezone on public.team_members (timezone);

-- =============================================================================
-- 2. SCHEDULED MEETINGS
-- =============================================================================
create table if not exists public.scheduled_meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 180),
  notes text not null default '',
  -- Stored explicitly as host local date/time + IANA timezone AND resolved UTC instant
  -- so meetings remain resilient to future DST rule changes (per Temporal best practices).
  scheduled_date date not null,
  scheduled_time text not null check (scheduled_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  host_timezone text not null,
  start_utc timestamptz not null,
  duration_minutes smallint not null default 60 check (duration_minutes between 15 and 480),
  attendee_ids uuid[] not null default '{}',
  last_severity text not null default 'clear' check (last_severity in ('clear', 'advisory', 'warning', 'critical')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_scheduled_meetings_start_utc on public.scheduled_meetings (start_utc asc);

-- =============================================================================
-- 3. EXTERNAL API CACHE (L2 Persistent TTL Store with Stale-On-Error Retention)
-- =============================================================================
create table if not exists public.api_cache (
  cache_key text primary key,
  provider text not null check (provider in ('nominatim', 'nager-date', 'open-meteo')),
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- Stale entries are retained until stale_until so upstream outages gracefully serve stale data
  stale_until timestamptz not null,
  hit_count integer not null default 0
);

create index if not exists idx_api_cache_provider on public.api_cache (provider);
create index if not exists idx_api_cache_stale_until on public.api_cache (stale_until);

-- =============================================================================
-- 4. AUTOMATIC updated_at TRIGGER & SERVER-ONLY CACHE MAINTENANCE FUNCTIONS
-- =============================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_team_members_updated_at on public.team_members;
create trigger trg_team_members_updated_at
  before update on public.team_members
  for each row execute function public.set_updated_at();

drop trigger if exists trg_scheduled_meetings_updated_at on public.scheduled_meetings;
create trigger trg_scheduled_meetings_updated_at
  before update on public.scheduled_meetings
  for each row execute function public.set_updated_at();

create or replace function public.purge_expired_api_cache()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  deleted_count integer;
begin
  delete from public.api_cache where stale_until < now();
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.purge_expired_api_cache() from public, anon, authenticated;
grant execute on function public.purge_expired_api_cache() to service_role;

create or replace function public.increment_api_cache_hit(p_cache_key text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.api_cache
  set hit_count = hit_count + 1
  where cache_key = p_cache_key;
end;
$$;

revoke all on function public.increment_api_cache_hit(text) from public, anon, authenticated;
grant execute on function public.increment_api_cache_hit(text) to service_role;

-- =============================================================================
-- 5. ROW LEVEL SECURITY (Server-side Route Handlers use service_role/secret key)
-- =============================================================================
alter table public.team_members enable row level security;
alter table public.scheduled_meetings enable row level security;
alter table public.api_cache enable row level security;

-- Deny direct browser access (anon & authenticated) to enforce strict backend proxying
drop policy if exists "deny_anon_team_members" on public.team_members;
drop policy if exists "deny_client_team_members" on public.team_members;
create policy "deny_client_team_members" on public.team_members
  for all to anon, authenticated using (false) with check (false);

drop policy if exists "deny_anon_scheduled_meetings" on public.scheduled_meetings;
drop policy if exists "deny_client_scheduled_meetings" on public.scheduled_meetings;
create policy "deny_client_scheduled_meetings" on public.scheduled_meetings
  for all to anon, authenticated using (false) with check (false);

drop policy if exists "deny_anon_api_cache" on public.api_cache;
drop policy if exists "deny_client_api_cache" on public.api_cache;
create policy "deny_client_api_cache" on public.api_cache
  for all to anon, authenticated using (false) with check (false);
