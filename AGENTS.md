# AGENTS.md

Single source of instructions for coding agents in this repo. Do not create `CLAUDE.md`.

## Language

- **Talk to the user in Spanish, always.** Every message, question and summary addressed to the user is written in Spanish.
- **Everything in the repo is English:** code, identifiers, comments, docs, commit messages, branch names, PR text.
- The only Spanish inside the repo is user-facing UI copy (es-UY) and Spanish text matchers for Instagram's UI in `src/adapters/instagram/selectors.ts`.

## What this is

**Gaia Lead Finder** is a Chrome MV3 extension for Gaia Studio (Montevideo). It runs in the owner's Chrome, logged into the owner's Instagram, finds small Uruguayan beauty businesses (salons, barbershops, nails, aesthetics, spas), scores them and keeps them in a local IndexedDB. v1 is lead finding only: no DMs, follows, likes, comments, posting, backend, telemetry or multi-account.

## Commands

```sh
pnpm install        # also runs `wxt prepare`
pnpm dev            # Chrome with the extension loaded (real mode)
pnpm build          # production build in .output/chrome-mv3
pnpm check          # typecheck + lint + tests (must be green before every commit)
pnpm test           # vitest run
pnpm coverage       # vitest with v8 coverage
pnpm format         # prettier
```

## Directory map

```
src/
  entrypoints/        WXT entrypoints: background, instagram.content (isolated driver+relay),
                      observer (unlisted, MAIN world), options (dashboard), popup
  background/         session runner, alarms, capture router, badge (background-only glue)
  core/               PURE logic: scoring, scheduler, triage, queries, extraction, kill switch
  adapters/instagram/ ONLY place that knows Instagram: whitelist, parsers, driver, selectors, blocks
  db/                 Dexie schema, migrations, repositories, backup
  settings/           zod schema, defaults, store
  messaging/          typed message protocol (observer -> content -> background, UI -> background)
  ui/                 React components/pages shared by options and popup (shadcn in ui/components/ui)
  test/               synthetic fixtures, data generators and the fake Instagram tab (tests only)
docs/ARCHITECTURE.md  architecture, contracts, ASSUMPTIONs, risks, decisions
```

## Conventions

- TypeScript strict, **no `any`** (use `unknown` + zod). Named exports only (entrypoint/config default exports excepted).
- Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`).
- Small pure functions in `core/`; randomness always via an injected `Rng`; time always via a `now` argument.
- UI strings in Spanish (es-UY); follow system light/dark mode.
- Ask before adding any dependency. Keep the set small.

## Architecture rules

- `core/` imports nothing from `wxt`, `dexie`, `react`, `@/db`, `@/adapters`, and uses no DOM/chrome globals (ESLint enforces it).
- Everything Instagram-specific lives in `src/adapters/instagram`. Selectors and UI text matchers live only in `selectors.ts` (roles, aria-labels, visible text in English and Spanish; never hashed class names).
- The MAIN-world observer patches `XMLHttpRequest`/`fetch` as a **read-only passthrough**. It never alters requests or responses, and forwards only whitelisted operations, already parsed and normalized, via `window.postMessage`. The content script relays to the background via `browser.runtime`.
- Parsers use permissive zod schemas, normalize to internal types, and on unknown shapes record a `parseErrors` entry (operation + missing paths only). They never throw into the scheduler.
- The session runner lives in the background as a small explicit state machine. The driver reports typed failures; the runner decides stop or continue. Every stop has a typed `StopReason` written to the event log.
- Scheduling uses one-shot `chrome.alarms` and a persisted day plan. Never catch up missed sessions.
- **No UI is ever injected into instagram.com.** All UI lives in the options page and popup.

## Safety rules (never do)

- Never make network requests of our own. Only observe responses the Instagram page makes, and drive the UI like a person.
- Never replay, forge or modify Instagram requests. Never hardcode or depend on `doc_id`s.
- Never read, log or store cookies, `csrftoken`, `fb_dtsg`, `lsd`, `jazoest`, request headers or any auth material. The observer reads only `fb_api_req_friendly_name` and the whitelisted `variables` hint fields, nothing else.
- Never persist raw payloads. Persist only parsed, normalized fields.
- Never touch real Instagram from tests. While developing, real Instagram is only for the read-only research in "Building a new feature" below. Fixtures are synthetic; never put real accounts or real people's data in them.
- Never add permissions beyond `storage`, `alarms`, `scripting`, `tabGroups` (title and color of the managed tab's group), optional `notifications`, and host `https://www.instagram.com/*`. No remote code, no CDN scripts, no `eval`.
- Never exceed the hard caps (50 searches / 120 profile opens per day). Never add outreach features (DMs, follows, likes, comments).
- Never inject UI into instagram.com.

## Building a new feature

Before writing the script for a new Instagram-facing feature, research the real page instead of guessing:

1. Open a Chrome session (Claude in Chrome) with instagram.com open in the owner's logged-in account, and go to the screens the feature touches.
2. Inspect the page's HTML and accessibility tree (roles, aria-labels, visible text in English and Spanish) to design the selectors and the driver flow the user asked for.
3. Keep it read-only and short: browse like a person, a few pages only. No follows, likes, comments, DMs or posting; never read cookies, tokens or request headers; never copy real accounts or people's data into the repo.
4. Turn what you learned into synthetic fixtures, selectors in `selectors.ts`, driver/parser code and tests, then update the matching `ASSUMPTION` in `docs/ARCHITECTURE.md`.

## When Instagram changes

1. Update (or add) the synthetic fixture in `src/test/fixtures/instagram/` to the new shape (fake data only).
2. Update the parser in `src/adapters/instagram/parsers.ts` (and selectors in `selectors.ts` if the UI changed).
3. Update/add tests until `pnpm check` is green.
4. Update the matching `ASSUMPTION` in `docs/ARCHITECTURE.md`.

Never loosen the operations whitelist to make something work.

## Testing

- Vitest with WXT's plugin (`wxt/testing/vitest-plugin`) and `fakeBrowser` (`wxt/testing/fake-browser`) for anything touching `browser.*`.
- Table-driven tests for scoring, exclusions, extraction, triage, query generation and the kill switch.
- Scheduler tests use a seeded RNG and assert invariants (window, gaps, bounds, caps, ramp, day-off rate, no repeated patterns).
- Parser tests run against synthetic fixtures, including missing/null fields, `for (;;);` prefixes and extra fields.
- DOM code (driver) runs under `happy-dom`: add `// @vitest-environment happy-dom` at the top of the test file.
- Code that uses Dexie runs against `fake-indexeddb`: `import 'fake-indexeddb/auto'` first in the test file, and clear tables in `beforeEach`.

## Docs and tools

- WXT questions: read https://wxt.dev/llms-full.txt instead of guessing. Same for any library: official docs first.
- UI work: use the shadcn MCP server (configured in `.mcp.json`) and the shadcn CLI (`pnpm dlx shadcn@latest add <component>`). Components land in `src/ui/components/ui`; check their imports use `@/ui/lib/utils`.

## Definition of done (per change)

- `pnpm check` green; new logic has tests; no `any`.
- Safety rules above still hold (grep for new `fetch(`, permissions, storage of raw data).
- Instagram-facing changes update `docs/ARCHITECTURE.md` ASSUMPTIONs.
- UI copy in Spanish; code/docs/commits in English.
- One Conventional Commit per logical change.
- **After every modification or commit, run `pnpm build`** (real build into `.output/chrome-mv3`) so the owner can reload the unpacked extension in `chrome://extensions` and test the change. Report if the build fails.
