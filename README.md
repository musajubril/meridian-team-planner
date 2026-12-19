# Meridian — Remote Team Holiday, Severe Weather & Timezone Planner

Meridian is a full-stack distributed-team scheduling workspace built with **Next.js App Router (TypeScript)**, **Supabase PostgreSQL**, and server-proxied integrations to **OpenStreetMap Nominatim**, **Nager.Date**, and **Open-Meteo**.

Managers add team members by city; the backend geocodes each location, resolves its authoritative IANA timezone and ISO 3166-2 region subdivision, pulls local national/regional public holidays and 16-day forecasts, and warns managers before a scheduled meeting clashes with someone's public holiday, severe local weather, or Daylight Saving Time transition.

---

## Architecture & Senior Engineering Highlights

```mermaid
flowchart LR
  Browser["Browser UI (React 19 + Temporal + Native Dialogs)"]
  API["Next.js App Router Route Handlers (/api/*)"]
  Limiter["Rate Limiter (Inbound Sliding Window + Nominatim 1 req/s FIFO Queue)"]
  Cache["Multi-Tier TTL Cache (L1 Memory LRU + L2 Supabase api_cache / Local JSON + Singleflight)"]
  Resilience["Resilient HTTP Client (AbortController Timeout + Exp Backoff + Jitter + Circuit Breaker)"]
  Zod["Zod Runtime Contract Validation"]
  Nominatim["OpenStreetMap Nominatim"]
  Nager["Nager.Date v3 API"]
  Meteo["Open-Meteo Forecast API"]
  DB["Supabase PostgreSQL (or Zero-Config Local JSON Store)"]

  Browser --> API
  API --> Limiter --> Cache
  Cache -->|Cache Miss| Resilience --> Zod
  Zod --> Nominatim
  Zod --> Nager
  Zod --> Meteo
  API --> DB
  Cache <--> DB
```

### 1. Strict Backend Proxy Boundary (Zero Browser Upstream Calls)
- Every call to **Nominatim**, **Nager.Date**, and **Open-Meteo** is proxied strictly through Next.js Route Handlers (`/api/geocode`, `/api/holidays`, `/api/weather`, `/api/members`, `/api/meetings/*`, `/api/overview`).
- Server secrets (`SUPABASE_SERVICE_ROLE_KEY`) and custom OSM `User-Agent` headers never touch the client bundle. Supabase Row Level Security explicitly blocks anonymous browser writes (`supabase/migrations/001_initial_schema.sql`).

### 2. Multi-Tier TTL Caching, Request Coalescing & Stale-On-Error Resilience
| Upstream Provider | Cache Key Strategy | Fresh TTL | Stale Fallback Window | Why |
| :--- | :--- | :---: | :---: | :--- |
| **Nominatim** | Normalized query + limit | **30 days** | 90 days | City coordinates rarely change; protects 1 req/sec policy |
| **Nager.Date** | `countryCode:year` | **7 days** | 30 days | Annual public holiday schedules are highly stable |
| **Open-Meteo** | Coords rounded to `0.01°` (~1.1 km) | **30 min** | 24 hours | Teammates in the same metro share one forecast cache entry |

- **L1 + L2 tiers**: Sub-millisecond bounded LRU memory cache backed by persistent Supabase `api_cache` table (or `.local-data/store.json` in zero-config dev mode).
- **Singleflight coalescing**: Concurrent cache misses for the same key share a single upstream HTTP call.
- **Stale-on-error fallback**: If an upstream times out, returns `5xx`, or trips its circuit breaker after TTL expiry, Meridian serves the retained stale snapshot flagged `freshness: "stale"` and surfaces a non-blocking degradation banner in the UI.

### 3. Rate Limiting, Retries & Circuit Breaking
- **Nominatim 1 req/sec compliance**: `MinIntervalRateLimiter` serializes outbound Nominatim requests with a minimum **1,100 ms** spacing across concurrent callers (cache hits bypass the queue).
- **Inbound API protection**: Sliding-window rate limiter returns `429 Too Many Requests` with `Retry-After` headers under burst load.
- **Resilient HTTP client**: `fetchUpstreamJson` applies per-attempt `AbortController` timeouts, exponential backoff + full jitter, `Retry-After` parsing, fast-fail on non-retryable `4xx`, and per-provider `CLOSED → OPEN → HALF_OPEN` circuit breakers.

### 4. Runtime Contract Validation with Zod
- All inbound query params & JSON payloads (`src/server/schemas/api.ts`) and all upstream external API responses (`src/server/schemas/external.ts`) are parsed with **Zod** before application logic consumes them, guarding against upstream schema drift (e.g. mismatched Open-Meteo daily/hourly array lengths or out-of-range coordinates).

### 5. Domain Edge Cases Solved Properly
- **Cross-midnight holiday detection**: Scheduling `20:00 UTC` on Dec 31 resolves to `2027-01-01 05:00` in `Asia/Tokyo` and immediately flags Japan's New Year's Day national holiday.
- **ISO 3166-2 regional subdivision matching**: Nominatim's `ISO3166-2-lvl4` (e.g. `GB-ENG`, `US-CA`, `DE-BE`) is stored per teammate so a Scotland-only bank holiday (`GB-SCT`) does not falsely flag a London teammate.
- **DST transition awareness (`Temporal.ZonedDateTime`)**: Uses `Temporal.ZonedDateTime.from(..., { disambiguation: 'reject' })` to detect skipped or repeated clock hours during Spring Forward / Fall Back transitions and warns managers while resolving safely via `compatible` disambiguation.
- **Graceful partial country coverage**: Countries unsupported by Nager.Date (such as `IN`) return `supported: false` with a clear informational note without interrupting geocoding, timezone mapping, or severe weather checks.

---

## Live Telemetry & Showcase Features
- **Timezone Overlap Matrix**: 24-hour interactive team timeline with live `Temporal` clocks, golden overlap window detector, weather severity chips, and click-to-check scheduling.
- **Meeting Clash Analyzer**: Instant readiness score (0–100), holiday + severe weather (WMO thunderstorm/blizzard/freezing-rain/extreme wind & temperature) + off-hours diagnostics, 1-click edge-case scenario presets (cross-midnight NYE → Tokyo, DST skipped hour), and top-3 conflict-free alternative slot recommendations.
- **90-Day Holiday Radar**: Chronological distributed holiday feed linking scheduled meetings that clash with upcoming public holidays.
- **API Health & Cache Inspector** (`GET /api/health`): Inspect live cache hit rates, upstream latencies, retry counts, circuit breaker states, Nominatim throttle queue stats, and active cache keys with TTL countdowns directly inside the app.

---

## Quick Start

### 1. Zero-Config Local Mode (Runs Immediately)
No API keys or external database are required to evaluate Meridian locally. When `SUPABASE_URL` is omitted, Meridian automatically runs against a persistent atomic JSON file store (`.local-data/store.json`) pre-seeded with a 6-city distributed engineering team.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 2. Production Mode with Supabase PostgreSQL
1. Create a Supabase project and run [supabase/migrations/001_initial_schema.sql](supabase/migrations/001_initial_schema.sql) in the Supabase SQL Editor.
2. Copy `.env.example` to `.env.local` and supply your server-side credentials:

```bash
cp .env.example .env.local
```

```env
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
NOMINATIM_USER_AGENT=MeridianRemotePlanner/1.0 (https://github.com/your-handle/meridian-team-planner)
```

3. Restart the server — the storage badge in the top bar and `/api/health` will switch automatically to **Supabase PostgreSQL**.

---

## Scripts & Verification

```bash
npm test          # Run Vitest unit & integration suite (18 tests)
npm run typecheck # Strict TypeScript type checking
npm run lint      # ESLint (Next.js Core Web Vitals + TypeScript)
npm run build     # Production Next.js build
```

---

## API Endpoints

| Method | Route | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/overview` | Aggregated team members (enriched with weather + holidays), live-checked meetings, and 90-day holiday radar |
| `GET` | `/api/geocode?q=Toronto&limit=5` | Server-proxied Nominatim city search (1 req/sec queue + 30d TTL cache) |
| `GET` | `/api/holidays?countryCode=GB&year=2026` | Server-proxied Nager.Date public holidays (7d TTL cache) |
| `GET` | `/api/weather?lat=51.51&lon=-0.13` | Server-proxied Open-Meteo 16-day forecast + IANA timezone (30m TTL cache) |
| `GET / POST` | `/api/members` | List enriched team members or add a member (auto-geocodes & resolves IANA timezone) |
| `PATCH / DELETE` | `/api/members/[id]` | Update member working hours/details or remove member |
| `GET / POST` | `/api/meetings` | List or persist scheduled meetings with computed clash severity |
| `DELETE` | `/api/meetings/[id]` | Remove a scheduled meeting |
| `POST` | `/api/meetings/analyze` | Dry-run clash analysis + DST detection + top-3 conflict-free alternative slot suggestions |
| `GET` | `/api/health` | Live observability snapshot (storage mode, circuit breakers, cache hit rates, Nominatim limiter stats) |
