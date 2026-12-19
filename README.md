# Meridian — Remote Team Holiday, Severe Weather & Timezone Planner

> **Coordinate distributed teams across global time zones without accidentally booking over national holidays, regional bank holidays, severe local weather, or Daylight Saving Time shifts.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-000000?logo=vercel&logoColor=white)](https://meridian-team-planner.vercel.app)
[![Next.js 16](https://img.shields.io/badge/Next.js-16_App_Router-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8_Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_17-3ECF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Zod](https://img.shields.io/badge/Zod-Runtime_Validation-3E67B1)](https://zod.dev/)
[![Vitest](https://img.shields.io/badge/Vitest-18_Tests_Passing-6E9F18?logo=vitest&logoColor=white)](https://vitest.dev/)

**Live Production App:** [https://meridian-team-planner.vercel.app](https://meridian-team-planner.vercel.app)  
**GitHub Repository:** [https://github.com/musajubril/meridian-team-planner](https://github.com/musajubril/meridian-team-planner)

---

## Table of Contents

- [Why Meridian Exists](#why-meridian-exists)
- [Product Walkthrough](#product-walkthrough)
- [System Architecture](#system-architecture)
- [Senior Backend Engineering Patterns](#senior-backend-engineering-patterns)
- [Architectural Decision Records (ADRs)](#architectural-decision-records-adrs)
- [Database Schema & Security Model](#database-schema--security-model)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)
- [Quick Start & Configuration](#quick-start--configuration)
- [Testing & Verification](#testing--verification)

---

## Why Meridian Exists

Scheduling meetings for a globally distributed team fails in four subtle ways that standard calendar tools miss:

1. **Cross-midnight holiday drift** — A meeting scheduled for `20:00 UTC` on Dec 31 is still Dec 31 in London and San Francisco, but is already **Jan 1 (New Year's Day)** in Tokyo (`Asia/Tokyo`, UTC+9).
2. **Regional bank holiday false positives** — Flagging every sub-national holiday across an entire country alerts London teammates for a Scotland-only (`GB-SCT`) holiday or Berlin teammates for a Bavarian (`DE-BY`) holiday.
3. **Severe local weather disruptions** — Booking an all-hands or incident drill while a teammate's city is under a thunderstorm, blizzard, freezing rain, or 75+ km/h wind gusts risks power/connectivity outages.
4. **Daylight Saving Time (DST) clock traps** — Legacy `Date` math silently shifts meetings across Spring Forward skipped hours and Fall Back repeated hours.

**Meridian** solves all four from a single workspace while demonstrating production-grade external API integration engineering: strict backend proxying, multi-tier TTL caching with stale-on-error fallback, rate limiting, retries with jitter, circuit breaking, and strict Zod runtime contract validation.

---

## Product Walkthrough

| Surface | What You Can Do |
| :--- | :--- |
| **1. 24-Hour Timezone Overlap Matrix** | View every teammate's live local clock (`Temporal.ZonedDateTime`), UTC offset, core working hours vs. shoulder/off-hours, current Open-Meteo weather chip, and next holiday. The **Golden Window Detector** automatically highlights peak overlap hours—click any column to jump straight into a clash check. |
| **2. Meeting Clash Analyzer** | Pick a date, start time, host IANA timezone, duration, and attendees. Meridian computes a **0–100 Readiness Score**, flags **National/Regional Holiday Clashes**, **Severe Local Weather Alerts** (hourly & daily WMO severity), **Off-Hours/Weekends**, and **DST Transitions**, then recommends the **Top 3 Conflict-Free Alternative Slots**. Includes one-click presets (`Holiday clash`, `Cross-midnight NYE → Tokyo`, `DST skipped hour`) for rapid testing. |
| **3. 90-Day Distributed Holiday Radar** | Chronological holiday feed across every represented country and regional subdivision, with countdown badges, affected teammate avatars, country/clash filters, and direct links to any scheduled meetings that collide with a holiday. |
| **4. Server-Proxied City Geocoder** | Add teammates by typing any city (`Add Teammate`). Searches proxy through `/api/geocode` → **OpenStreetMap Nominatim** (debounced, 1 req/sec queued, 30-day cached), extract coordinates + ISO 3166-2 region codes (`US-CA`, `GB-ENG`, `CA-ON`), and automatically resolve the authoritative IANA timezone via **Open-Meteo**. |
| **5. Live API Health & Cache Telemetry** | Click **API Health & Cache** in the header (`GET /api/health`) to inspect live per-provider circuit breaker states (`CLOSED`/`OPEN`/`HALF_OPEN`), cache hit rates, upstream latency, retry/stale counts, Nominatim queue throttling metrics, and active cache keys with TTL countdowns. |

---

## System Architecture

```mermaid
flowchart LR
  Browser["Browser UI<br/>Next.js 16 + React 19 + Temporal + Native Dialogs"]
  API["Next.js App Router Route Handlers<br/>/api/geocode · /api/holidays · /api/weather<br/>/api/members · /api/meetings · /api/overview · /api/health"]
  Limiter["Rate Limiters<br/>Inbound Sliding Window (120 req/min)<br/>Outbound Nominatim FIFO Queue (≥1100 ms spacing)"]
  Cache["Multi-Tier TTL Cache<br/>L1 Memory LRU + L2 Persistent Store<br/>Singleflight Coalescing + Stale-on-Error Fallback"]
  Resilience["Resilient HTTP Client<br/>AbortController Timeout · Exp Backoff + Jitter<br/>Retry-After · Per-Provider Circuit Breaker"]
  Zod["Zod Runtime Contract Validation<br/>Strict Inbound & Upstream Schema Enforcement"]
  Nominatim["OpenStreetMap Nominatim<br/>Geocoding + ISO 3166-2"]
  Nager["Nager.Date v3<br/>Public & Regional Holidays"]
  Meteo["Open-Meteo<br/>16-Day Weather + IANA Timezone"]
  DB["Supabase PostgreSQL 17<br/>(or Zero-Config Local Dev Fallback)"]

  Browser -->|"Same-Origin JSON Only"| API
  API --> Limiter --> Cache
  Cache -->|"Cache Miss (Coalesced)"| Resilience --> Zod
  Zod --> Nominatim
  Zod --> Nager
  Zod --> Meteo
  API <--> DB
  Cache <-->|"L2 Read / Upsert"| DB
```

---

## Senior Backend Engineering Patterns

### 1. Strict Backend Proxy Boundary
- Zero external API calls occur from browser JavaScript. Every upstream request is proxied via `src/app/api/*`, keeping custom `User-Agent` headers (required by OpenStreetMap's Nominatim Usage Policy) and `SUPABASE_SERVICE_ROLE_KEY` strictly on the server.
- Supabase Row Level Security explicitly denies all direct `anon` and `authenticated` table access (`using (false) with check (false)`), forcing all reads/writes through validated Route Handlers.

### 2. Multi-Tier TTL Caching, Singleflight & Stale-On-Error Degradation
| Upstream Provider | Cache Key Strategy | Fresh TTL | Stale Retention | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **Nominatim** | Normalized query + limit | **30 days** | 90 days | City coordinates rarely change; shields 1 req/sec quota |
| **Nager.Date** | `countryCode:year` | **7 days** | 30 days | Annual national/regional holiday calendars are stable |
| **Open-Meteo** | Lat/Lon rounded to `0.01°` (~1.1 km) | **30 min** | 24 hours | Teammates in the same metro share one forecast cache entry |

- **L1 + L2 tiers**: Sub-millisecond bounded in-memory LRU cache (`max 400 entries`) backed by persistent Supabase `public.api_cache` (or ephemeral local JSON fallback).
- **Singleflight coalescing**: Concurrent misses for the same key share one in-flight upstream HTTP promise, preventing cache-stampede bursts.
- **Stale-on-error fallback**: If an upstream times out, returns `5xx`, or opens its circuit breaker after TTL expiry, Meridian serves the retained stale payload marked `freshness: "stale"` and surfaces a non-blocking degradation banner rather than crashing the UI.

### 3. Rate Limiting, Retries & Circuit Breakers
- **Nominatim Fair-Use Compliance**: `MinIntervalRateLimiter` serializes outbound Nominatim HTTP calls through a FIFO queue enforcing **≥1,100 ms** spacing between upstream requests (cache hits bypass the queue entirely).
- **Inbound Burst Protection**: Per-client sliding-window limiter returns HTTP `429` with `Retry-After` headers.
- **Resilient HTTP Client**: `fetchUpstreamJson` applies per-attempt `AbortController` timeouts, exponential backoff + full jitter, `Retry-After` header parsing, fast-fail on non-retryable `4xx`, and per-provider circuit breakers (`CLOSED → OPEN → HALF_OPEN`).
- **Graceful Partial Coverage**: Countries not covered by Nager.Date (such as `IN`) return HTTP `404`, which is configured as an `allowedErrorStatus` so the circuit breaker stays closed and the UI cleanly notes `"No public holiday dataset available"` while still showing live timezone and severe weather alerts.

### 4. Runtime Schema Validation with Zod
- Every external API response is parsed through strict Zod schemas (`src/server/schemas/external.ts`)—including structural invariants like verifying Open-Meteo `daily` and `hourly` array lengths match—before reaching domain services.
- All inbound query params and JSON payloads are validated via `src/server/schemas/api.ts`, returning structured `400 Bad Request` error payloads.

### 5. Modern Web Platform Standards
- **DST-safe scheduling (`Temporal.ZonedDateTime`)**: Uses `disambiguation: "reject"` to detect skipped/repeated DST clock hours and warn managers before safely resolving with `disambiguation: "compatible"`, lazily loading `temporal-polyfill` only when native `Temporal` is unavailable.
- **Accessible native overlays**: Modals use native `<dialog>` opened with `showModal()`, `closedby="any"` with a Safari bounding-rect fallback, `dialog.returnValue` cleanup, and pure-CSS `overscroll-behavior: contain` scroll containment.
- **Adaptive light/dark theming**: Driven by `<meta name="color-scheme" content="light dark">` + CSS `light-dark()` with `@media (prefers-color-scheme: dark)` fallbacks and cross-tab `storage` sync.
- **Post-interaction form accessibility**: Formats hints above inputs, uses `:user-invalid` + a `FormValidationBridge` synchronizing `aria-invalid`, `aria-describedby`, and a single polite live region.

---

## Architectural Decision Records (ADRs)

| Decision | Choice Made | Why (Trade-Offs) |
| :--- | :--- | :--- |
| **Backend Topology** | Next.js App Router Route Handlers (`src/app/api/*`) | Single deployable TypeScript artifact with zero CORS friction, shared Zod types between server & client, and one-click Vercel deployment while maintaining full clean-architecture layering (`clients/`, `cache/`, `resilience/`, `repositories/`, `services/`). |
| **L2 Cache Backing** | Supabase `public.api_cache` table (`jsonb`) + L1 Memory LRU | Eliminates extra Redis infrastructure/cost for a portfolio deployment while giving durable cross-instance L2 TTL persistence, atomic `increment_api_cache_hit` RPC updates, and SQL-inspectable telemetry. |
| **Date/Time Representation** | Store `scheduled_date`, `scheduled_time`, `host_timezone`, AND `start_utc` | Storing only a UTC timestamp breaks if a country later changes DST rules before a future meeting occurs. Storing both wall-clock + IANA timezone alongside the resolved instant preserves intent and enables `Temporal` DST transition checks. |
| **Storage Abstraction** | Repository Pattern (`SupabaseRepository` + `LocalFileRepository`) | Reviewers can clone and run `npm run dev` immediately with zero credentials—or deploy to Vercel without secrets—while adding `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` switches seamlessly to Postgres 17 with zero code changes. |

---

## Database Schema & Security Model

Defined in [supabase/migrations/001_initial_schema.sql](supabase/migrations/001_initial_schema.sql) with generated TypeScript types in [src/server/repositories/database.types.ts](src/server/repositories/database.types.ts):

- **`public.team_members`**: Geocoded teammate profiles (`latitude`, `longitude`, `country_code`, ISO 3166-2 `region_code`, IANA `timezone`, `work_start_hour`/`work_end_hour` constraints).
- **`public.scheduled_meetings`**: Persisted team meetings storing host wall-clock date/time, IANA timezone, resolved `start_utc`, attendee UUID array, and computed `last_severity`.
- **`public.api_cache`**: Persistent L2 TTL cache (`cache_key`, `provider`, `payload jsonb`, `expires_at`, `stale_until`, `hit_count`).
- **Hardened Postgres 17 Security**:
  - Row Level Security enabled on all 3 tables with explicit `deny_client_*` policies for `anon` and `authenticated`.
  - All functions (`set_updated_at`, `purge_expired_api_cache`, `increment_api_cache_hit`) use `SECURITY INVOKER` with locked `search_path = ''`, and cache maintenance RPCs revoke `PUBLIC`/`anon`/`authenticated` execute privileges (granted solely to `service_role`).
  - Audited against Supabase Security & Health Advisors with **0 issues**.

---

## API Reference

| Method | Endpoint | Description | Notable Headers / Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/overview` | Enriched team members (live weather + 90-day holidays), live-analyzed meetings, and holiday radar | Concurrent deduplicated fetches; never crashes on single-provider degradation |
| `GET` | `/api/geocode?q=Toronto&limit=5` | Server-proxied Nominatim city search | `X-Meridian-Data-Freshness`, `X-Meridian-TTL-Remaining`; 1 req/sec queue + 30d TTL |
| `GET` | `/api/holidays?countryCode=GB&year=2026` | Server-proxied Nager.Date public holidays | 7d TTL; graceful `supported: false` for uncovered countries |
| `GET` | `/api/weather?lat=51.51&lon=-0.13` | Server-proxied Open-Meteo 16-day hourly + daily forecast & IANA timezone | 30m TTL; `0.01°` coordinate rounding |
| `GET` / `POST` | `/api/members` | List enriched members or create a member (auto-geocodes & resolves IANA timezone) | Zod validated (`400` / `422` structured errors) |
| `PATCH` / `DELETE` | `/api/members/[id]` | Update member working hours/details or delete member | Validates `workEndHour > workStartHour` |
| `GET` / `POST` | `/api/meetings` | List meetings or persist a meeting with computed clash severity | Runs live conflict analysis server-side prior to insert |
| `DELETE` | `/api/meetings/[id]` | Remove a scheduled meeting | Returns `404` if not found |
| `POST` | `/api/meetings/analyze` | Dry-run conflict check + DST warning + top-3 conflict-free alternative slots | Accepts `attendeeIds` subset or defaults to full team |
| `GET` | `/api/health` | Live observability snapshot | Storage mode, per-provider circuit state, hit rates, latencies, Nominatim queue stats, L1/L2 cache entries |

---

## Project Structure

```text
meridian-team-planner/
├── supabase/
│   └── migrations/
│       └── 001_initial_schema.sql          # Postgres 17 schema, triggers, atomic RPCs, RLS
├── src/
│   ├── lib/
│   │   ├── temporal.ts                     # Temporal.ZonedDateTime wrapper & DST detector
│   │   ├── weather-codes.ts                # WMO weather code catalog & severity evaluator
│   │   └── types.ts                        # Shared domain & DTO TypeScript contracts
│   ├── server/
│   │   ├── config.ts                       # Validated server-only env config & TTL constants
│   │   ├── telemetry.ts                    # In-process metrics store for /api/health
│   │   ├── http-utils.ts                   # Standardized error mapping & rate-limit helpers
│   │   ├── resilience/
│   │   │   ├── http-client.ts              # Timeout, exp backoff + jitter, Retry-After
│   │   │   ├── circuit-breaker.ts          # CLOSED / OPEN / HALF_OPEN provider breaker
│   │   │   └── rate-limiter.ts             # Nominatim 1 req/s FIFO + inbound sliding window
│   │   ├── cache/
│   │   │   └── cache-service.ts            # L1 LRU + L2 DB cache, singleflight, stale fallback
│   │   ├── schemas/
│   │   │   ├── external.ts                 # Zod schemas for Nominatim, Nager.Date, Open-Meteo
│   │   │   └── api.ts                      # Zod schemas for inbound API routes
│   │   ├── clients/
│   │   │   ├── nominatim.ts                # Nominatim search client + ISO 3166-2 extraction
│   │   │   ├── nager-date.ts               # Nager.Date client + regional subdivision filter
│   │   │   └── open-meteo.ts               # Open-Meteo 16-day forecast + timezone client
│   │   ├── repositories/
│   │   │   ├── database.types.ts           # Generated Supabase Postgres 17 TypeScript types
│   │   │   ├── supabase-repository.ts      # Production @supabase/supabase-js repository
│   │   │   ├── local-repository.ts         # Zero-config local & serverless /tmp fallback store
│   │   │   └── seed-data.ts                # 6-city global demo team & sample meetings
│   │   └── services/
│   │       ├── conflict-engine.ts          # Holiday, severe weather, DST, off-hours & slot finder
│   │       └── planner-service.ts          # Workspace aggregation & health snapshot builder
│   ├── app/
│   │   ├── layout.tsx                      # Root layout, color-scheme meta & FOUC prevention
│   │   ├── globals.css                     # light-dark() tokens, dialog & :user-invalid CSS
│   │   ├── page.tsx                        # Server-rendered shell hydrating live overview
│   │   └── api/**/route.ts                 # 10 Next.js App Router backend Route Handlers
│   └── components/                         # TimezoneMatrix, MeetingAnalyzer, HolidayRadar, Dialogs
└── tests/
    ├── external-schemas.test.ts            # Zod upstream contract tests
    ├── resilience.test.ts                  # Retries, fast-fail, circuit breaker, rate limiters
    ├── cache-service.test.ts               # L1/L2 hits, singleflight coalescing, stale fallback
    └── conflict-engine.test.ts             # Cross-midnight NYE, regional holidays, storms, DST
```

---

## Quick Start & Configuration

### Option 1: Zero-Config Local Mode (Runs Immediately)
No API keys or database credentials are needed to explore Meridian locally:

```bash
git clone https://github.com/musajubril/meridian-team-planner.git
cd meridian-team-planner
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Without Supabase env vars, Meridian runs against a pre-seeded 6-city distributed team (`Lagos`, `London`, `Tokyo`, `San Francisco`, `São Paulo`, `Berlin`) while still calling live Nominatim, Nager.Date, and Open-Meteo APIs through its server-side cache.

### Option 2: Production Mode with Supabase PostgreSQL
1. Create a Supabase project and apply [supabase/migrations/001_initial_schema.sql](supabase/migrations/001_initial_schema.sql).
2. Copy `.env.example` to `.env.local` and configure your server-side credentials (never prefix secrets with `NEXT_PUBLIC_`):

```env
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<your-sb_secret-or-service_role-key>
NOMINATIM_USER_AGENT=MeridianRemotePlanner/1.0 (https://github.com/musajubril/meridian-team-planner)
UPSTREAM_TIMEOUT_MS=8000
```

3. Restart the app — the header badge and `/api/health` switch automatically from **Local Dev Store** to **Supabase PostgreSQL**, persisting team members, scheduled meetings, and L2 API cache entries in Postgres.

---

## Testing & Verification

```bash
npm test          # 18 Vitest unit & integration tests across 4 suites
npm run typecheck # Strict TypeScript verification (tsc --noEmit)
npm run lint      # ESLint (Next.js Core Web Vitals + React 19 hooks + TypeScript)
npm run build     # Production Next.js 16 Turbopack build
```

**Test coverage highlights:**
- **External API contracts** (`tests/external-schemas.test.ts`): Valid payloads + malformed coordinate bounds, bad holiday date formats, and mismatched Open-Meteo array lengths.
- **Resilience primitives** (`tests/resilience.test.ts`): Retry recovery on `503`, fail-fast on `400`, non-fatal `404` handling for uncovered countries, circuit breaker `CLOSED → OPEN → HALF_OPEN → CLOSED` lifecycle, and concurrent Nominatim rate-limiter spacing.
- **Multi-tier caching** (`tests/cache-service.test.ts`): L1/L2 hit/miss transitions, 5-way singleflight deduplication into 1 upstream call, and expired-TTL stale-on-error graceful fallback.
- **Conflict engine** (`tests/conflict-engine.test.ts`): Cross-midnight Dec 31 `20:00 UTC` → Tokyo Jan 1 holiday detection, Scotland (`GB-SCT`) vs. London (`GB-ENG`) regional accuracy, WMO thunderstorm/gust alerts with alternative slot ranking, and `America/New_York` DST Spring Forward gap detection.
