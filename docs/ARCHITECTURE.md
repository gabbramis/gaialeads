# Architecture

Gaia Lead Finder is a Chrome MV3 extension built with WXT, React, Tailwind v4, shadcn/ui, Dexie and zod. Everything runs locally in the owner's browser. There is no backend and no telemetry.

Anything marked **ASSUMPTION** describes Instagram's undocumented web app as observed on 2026-12-13. Treat it as a hypothesis that the manual QA checklist (README) must validate.

## 1. Components and data flow

```mermaid
flowchart LR
  subgraph IG["instagram.com managed tab"]
    Page["Instagram web app<br/>(XHR/fetch to /api/graphql)"]
    Obs["observer.js<br/>MAIN world<br/>read-only XHR/fetch passthrough<br/>whitelist + parse + normalize"]
    CS["instagram.content<br/>ISOLATED world<br/>driver + relay + block watcher"]
    Page -- responses --> Obs
    Obs -- window.postMessage<br/>(normalized capture) --> CS
  end
  subgraph BG["background service worker"]
    Router["capture router"]
    Runner["session runner<br/>(state machine)"]
    Alarms["alarms + day plan<br/>reconcile"]
    KS["kill switch"]
  end
  DB[("IndexedDB (Dexie)")]
  UI["options dashboard + popup<br/>(React, useLiveQuery)"]
  CS -- runtime.sendMessage --> Router
  Runner -- tabs.sendMessage<br/>(driver commands) --> CS
  CS -- typed DriverResult --> Runner
  Router --> Runner
  Runner --> DB
  Alarms --> Runner
  KS --> Runner
  UI -- live queries --> DB
  UI -- commands (pause, run now, ...) --> BG
```

| Component      | Location                                                             | Responsibility                                                                                                                                                                                                              |
| -------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Observer       | `src/entrypoints/observer.ts` + `src/adapters/instagram/observer.ts` | Patches XHR/fetch as a passthrough in the MAIN world of the managed tab only. Identifies whitelisted operations, parses and normalizes them, posts only normalized data to the content script.                              |
| Content script | `src/entrypoints/instagram.content.ts`                               | Relays captures to the background; executes driver commands (open search, type one character, click a result, back, scroll, expand similar accounts, probe); watches for login/challenge URLs and "action blocked" dialogs. |
| Background     | `src/entrypoints/background.ts` + `src/background/*`                 | Alarms, day plan, reconcile after restart, session runner, capture routing, kill switch, badge, UI commands.                                                                                                                |
| Core           | `src/core/*`                                                         | Pure logic: settings-independent algorithms for scoring, extraction, triage, query rotation, scheduling, kill switch, next-action decision.                                                                                 |
| DB             | `src/db/*`                                                           | Dexie schema and migrations, repositories, backup/import.                                                                                                                                                                   |
| UI             | `src/entrypoints/options`, `src/entrypoints/popup`, `src/ui/*`       | Dashboard (overview, leads, settings, logs, diagnostics) and popup. Reads Dexie with `useLiveQuery`, sends commands to the background.                                                                                      |

Both scripts are injected only into the single tab the extension manages (`scripting.executeScript`), never into the user's other Instagram tabs. Nothing is rendered inside instagram.com.

## 2. Message protocol

Defined in `src/messaging/protocol.ts` (zod-validated at every boundary).

- **Observer → content** (`window.postMessage` to the page's own origin, `{ __gaia: 'gaia-lead-finder/capture', capture }`): `Capture = { operation: 'search' | 'profile' | 'chaining' | 'timeline', ok: boolean, status: number, hints: { query?, userId?, username?, targetId? }, data?: normalized, missingPaths?: string[], graphqlErrors?: boolean, capturedAt }`.
- **Content → background** (`runtime.sendMessage`): `{ type: 'capture', capture }`, `{ type: 'blockSignal', reason }`, `{ type: 'contentReady', url }`.
- **Background → content** (`tabs.sendMessage`): `{ type: 'driver', command }` where `command` is one of `probe`, `openSearch`, `clearSearch`, `typeChar {char}`, `clickResult {username}`, `back`, `scroll {dy}`, `expandChaining`. Response: `DriverResult = { ok: true, ... } | { ok: false, failure: DriverFailure }`.
- **UI → background** (`runtime.sendMessage`, `{ channel: 'ui', command }`, accepted only from extension pages): `pause`, `resume`, `runNow`, `stopSession`, `resetRamp`, `clearData`, `settingsChanged` (re-plans the rest of today). Backup import runs in the dashboard itself against Dexie. Response `{ ok, error? }`.

Typing is driven one character per message from the background so that keystroke timing is not subject to timer throttling in a hidden tab.

## 3. Database schema (Dexie, `gaia-lead-finder`, version 1)

| Table         | Key / indexes                                                     | Content                                                                                                                                                                                                                    |
| ------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `leads`       | `pk`, `username`, `status`, `score`, `qualified`, `lastFetchedAt` | Every fetched profile (qualified or not): normalized profile fields, extracted contacts, `uruguaySignals`, `score`, `scoreBreakdown`, `tags`, `status`, `notes`, `source`, `exclusionReason`, timestamps. No raw payloads. |
| `candidates`  | `pk`, `username`, `triage`, `seenAt`                              | Accounts seen in search/chaining results with triage state `pending                                                                                                                                                        | opened | skipped`and`skipReason`. |
| `queries`     | `++id`, `text`, `ranAt`                                           | Query history for rotation and the funnel.                                                                                                                                                                                 |
| `sessions`    | `id`, `plannedStart`                                              | Planned and executed sessions with outcome and `stopReason`.                                                                                                                                                               |
| `quota`       | `date`                                                            | Per-day used and planned searches / profile opens.                                                                                                                                                                         |
| `plan`        | `date`                                                            | Persisted day plan (sessions with start times).                                                                                                                                                                            |
| `events`      | `++id`, `ts`, `level`, `code`                                     | Event log (also every stop).                                                                                                                                                                                               |
| `parseErrors` | `++id`, `ts`, `operation`                                         | Operation + missing field paths. Never payload content.                                                                                                                                                                    |
| `opStats`     | `operation`                                                       | Diagnostics per operation: last capture, successes, parse failures, last missing paths.                                                                                                                                    |
| `settings`    | `id` (`'current'`)                                                | Validated settings object.                                                                                                                                                                                                 |
| `state`       | `id` (`'current'`)                                                | Install date, ramp start, kill-switch ladder, active session checkpoint, managed tab id.                                                                                                                                   |

Migrations are added as new `db.version(n)` blocks with `upgrade()` functions; never edit an existing version.

## 4. Scheduler

Pure planning lives in `src/core/scheduler.ts`; `src/background/alarms.ts` wires it to `chrome.alarms`.

1. **Plan per local day** (IANA timezone from settings, default from the browser). At the first wake-up of a day, `planDay()` produces and persists a `DayPlan`:
   - ~1 day in 7 is a random day off (no sessions).
   - Quota = override (if set) or ramp by days since `rampStart` (days 1–7: 20 searches / 30 profiles; 8–14: 30 / 60; then 40 / 90), times a ±25% jitter, clamped to the **hard caps** 50 / 120.
   - 3–5 sessions, each 10–25 min with 8–20 planned actions, separated by 45–180 min gaps, placed inside the allowed window (default 09:00–22:00). If they do not fit, the session count is reduced. The block is shifted by a random offset inside the window. If the plan is made mid-day, only the remaining window is used.
2. **Alarms**: one-shot alarms only. `gaia-next` fires at the next planned session start (or the next day boundary to plan tomorrow). Each handler schedules the next one.
3. **Reconcile** (on startup, install, alarm, or any wake-up): load the plan; sessions whose start is more than a grace period (10 min) in the past and still `planned` are marked `skipped` (never caught up); a session inside its grace window starts; a session left `running` by a killed service worker is resumed if its deadline has not passed, otherwise closed as `interrupted`.
4. **Within a session**: 6–20 s between actions, 10% chance of a 30–90 s pause, 3–10 s dwell on profiles, occasional small scrolls, 60–180 ms per keystroke. During a session a watchdog alarm is re-armed at every step so a killed service worker resumes.
5. Quotas are checked before every action. "Run a session now" creates an ad-hoc session that still obeys quotas, delays, window, pause and kill switch.

All randomness comes from an injectable seeded `Rng` (`src/core/rng.ts`), so tests are deterministic.

## 5. Kill switch

State (persisted in `state`): `{ level: 0..3, pausedUntil, disabled, lastEventAt, history[] }`.

```mermaid
stateDiagram-v2
  [*] --> Active
  Active --> Paused6h: block event (level 1)
  Paused6h --> Active: 6 h elapsed
  Active --> Paused24h: block event at level 1 (level 2)
  Paused24h --> Active: 24 h elapsed
  Active --> Disabled: block event at level 2 (level 3)
  Disabled --> Active: manual resume (level stays 2)
```

Block events: non-200 status or GraphQL `errors` on a whitelisted operation, navigation to a login or `/challenge/` URL, an "action blocked" / "try again later" dialog, three consecutive searches with zero users, or a parse-failure rate above the threshold within a session. The level decays by one after 7 days without events. Status and badge show it (`!` red when disabled, `II` when paused).

## 6. Scoring rubric (defaults, all weights editable in settings)

Hard exclusions (stored as `exclusionReason`): private, verified, followers outside `[followersMin, followersMax]`, `excludeKeywords` match, no Uruguay signal when `requireUruguaySignal`, inactive longer than `maxDaysSinceActivity`, not a business when `onlyBusiness`.

| Signal                                                                        | Points                     |
| ----------------------------------------------------------------------------- | -------------------------- |
| Uruguay signal (city/address/bio/name mentions, `+598`, `09X XXX XXX` mobile) | +25                        |
| Business keyword in bio, name or category                                     | +15                        |
| Followers in range                                                            | +10 (+5 more for 500–5000) |
| `is_business` or non-empty category                                           | +5                         |
| Activity within 30 days / 60 days                                             | +15 / +8                   |
| WhatsApp or phone found                                                       | +10                        |
| No real website (empty or link aggregator / booking widget)                   | +15, tag `web`             |
| Weak social presence (`media_count < 40` or last post 14–60 days old)         | +8, tag `redes`            |
| Chain or franchise signals                                                    | −20                        |

Score is clamped to 0–100. Qualified = not excluded and `score >= minScore` (default 50). Profiles are not re-fetched before `refetchAfterDays` (default 60).

## 7. Instagram adapter contracts

All of this is **ASSUMPTION** (observed 2026-12-13, unverified by automated tests against the real site).

- **ASSUMPTION — transport.** The web app calls `POST /api/graphql` (also accepted: `/graphql/query`) via XHR or fetch with a form-urlencoded body containing `fb_api_req_friendly_name`, `doc_id`, `variables` (JSON). Responses are JSON, possibly prefixed with `for (;;);`. `doc_id`s rotate and are never used.
- **ASSUMPTION — what the observer reads from requests.** Only `fb_api_req_friendly_name` and, from `variables`, the hint fields `data.query`, `id`, `username`, `target_id`. Nothing else is read; nothing from the request is stored.
- **ASSUMPTION — search.** Friendly name `PolarisSearchBoxRefetchableQuery`; root `data.xdt_api__v1__fbsearch__topsearch_connection` with `users[] = { position, user: { pk, id, username, full_name, is_verified, search_social_context, profile_pic_url } }`. About 5 users per query. Searches fire while typing, so the runner only accepts the capture whose `variables.data.query` equals the full typed query.
- **ASSUMPTION — profile.** Friendly name `PolarisProfilePageContentQuery`; root `data.user` with `pk, username, full_name, biography, bio_links[], external_url, follower_count, following_count, media_count, is_business, category, city_name, address_street, zip, is_private, is_verified, latest_reel_media`. No public email/phone fields; contacts are extracted from bio and links.
- **ASSUMPTION — chaining.** Root `data.xdt_api__v1__discover__chaining.users[]`, variables `module`, `target_id`. Triggered by the "similar accounts" button on a profile.
- **ASSUMPTION — timeline.** Root `data.xdt_api__v1__feed__user_timeline_graphql_connection`; inner shape unknown. Parsed defensively for `taken_at` timestamps (edges/node or items). Optional; failures degrade to "unknown last post".
- **ASSUMPTION — UI driving.** Search icon in the left nav (aria-label "Search"/"Buscar") opens a search box (aria-label/placeholder "Search input"/"Search"/"Buscar"); results are links to `/<username>/`; clicking a result performs SPA navigation that triggers the profile query; `history.back()` returns. React inputs accept programmatic value set + `input` event.
- **ASSUMPTION — block UI.** Login redirects go to `/accounts/login`, checkpoints to `/challenge/`, and blocks show a dialog with texts such as "Action Blocked", "Try Again Later", "Acción bloqueada", "Vuelve a intentarlo más tarde" (all in `selectors.ts`).
- **ASSUMPTION — background tab.** Instagram keeps issuing XHRs and React keeps rendering when the managed tab is hidden. The driver avoids page timers for pacing. If this proves unreliable, set "Modo de pestaña" to "Ventana dedicada" (a separate, minimized window; trade-off: an extra window in the taskbar, and minimized windows are also hidden, so it mostly helps by isolating the tab from the user's browsing).

### Session runner (background)

`src/background/runner.ts` runs one session at a time:

1. **Preflight**: reuse or open the managed tab (`tabMode`: background tab or separate window), put it in its own purple tab group titled `GLF-HH:MM` (session start, best effort; title and color need the `tabGroups` permission), inject both scripts, `probe` the page. Logged out / challenge / blocked dialog stop the session with the matching block reason.
2. **Loop**: `decideNextAction` (core) picks `openProfile` (pending candidates first, while results are fresh), `search`, or a typed stop. After each step: driver-failure streak, parse-failure rate, checkpoint to `state.activeSession`, optional small scroll, 6–20 s pause (10% chance of 30–90 s).
3. **Search**: next query by rotation → open search → clear → type one char at a time → wait for the search capture whose `variables.data.query` equals the typed text (ends the wait at once). If responses carry no query hint, the latest search response since typing began is used after a 2 s settle window for a newer one; the 12 s timeout only applies when nothing arrives. Counts one search. Results are triaged into `candidates`. When the search left new candidates on screen, the pause before clicking one is 2–6 s (a glance at the results) instead of the usual 6–20 s, and there is no scroll in between.
4. **Open profile**: click the result if it is on screen; otherwise type the username into the search box and click it. Either way it counts as **one profile open** (the username lookup is part of opening it, not a query search). Wait for the profile capture (matched by pk/username), dwell 3–10 s, maybe scroll (timeline), score, upsert, `back`.
5. **Snowball**: for qualified leads with score ≥ `snowballMinScore` and depth < `snowballDepth`, open "similar accounts" (counts as one profile open) and triage those users with `source.type = 'chaining'`.
6. **Finish**: session record, plan status, event log, kill-switch escalation for block reasons, optional notification, close the managed tab (and its group), then the planner re-arms the next alarm.

Block signals: any non-200 status or a GraphQL `errors` field on a whitelisted operation (aborted requests with status 0 are ignored by the observer), login/challenge URLs, "action blocked" dialogs, 3 consecutive zero-result searches, parse-failure rate > 50% (after 4 captures). Non-block stops: 3 consecutive driver failures (`driver_error`), tab closed (`tab_unavailable`), user pause/stop, window end, time or actions done, quota reached.

MV3 lifecycle: a 20 s keepalive (`runtime.getPlatformInfo`) runs during sessions; a 1-minute watchdog alarm wakes the planner, which resumes a checkpointed session after a worker restart (if still inside its deadline and window) or closes it as `interrupted`.

## 8. Risks

- **Instagram Terms of Use.** Automated access and data collection may violate Instagram's terms even at low volume and only on public business profiles. The owner accepts this risk; the design minimizes footprint (human pacing, hard caps, no outreach, stop on any block signal).
- **Account restriction.** Instagram may rate-limit, challenge or restrict the owner's account. The kill switch escalates pauses and finally disables everything; the ramp starts slow.
- **Fragility.** The internal API and DOM change often. All of it sits behind `src/adapters/instagram` with defensive parsing and per-operation diagnostics.
- **MV3 lifecycle.** The service worker can be killed at any time. Plans and session checkpoints are persisted; a watchdog alarm resumes running sessions; missed sessions are skipped.
- **Background-tab behavior.** Hidden tabs throttle timers and may defer rendering (see the ASSUMPTION above).
- **Untrusted page messages.** Any script on instagram.com can `postMessage` a fake capture. The content script validates every message with zod, the background accepts captures only from the managed tab during a session, and captures only feed leads (no code paths, no permissions). Worst case: a junk lead row.
- **Data quality.** Uruguay detection and keyword matching are heuristics; false positives and negatives are expected.

## 9. Open questions

- Does a profile opened via SPA navigation always fire `PolarisProfilePageContentQuery`, or is it sometimes served from the Relay cache (then the runner records `profile_not_captured`)?
- Does the search box survive `history.back()` from a profile, or must it be reopened every time (current behavior: try clicking the result first, then reopen search and type the username)?
- Should the username lookup used to open a candidate count against the search cap? Current decision: it counts as a profile open (see section 7).
- Exact selector for the "similar accounts" button in Spanish and English UIs.
- Does Instagram behave reliably in a hidden tab for 25-minute sessions?
- Is `latest_reel_media` (stories) a good enough activity proxy when the timeline cannot be parsed?

## 10. Decisions log

- **2026-12-13** — Observer injected only into the managed tab via `scripting.executeScript` (not a manifest content script) to keep the footprint off the user's normal browsing. Trade-off: requests made before injection are not seen, which does not matter because the extension only needs responses to its own UI actions.
- **2026-12-13** — Parsing and normalization happen inside the MAIN-world observer, so raw response bodies never leave the page realm.
- **2026-12-13** — Keystrokes are sent one per message from the background (whose timers are not throttled) instead of timed inside the page.
- **2026-12-13** — Non-qualified profiles are stored in `leads` with `qualified: false` and an `exclusionReason`, so they are not re-fetched before `refetchAfterDays`.
- **2026-12-13** — Captures are accepted only from the managed tab during an active session; manual browsing is never recorded.
- **2026-12-13** — Kill-switch level decays by one after 7 days without block events; manual resume from "disabled" keeps level 2.
- **2026-12-13** — Added an `opStats` table (not in the original brief) for the diagnostics page.
- **2026-12-13** — TypeScript pinned to 6.0 because typescript-eslint does not support 7.x yet.
- **2026-12-13** — TanStack Table pinned to v8: v9 changed the API that the shadcn data-table pattern relies on.
- **2026-12-13** — "Run a session now" respects the time window, the user pause and the kill switch; it is just an extra session in today's plan.
- **2026-12-13** — Added `user_stopped` stop reason for the dashboard "stop session" button (not a block signal).
- **2026-12-13** — Optional fields missing from an otherwise usable response are recorded as "soft" missing paths in diagnostics without counting as parse failures.
- **2026-12-13** — Added `happy-dom` (driver DOM tests) and `fake-indexeddb` (runner and planner tests against Dexie) as dev dependencies. Runner tests drive a scripted fake tab (`src/test/fakeInstagram.ts`) with a `timeScale` option that shortens pacing delays; they still say nothing about real Instagram.
- **2026-12-13** — Deviation from the brief's 6–20 s between actions: between a search and clicking one of its fresh results the pause is 2–6 s, because a person clicks a result right after reading the list. Field testing showed the long wait looked unnatural.
- **2026-12-13** — The managed tab lives in a purple tab group titled `GLF-HH:MM` so the owner can tell it apart, and it is closed when the session ends (also when a stale checkpoint is closed). Only a tab still on instagram.com is closed, so a stale tab id never closes another of the owner's tabs. Adds the `tabGroups` permission (no install warning).
