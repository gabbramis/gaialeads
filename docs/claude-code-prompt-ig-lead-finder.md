# Prompt for Claude Code: Instagram Lead Finder (Chrome extension), 0 to 100

You are building a new project from scratch in an empty repository. Read this whole prompt before writing anything. Work through the milestones in order, commit after each one, and do not stop for approval between milestones. Stop and ask only if you hit a real ambiguity that this prompt does not resolve.

## 1. Goal and context

I am building a Chrome extension (Manifest V3) called **Gaia Lead Finder** for my partner's marketing agency, **Gaia Studio** (Montevideo, Uruguay). Gaia offers social media management and content, plus web design (institutional sites, landing pages, online stores). The ideal customer profile (ICP) is **small businesses in Uruguay**: hair salons, barbershops, nail and beauty studios, aesthetics clinics, spas and similar.

The extension runs in the owner's own Chrome, logged into the owner's own Instagram account. It finds Instagram accounts that match the ICP, scores them, stores them in a local database, and shows them in a dashboard inside the extension.

**v1 scope is lead finding only:**

- A configurable search job that runs on a randomized schedule.
- A local database of candidates and leads.
- A dashboard (leads table, overview, logs, diagnostics).
- A settings panel (keywords, zones, filters, schedule, limits).

**Explicit non-goals for v1:** sending DMs or messages, follow/like/comment automation, any outreach, any backend or server, multi-account support, scraping follower lists, posting content, analytics or telemetry of any kind.

## 2. Hard constraints (non-negotiable)

1. **Everything stays local.** All data lives in the browser (IndexedDB via Dexie). The extension makes **no network requests of its own**. It only (a) observes responses to requests that the Instagram web page itself makes, and (b) drives the Instagram web UI the way a person would (typing in the search box, clicking results). It never replays, forges or modifies Instagram requests in v1.
2. **Never read, log or store** cookies, `csrftoken`, `fb_dtsg`, `lsd`, `jazoest`, request headers, or any auth material. Capture only the response bodies of the whitelisted operations listed in section 4, and persist only the parsed, normalized fields.
3. **Permissions:** `storage`, `alarms`, `scripting`, and host permission only for `https://www.instagram.com/*`. `notifications` may be an optional permission. No remote code, no CDN scripts, no `eval`.
4. **Do not touch the real Instagram while developing or testing.** You have no Instagram session. All tests use synthetic fixtures you write yourself (fake accounts, fake data) that follow the shapes in section 4. I will do the manual QA on real Instagram myself. Never put real account names or real people's data in fixtures.
5. **Fragility is expected.** Instagram's internal web API is undocumented and changes often. Everything that depends on it must live behind one adapter boundary (`src/adapters/instagram`), be parsed defensively, and be diagnosable (see section 8).
6. Do **not** create a `CLAUDE.md`. `AGENTS.md` is the single source of agent instructions.
7. **Never inject UI into instagram.com.** All UI lives in extension pages (options page and popup). Content scripts only observe and drive. This keeps the footprint on Instagram small and avoids Tailwind v4 `@property` conflicts with host-page CSS.

## 3. Tech stack

- TypeScript (strict, no `any`), pnpm.
- **WXT** (web extension framework, MV3) with React, **Tailwind CSS v4 and shadcn/ui** (components live in the repo, added with the shadcn CLI). Add the shadcn MCP server to the project's `.mcp.json` (command `npx`, args `shadcn@latest mcp`) and use it when building UI.
- Dexie + `dexie-react-hooks` for IndexedDB.
- zod for settings schemas and defensive parsing.
- TanStack Table for the leads table (shadcn data-table pattern). `react-hook-form` with the zod resolver for the settings forms (shadcn Form pattern).
- Vitest for tests. ESLint + Prettier. One command, `pnpm check`, runs typecheck, lint and tests.
- Ask before adding any dependency not listed here. Keep the dependency set small.
- When unsure how WXT behaves, read https://wxt.dev/llms-full.txt instead of guessing. Do the same with the official docs of any other library you are unsure about.
- UI language: **Spanish (es-UY)**. Code, comments, docs, commit messages: English. Follow system light/dark mode.

## 4. What I observed on Instagram's web app (2026-12-13)

Treat this as an **observed hypothesis to validate**, not a stable contract. Mark every Instagram-specific assumption as `ASSUMPTION` in `docs/ARCHITECTURE.md`.

**Transport.** The web app talks to `POST /api/graphql` using XHR, with an `application/x-www-form-urlencoded` body that includes `fb_api_req_friendly_name`, `doc_id` and `variables` (JSON string), plus session fields. Responses are JSON (they may occasionally be prefixed with `for (;;);`). `doc_id` values rotate, so **do not hardcode or depend on them**. Identify operations by `fb_api_req_friendly_name` where available and by the **response root key**. The old REST endpoint `/api/v1/users/web_profile_info/` returns 404, so do not use it.

**Operations to capture (whitelist, everything else is dropped immediately):**

1. **Search** (friendly name `PolarisSearchBoxRefetchableQuery`). Variables: `{ data: { context: "blended", include_reel, query, rank_token, search_session_id, search_surface: "web_top_search" }, hasQuery }`. Response root: `data.xdt_api__v1__fbsearch__topsearch_connection` with `users[]`, `hashtags[]`, `places[]`, `rank_token`. Each `users[]` item is `{ position, user: { pk, id, username, full_name, is_verified, search_social_context, profile_pic_url, ... } }`. A query returns only about 5 users. `full_name` often contains the business type and area (for example "Name | Hairdresser | Centro de Montevideo"). `search_social_context` can be text such as "Followed by x" or "24.5K followers".
2. **Profile** (friendly name `PolarisProfilePageContentQuery`, variable `id` is the user's `pk`). Response root `data.user` with, among many others: `pk`, `id`, `username`, `full_name`, `biography`, `biography_with_entities.entities`, `bio_links[]`, `external_url`, `external_lynx_url`, `follower_count`, `following_count`, `media_count`, `is_business`, `is_professional_account` (seen as null), `category` (may be an empty string), `should_show_category`, `city_name`, `address_street`, `zip`, `account_type`, `is_private`, `is_verified`, `latest_reel_media` (unix timestamp), `has_chaining`, `friendship_status`. **No public email or phone fields were observed**, so extract WhatsApp numbers, phones and emails from `biography` and `bio_links` with regexes.
3. **Similar accounts / chaining** (response root `data.xdt_api__v1__discover__chaining.users[]`, variables `module` and `target_id` = `pk`).
4. **User timeline** (response root `data.xdt_api__v1__feed__user_timeline_graphql_connection`, variables include `username`). Its inner shape was not inspected, so parse it defensively and use it only to derive the last post date and a rough posting frequency. This is optional and must degrade gracefully.

**UI driving (v1 strategy).** The extension does not replay requests. A driver in the Instagram tab does this: click the Search icon in the left nav (it opens `/explore/` with a search box), focus the box, type the query with random per-keystroke delays (60 to 180 ms), wait for the search response to be captured, then (if triage says so) click a result to open the profile (SPA navigation), wait for the profile response to be captured, dwell briefly, and go back. The page's own requests produce the data and the observer captures it. This avoids depending on `doc_id`s and relay variables.

**Selectors.** Use roles, aria-labels and visible text (Instagram's UI may be in English or Spanish), never hashed class names. Keep all selectors and text matchers in a single file, `src/adapters/instagram/selectors.ts`.

## 5. Features

### 5.1 Settings (zod schema with defaults, persisted, editable in the dashboard)

- `businessKeywords: string[]`. Default: peluquería, barbería, salón de belleza, uñas, estética, spa.
- `locations: string[]`. Default: Montevideo, Pocitos, Cordón, Centro, Ciudad Vieja, Punta Carretas, Carrasco, Malvín, Tres Cruces, Punta del Este, Maldonado, Colonia.
- `queryTemplate`, default `"{keyword} {location}"`. Combos are generated and rotated; the same combo is not repeated within `queryCooldownDays` (default 14).
- Filters: `followersMin` 200, `followersMax` 15000, `onlyBusiness` false, `requireUruguaySignal` true, `maxDaysSinceActivity` 60, `excludeVerified` true, `excludePrivate` true, `excludeKeywords` (default: oficial, franquicia, sucursales, mayorista), `minScore` 50.
- Triage: `triageEnabled` true. Before opening a profile, use the search result's `full_name`, `username` and `search_social_context` to skip obviously irrelevant candidates (no ICP keyword and no Uruguay signal). Record the skip reason.
- Snowball: `snowballEnabled` true, `snowballDepth` 1, `snowballMinScore` 70 (only expand from strong leads).
- Schedule: `windowStart` "09:00", `windowEnd` "22:00" (local time, IANA timezone stored, default from the browser), `paused` false.
- Limits: see 5.3. Quotas are overridable up to the hard caps.
- Actions: pause/resume, "Run a session now" (still obeys quotas and delays), reset ramp, clear all data, export/import JSON backup.

### 5.2 Scoring and tags (pure functions in `core/`, all weights stored in settings with these defaults)

Hard exclusions (the account is discarded, reason stored): private (if `excludePrivate`), verified (if `excludeVerified`), followers outside range, `excludeKeywords` match, no Uruguay signal when `requireUruguaySignal`, inactive beyond `maxDaysSinceActivity`.

Points (0 to 100, capped), with a `scoreBreakdown` stored per lead:

- Uruguay signal: +25. Sources: `city_name`, `address_street`, bio mentions of Uruguay, Montevideo, known barrios or departments, `+598`, or a mobile number in the Uruguayan format `09X XXX XXX`.
- Business keyword match in bio, `full_name` or `category`: +15.
- Followers in range: +10, and an extra +5 for 500 to 5000.
- `is_business` or non-empty `category`: +5.
- Recent activity (from `latest_reel_media` or last post): within 30 days +15, within 60 days +8.
- WhatsApp or phone found in bio or links: +10.
- **No real website:** +15 and tag `web`. "No real website" means empty `external_url`, or a link aggregator or booking widget (linktr.ee, linktree, beacons.ai, bio.link, lnk.bio, taplink, linkin.bio, wa.me, api.whatsapp.com, fresha.com, booksy, agendapro, calendly).
- Weak or irregular social presence: tag `redes` when `media_count < 40` or the last post is 14 to 60 days old; +8.
- Chain or franchise signals (several locations, "sucursales"): -20.

A lead is **qualified** when it passes the exclusions and `score >= minScore`. Non-qualified profiles are still stored with their reason so they are never re-fetched needlessly (re-fetch only after `refetchAfterDays`, default 60).

### 5.3 Scheduler (pure planning logic in `core/`, wired to `chrome.alarms` in the background)

The pattern must not be fixed or periodic. Plan each day in advance and persist the plan, because the MV3 service worker can be killed. On wake-up, reconcile against the persisted plan.

- Per day: 3 to 5 sessions at random times inside the allowed window. Each session lasts 10 to 25 minutes and performs 8 to 20 actions (a search or a profile open). Gaps between sessions: 45 to 180 minutes.
- Within a session: 6 to 20 s between actions; 10% of the time a long pause of 30 to 90 s; 3 to 10 s of dwell on a profile; occasional small scrolls.
- Daily quota jitter of ±25%. About 1 day in 7 is a randomly chosen day off.
- **Ramp** from install date (days 1 to 7: 20 searches / 30 profiles; days 8 to 14: 30 / 60; afterwards 40 / 90). **Hard caps** (never exceeded, not configurable above): 50 searches / 120 profiles per day. Chaining expansions count as profile opens.
- Never catch up missed sessions with a burst. If Chrome was closed, skip. Use one-shot alarms that schedule the next one, not periodic alarms.
- The RNG must be injectable (seeded) so the scheduler is testable.
- The extension manages one dedicated Instagram tab (open or reuse `https://www.instagram.com/explore/`). Verify and document how Instagram behaves when that tab is in the background; if unreliable, fall back to a dedicated minimized window and document the trade-off.

### 5.4 Safety and kill switch

Block and failure signals: a non-200 status or a GraphQL `errors` field on a whitelisted operation, navigation to a login or `/challenge/` URL, an "action blocked" or "try again later" dialog (English and Spanish texts, in `selectors.ts`), three consecutive searches returning zero users, or a parse-failure rate above a threshold.

Escalation ladder (persisted): 1st event pauses for 6 hours, 2nd pauses for 24 hours, 3rd disables everything until the user resumes manually. Show it clearly in the dashboard and popup (status banner, plus the action badge). Every stop has a typed `StopReason` and is written to the event log.

### 5.5 Dashboard (extension options page, full tab) and popup

- **Overview:** status (running, idle, paused, blocked), quota used today vs planned, next planned session, counts by lead status, a simple funnel (searches, candidates, opened, qualified).
- **Leads:** table with text search, filters (status, tag, score range, followers range, area), sorting, expandable row (bio, links, detected WhatsApp, phones and emails, score breakdown, source query), bulk status changes, notes, "open on Instagram", copy WhatsApp number. Statuses: `new`, `contacted`, `replied`, `discarded`, `won` (the user changes them manually; nothing is sent from here). Export CSV/JSON.
- **Settings:** the full panel from 5.1, with validation.
- **Logs and Diagnostics:** event log; for each whitelisted operation, when it was last captured, counts of successes and parse failures, and the missing field paths (never payload content).
- **Popup:** status, pause/resume, "Run a session now", link to the dashboard.
- **Demo mode** (`pnpm dev:demo`): seeds the DB with synthetic leads and a fake schedule so the whole UI can be developed and screenshot-tested without Instagram.

## 6. Data model (Dexie)

Define versioned schemas with migrations. Tables:

- `leads` (primary key `pk`): username, fullName, biography, externalUrl, bioLinks, followers, following, mediaCount, isBusiness, category, city, address, whatsapp[], phones[], emails[], uruguaySignals[], score, scoreBreakdown, tags[], status, notes, source `{ type: "search" | "chaining", query?, fromPk? }`, firstSeenAt, lastFetchedAt, lastPostAt?, exclusionReason?. Do **not** store raw payloads.
- `candidates` (pk, username, fullName, socialContext, queryId, seenAt, triage `pending | opened | skipped`, skipReason).
- `queries` (id, text, keyword, location, ranAt, usersReturned, newCandidates).
- `sessions` (id, plannedStart, startedAt, endedAt, plannedActions, doneActions, outcome, stopReason?).
- `quota` (date, searches, profiles, plannedSearches, plannedProfiles).
- `plan` (date, sessions[]), `events` (ts, level, code, message), `parseErrors` (ts, operation, missingPaths[]), `settings`, `state` (kill-switch ladder, pause-until, installedAt).

## 7. Code architecture rules

```
src/
  entrypoints/        # WXT entrypoints: background, content (isolated, driver), injected (MAIN world, observer), options, popup
  core/               # PURE logic: scoring, scheduler, triage, query generation, extraction regexes, kill-switch state machine. No chrome.* or DOM imports.
  adapters/instagram/ # ONLY place that knows Instagram: operations whitelist, zod parsers, driver, selectors, block detection
  db/                 # Dexie schema, migrations, repositories
  settings/           # zod schema, defaults, store
  messaging/          # typed message protocol between injected, content and background
  ui/                 # React components shared by options and popup
  test/fixtures/      # synthetic fixtures only
docs/
```

- The injected MAIN-world script patches `XMLHttpRequest` and `fetch` as a **read-only passthrough** (never alters requests or responses). It forwards only whitelisted operations to the content script via `window.postMessage`, which relays them to the background via `chrome.runtime`.
- Parsers use zod with permissive, nullable schemas, optional chaining and normalization to internal types. An unknown shape produces a recorded `parseErrors` entry (operation and missing paths only) and never throws into the scheduler.
- Orchestration (session runner) lives in the background and is a small, explicit state machine. The driver reports typed failures; the runner decides stop or continue.

## 8. Testing and quality bar

- Table-driven unit tests for scoring and exclusions; extraction regexes (Uruguayan mobile formats `09X XXX XXX`, `+598 9X XXX XXX`, `wa.me` links, emails, with noise); query generation (no repeats within cooldown); triage; the kill-switch ladder state machine.
- Scheduler tests with a seeded RNG asserting invariants: sessions inside the window, minimum gaps, action counts within bounds, quota never exceeded, hard caps, ramp by day, a day off occurs at the expected rate, no two days with identical start times across a long simulation.
- Parser tests against synthetic fixtures, including missing and nullable fields, `for (;;);` prefixes and unexpected extra fields.
- Use WXT's Vitest plugin and its `fakeBrowser` for anything that touches `browser.*` APIs (check the WXT unit-testing guide for the current import path).
- `pnpm check` must pass at every milestone. Keep the core coverage high.

## 9. Documents you must create

### `AGENTS.md` (repo root, under about 150 lines, concise and actionable)

Project overview and purpose; exact commands (install, dev, dev:demo, build, check, test); directory map; code conventions (strict TS, no `any`, named exports, Conventional Commits); the architectural rules in section 7; the **safety rules** in section 2 as "never do" items; how to handle an Instagram change (update the synthetic fixture, then the parser, then the tests; never loosen the whitelist); testing rules; "ask before adding dependencies"; the no-injected-UI rule; a pointer to https://wxt.dev/llms-full.txt for WXT questions and to the shadcn MCP server for UI work; a definition of done per change.

### `docs/ARCHITECTURE.md`

Components and responsibilities with a Mermaid diagram of the data flow (page, injected observer, content script, background, Dexie, dashboard); the message protocol types; the DB schema; the scheduler algorithm (planning, ramp, jitter, reconcile after service-worker restart); the kill-switch state machine; the scoring rubric with default weights; the Instagram adapter contracts from section 4, each marked `ASSUMPTION`; a risks section (Instagram ToS, account restriction risk, fragility, MV3 lifecycle, background-tab behavior); open questions; and a short decisions log.

Also add a short `README.md` with setup, "load unpacked" instructions, and a **manual QA checklist** for me to run on real Instagram (first-run, one search, one profile capture, block-signal handling, schedule plan inspection).

## 10. Milestones (commit after each, `pnpm check` green)

- **M0:** scaffold the WXT project, tooling, `AGENTS.md`, `docs/ARCHITECTURE.md`.
- **M1:** `core/` logic with tests (settings schema and defaults, query generation, extraction, scoring, triage, scheduler, kill-switch state machine).
- **M2:** Dexie layer, repositories, settings store, demo seed.
- **M3:** dashboard (all pages) and popup, fully working in demo mode.
- **M4:** Instagram adapter: injected observer, whitelist, parsers with fixtures, messaging, driver, block detection, background session runner wired to `chrome.alarms`, diagnostics page.
- **M5:** hardening: logs, backup/import, edge cases, README and manual QA checklist, final review of the section 2 constraints against the code.

When you finish, summarize what exists, what is untested against real Instagram (everything in `adapters/instagram`), and the first three things I should verify manually.
