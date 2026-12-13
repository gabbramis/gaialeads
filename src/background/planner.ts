import { browser } from 'wxt/browser';
import { checkKillSwitch, decayKillSwitch } from '@/core/killSwitch';
import {
  manualSession,
  mergeReplan,
  nextWakeAt,
  planDay,
  reconcilePlan,
  type DayPlan,
} from '@/core/scheduler';
import { computeStatus } from '@/core/status';
import { dateKeyOf, isWithinWindow, MINUTE_MS, startOfNextDay } from '@/core/time';
import { db } from '@/db';
import { clearCollectedData } from '@/db/backup';
import { seedDemoData } from '@/db/demoSeed';
import { resetRamp, resumeEverything, setUserPaused } from '@/db/ops';
import { logEvent } from '@/db/repos/events';
import { setPlannedQuota } from '@/db/repos/quota';
import { getState, updateState } from '@/db/repos/state';
import type { StateRecord } from '@/db/schema';
import { isDemoMode } from '@/env';
import type { CommandResponse, UiCommand } from '@/messaging/protocol';
import type { Settings } from '@/settings/schema';
import { loadSettings } from '@/settings/store';
import { setBadge } from './badge';
import { freshRng } from './rng';
import { SessionRunner } from './runner';

export const NEXT_ALARM = 'gaia-next';
const rng = freshRng();
export const runner = new SessionRunner(rng, () => void wake('session_finished'));

let chain: Promise<void> = Promise.resolve();

/** Serializes wake-ups so two triggers never plan or start sessions concurrently. */
export function wake(trigger: string): Promise<void> {
  chain = chain
    .then(() => doWake())
    .catch(async (error: unknown) => {
      await logEvent('error', 'wake_failed', 'Error al planificar.', {
        trigger,
        detail: error instanceof Error ? error.message : String(error),
      });
    });
  return chain;
}

function planInput(settings: Settings, state: StateRecord, now: number) {
  const tz = settings.schedule.timezone;
  return {
    date: dateKeyOf(now, tz),
    timezone: tz,
    windowStart: settings.schedule.windowStart,
    windowEnd: settings.schedule.windowEnd,
    rampStart: state.rampStart,
    overrides: {
      searchesPerDay: settings.limits.searchesPerDay,
      profilesPerDay: settings.limits.profilesPerDay,
    },
    rng,
    now,
    notBefore: now,
  };
}

async function ensureTodayPlan(
  settings: Settings,
  state: StateRecord,
  now: number,
): Promise<DayPlan> {
  const today = dateKeyOf(now, settings.schedule.timezone);
  const existing = await db.plan.get(today);
  if (existing) return existing;
  const plan = planDay(planInput(settings, state, now));
  await db.plan.put(plan);
  await setPlannedQuota(today, plan.quota);
  await logEvent(
    'info',
    'plan_created',
    plan.dayOff ? 'Plan del día: día libre.' : `Plan del día: ${plan.sessions.length} sesiones.`,
    { date: today, searches: plan.quota.searches, profiles: plan.quota.profiles },
  );
  return plan;
}

async function refreshBadge(settings: Settings, state: StateRecord, now: number): Promise<void> {
  const { status } = computeStatus({
    userPaused: settings.schedule.paused,
    killSwitch: state.killSwitch,
    sessionActive: runner.isRunning(),
    now,
  });
  await setBadge(status);
}

async function doWake(): Promise<void> {
  const now = Date.now();
  const settings = await loadSettings();
  const tz = settings.schedule.timezone;
  let state = await getState(now, tz);
  const decayed = decayKillSwitch(state.killSwitch, now);
  if (decayed !== state.killSwitch) {
    state = await updateState(now, tz, (s) => ({ ...s, killSwitch: decayed }));
  }

  if (isDemoMode()) {
    if (!state.demoSeeded) await seedDemoData(tz, now);
    await refreshBadge(settings, state, now);
    return;
  }

  const ks = checkKillSwitch(state.killSwitch, now);
  const inWindow = isWithinWindow(
    now,
    tz,
    settings.schedule.windowStart,
    settings.schedule.windowEnd,
  );
  const canRun = !settings.schedule.paused && ks.ok && inWindow;

  // A checkpoint without a live runner means the worker restarted mid-session.
  if (state.activeSession && !runner.isRunning()) {
    const cp = state.activeSession;
    const plan = await db.plan.get(cp.planDate);
    const planned = plan?.sessions.find((s) => s.id === cp.sessionId);
    if (canRun && now < cp.deadline && planned) await runner.start(planned, cp.planDate, cp);
    else await runner.closeStale(cp, tz);
    state = await getState(now, tz);
  }

  const plan = await ensureTodayPlan(settings, state, now);
  const rec = reconcilePlan(plan, now, runner.currentSessionId());
  await db.plan.put(rec.plan);
  for (const s of rec.skipped) {
    await db.sessions.put({
      id: s.id,
      kind: s.kind,
      date: plan.date,
      plannedStart: s.start,
      plannedDurationMs: s.durationMs,
      plannedActions: s.plannedActions,
      startedAt: null,
      endedAt: null,
      doneActions: 0,
      searches: 0,
      profiles: 0,
      outcome: 'skipped',
      stopReason: null,
    });
  }
  if (rec.skipped.length) {
    await logEvent('info', 'session_skipped', 'Sesiones perdidas (no se recuperan).', {
      count: rec.skipped.length,
    });
  }

  if (rec.due && !runner.isRunning() && canRun) await runner.start(rec.due, plan.date);

  const when = nextWakeAt(rec.nextStartAt, startOfNextDay(now, tz), rng);
  await browser.alarms.create(NEXT_ALARM, { when: Math.max(when, now + MINUTE_MS / 2) });
  await refreshBadge(settings, await getState(now, tz), now);
}

/** Re-plans the rest of today after a settings change. Past sessions are kept. */
async function replanToday(): Promise<void> {
  const now = Date.now();
  const settings = await loadSettings();
  const tz = settings.schedule.timezone;
  const state = await getState(now, tz);
  const today = dateKeyOf(now, tz);
  const old = await db.plan.get(today);
  if (!old) return;
  const merged = mergeReplan(old, planDay(planInput(settings, state, now)));
  await db.plan.put(merged);
  await setPlannedQuota(today, merged.quota);
}

async function runNow(): Promise<CommandResponse> {
  if (isDemoMode()) return { ok: false, error: 'Modo demo: no se ejecutan sesiones reales.' };
  if (runner.isRunning()) return { ok: false, error: 'Ya hay una sesión en curso.' };
  const now = Date.now();
  const settings = await loadSettings();
  const tz = settings.schedule.timezone;
  const state = await getState(now, tz);
  if (settings.schedule.paused) return { ok: false, error: 'Está pausado. Reanudá primero.' };
  if (!checkKillSwitch(state.killSwitch, now).ok) {
    return { ok: false, error: 'El freno de seguridad está activo.' };
  }
  const { windowStart, windowEnd } = settings.schedule;
  if (!isWithinWindow(now, tz, windowStart, windowEnd)) {
    return { ok: false, error: `Fuera del horario permitido (${windowStart}–${windowEnd}).` };
  }
  const plan = await ensureTodayPlan(settings, state, now);
  const session = manualSession(rng, now, plan.date);
  await db.plan.put({ ...plan, sessions: [...plan.sessions, session] });
  const started = await runner.start(session, plan.date);
  return started ? { ok: true } : { ok: false, error: 'No se pudo iniciar la sesión.' };
}

export async function handleUiCommand(command: UiCommand): Promise<CommandResponse> {
  switch (command.type) {
    case 'pause':
      await setUserPaused(true);
      runner.abort('user_paused');
      break;
    case 'resume':
      await resumeEverything();
      break;
    case 'runNow':
      return runNow();
    case 'stopSession':
      if (!runner.isRunning()) return { ok: false, error: 'No hay ninguna sesión en curso.' };
      runner.abort('user_stopped');
      return { ok: true };
    case 'resetRamp':
      await resetRamp();
      await replanToday();
      break;
    case 'clearData':
      runner.abort('user_stopped');
      await clearCollectedData();
      await logEvent('info', 'data_cleared', 'Datos borrados por el usuario.');
      break;
    case 'settingsChanged': {
      const settings = await loadSettings();
      if (settings.schedule.paused) runner.abort('user_paused');
      await replanToday();
      break;
    }
  }
  await wake(`ui:${command.type}`);
  return { ok: true };
}
