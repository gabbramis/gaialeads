# Gaia Lead Finder

Chrome extension (MV3) for Gaia Studio. It runs in the owner's own Chrome, logged into the owner's
own Instagram, finds small Uruguayan beauty businesses (salons, barbershops, nails, aesthetics,
spas), scores them and keeps them in a local database. v1 only finds leads: it never sends DMs,
follows, likes, comments or posts, and it has no backend or telemetry.

Architecture, contracts and assumptions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Agent
instructions: [AGENTS.md](AGENTS.md).

## Setup

Requirements: Node 22+, pnpm 10+, Google Chrome.

```sh
pnpm install
pnpm check        # typecheck + lint + tests
pnpm build        # real build  -> .output/chrome-mv3
pnpm build:demo   # demo build  -> .output/chrome-mv3-demo (synthetic data, never touches Instagram)
```

For development, `pnpm dev` (real) or `pnpm dev:demo` (demo) opens a Chrome instance with the
extension loaded and reloads it on changes.

## Load unpacked

1. Run `pnpm build`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `.output/chrome-mv3` folder.
4. Pin the extension. The popup shows the status; **Abrir panel** opens the dashboard.
5. After every new build, click the reload icon on the extension card.

The demo build (`.output/chrome-mv3-demo`) can be loaded the same way to look at the UI with
synthetic data. Do not load both at once.

## Manual QA checklist (real Instagram)

Everything that talks to Instagram (`src/adapters/instagram` and `src/background`) is based on
**assumptions** about Instagram's web app and has never run against the real site. Run this list
before trusting it, and write down what you see. If something fails, see "When Instagram changes"
in `AGENTS.md`.

Before starting: log into Instagram in this Chrome profile; open the dashboard → **Configuración** and
check the time window, timezone and that the window includes the current time.

### 1. First run

- [ ] Load the real build. No errors on the extension card (`chrome://extensions` → "Errors").
- [ ] Dashboard → **Resumen**: status "En espera", ramp day 1,
      a plan for today (or "día libre").
- [ ] **Registros** shows `plan_created`. **Configuración → Acciones**: export a backup; it downloads a
      JSON file.
- [ ] Popup opens and shows the same status.

### 2. One search

- [ ] Optional, to keep it short: in **Configuración**, set "Búsquedas por día" to 2 and "Perfiles por
      día" to 3, save.
- [ ] Click **Ejecutar una sesión ahora**. A new Instagram tab opens in the background at
      `/explore/`; the badge shows `ON`.
- [ ] Switch to that tab and watch: the search panel opens and a query such as "peluquería
      Pocitos" is typed one character at a time.
- [ ] **Diagnóstico**: `search` shows a recent capture and successes > 0, parse failures 0.
- [ ] **Registros → Historial de sesiones** shows the session as "En curso"; the overview funnel counts the search.
- [ ] If the search panel never opens or nothing is typed: note the visible aria-labels of the
      Search icon and input (DevTools → Elements) and compare with `selectors.ts`.

### 3. One profile capture

- [ ] During the same session a result is clicked and a profile opens (or its username is typed
      and clicked). The tab stays on the profile for a few seconds and then goes back.
- [ ] **Diagnóstico**: `profile` shows a success. "Campos faltantes" lists only optional fields,
      if any.
- [ ] **Leads**: the account appears (qualified or not), with bio, links, detected WhatsApp/phones,
      score breakdown and source query. "Abrir en Instagram" opens the right profile.
- [ ] For a strong lead (score ≥ 70) "similar accounts" may open; `chaining` should show a
      success and new candidates should appear with source "similares de …".
- [ ] Check whether `timeline` is ever captured. If not, the last-post date stays empty and
      activity relies on stories (`latest_reel_media`): acceptable, but note it.

### 4. Block-signal handling

Do not try to trigger a real block. Instead:

- [ ] Log out of Instagram in a normal tab, then **Ejecutar una sesión ahora**. The session must
      stop with "Sesión de Instagram cerrada", the kill switch goes to level 1 (paused 6 h), the
      banner and the badge (`II`) show it, and **Registros** has a `block_signal` /
      `session_end` entry.
- [ ] **Reanudar** clears the pause. Log back in.
- [ ] Optional: turn on **Configuración → Avisos** and repeat; a system notification appears.
- [ ] While a session runs, close the managed Instagram tab: the session stops with "Pestaña de
      Instagram no disponible" (not a block signal; no kill-switch escalation).
- [ ] While a session runs, click **Detener la sesión**: it stops with "Detenida por el usuario".
- [ ] If you ever see a real "Action blocked" / "Try again later" dialog or a `/challenge/` page:
      stop testing for the day, confirm the session stopped with the matching reason, and keep
      the extension paused for at least 24 hours.

### 5. Schedule plan inspection

- [ ] **Resumen** shows today's plan: 3 to 5 sessions inside the window (or a day off), 10 to 25
      minutes each, 45 to 180 minutes apart, with the next planned start.
- [ ] Leave Chrome open through a planned start: the session starts within a minute of the planned
      time without clicking anything, in the background tab.
- [ ] Close Chrome before a planned session and reopen it after: that session is marked
      "Salteada" and is not caught up.
- [ ] Next day: a new plan exists, ramp day advanced, quotas differ (±25% jitter).
- [ ] Watch a 20-minute session with the managed tab in the background (you working in another
      tab). If typing or clicks stall while hidden, switch **Configuración → Modo de pestaña** to
      "Ventana dedicada" and repeat. Record the result in `docs/ARCHITECTURE.md` (background tab
      ASSUMPTION).

## Privacy and safety

- All data stays in this browser (IndexedDB). The extension makes no network requests of its own.
- It only reads responses that Instagram's own page receives for four whitelisted operations
  (search, profile, similar accounts, posts), parses them in the page and keeps normalized fields.
- It never reads cookies, tokens or request headers, and never stores raw responses.
- Hard caps: 50 searches and 120 profile opens per day, never configurable above that.
