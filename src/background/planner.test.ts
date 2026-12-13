import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { recordBlockEvent } from '@/core/killSwitch';
import type { PlannedSession } from '@/core/scheduler';
import { dateKeyOf, MINUTE_MS } from '@/core/time';
import { db } from '@/db';
import { getState, updateState } from '@/db/repos/state';
import { defaultSettings, type Settings } from '@/settings/schema';
import { loadSettings, saveSettings } from '@/settings/store';
import { handleUiCommand, NEXT_ALARM, runner, wake } from './planner';
import { ensureManagedTab } from './tab';

vi.mock('./tab', () => ({
  closeManagedTab: vi.fn(() => Promise.resolve()),
  ensureManagedTab: vi.fn(),
  sendDriverCommand: vi.fn(),
}));

const TZ = 'UTC';

async function setSchedule(patch: Partial<Settings['schedule']>): Promise<void> {
  const s = await loadSettings();
  await saveSettings({ ...s, schedule: { ...s.schedule, ...patch } });
}

function planned(id: string, start: number, status: PlannedSession['status']): PlannedSession {
  return { id, kind: 'scheduled', start, durationMs: 15 * MINUTE_MS, plannedActions: 10, status };
}

beforeEach(async () => {
  fakeBrowser.reset();
  runner.abort('user_stopped');
  vi.mocked(ensureManagedTab).mockReset().mockResolvedValue(null);
  await Promise.all(db.tables.map((t) => t.clear()));
  const s = defaultSettings();
  await saveSettings({
    ...s,
    schedule: { ...s.schedule, windowStart: '00:00', windowEnd: '23:59', timezone: TZ },
  });
});

describe('wake', () => {
  it("creates today's plan, records the planned quota and arms a one-shot alarm", async () => {
    await wake('test');
    const today = dateKeyOf(Date.now(), TZ);
    const plan = await db.plan.get(today);
    expect(plan).toBeDefined();
    const quota = await db.quota.get(today);
    expect(quota?.plannedSearches).toBe(plan?.quota.searches);
    expect(quota?.plannedSearches).toBeLessThanOrEqual(50);
    const alarm = await fakeBrowser.alarms.get(NEXT_ALARM);
    expect(alarm?.scheduledTime).toBeGreaterThan(Date.now());
    expect(alarm?.periodInMinutes).toBeUndefined();
    expect(await db.events.where('code').equals('plan_created').count()).toBe(1);
  });

  it('keeps an existing plan and skips missed sessions instead of catching up', async () => {
    const now = Date.now();
    const today = dateKeyOf(now, TZ);
    await db.plan.put({
      date: today,
      timezone: TZ,
      dayOff: false,
      quota: { searches: 20, profiles: 30 },
      sessions: [
        planned('missed', now - 60 * MINUTE_MS, 'planned'),
        planned('later', now + 60 * MINUTE_MS, 'planned'),
      ],
      createdAt: now - 120 * MINUTE_MS,
    });
    await wake('test');
    const plan = await db.plan.get(today);
    expect(plan?.sessions.map((s) => [s.id, s.status])).toEqual([
      ['missed', 'skipped'],
      ['later', 'planned'],
    ]);
    expect((await db.sessions.get('missed'))?.outcome).toBe('skipped');
    expect((await fakeBrowser.alarms.get(NEXT_ALARM))?.scheduledTime).toBe(now + 60 * MINUTE_MS);
    expect(ensureManagedTab).not.toHaveBeenCalled();
  });

  it('closes a checkpoint left by a dead worker once its deadline passed', async () => {
    const now = Date.now();
    const today = dateKeyOf(now, TZ);
    await db.plan.put({
      date: today,
      timezone: TZ,
      dayOff: false,
      quota: { searches: 20, profiles: 30 },
      sessions: [planned('dead', now - 40 * MINUTE_MS, 'running')],
      createdAt: now,
    });
    await updateState(now, TZ, (s) => ({
      ...s,
      activeSession: {
        sessionId: 'dead',
        planDate: today,
        kind: 'scheduled',
        startedAt: now - 40 * MINUTE_MS,
        deadline: now - 25 * MINUTE_MS,
        plannedActions: 10,
        doneActions: 3,
        consecutiveZeroResults: 0,
        consecutiveDriverFailures: 0,
        captures: 3,
        parseFailures: 0,
        lastStepAt: now - 30 * MINUTE_MS,
      },
    }));
    await wake('test');
    expect((await getState(now, TZ)).activeSession).toBeNull();
    expect((await db.plan.get(today))?.sessions[0]?.status).toBe('interrupted');
  });
});

describe('handleUiCommand', () => {
  it('runNow refuses while paused, outside the window or with the kill switch on', async () => {
    await setSchedule({ paused: true });
    expect(await handleUiCommand({ type: 'runNow' })).toMatchObject({ ok: false });

    await setSchedule({ paused: false });
    await updateState(Date.now(), TZ, (s) => ({
      ...s,
      killSwitch: recordBlockEvent(s.killSwitch, 'challenge', Date.now()),
    }));
    expect(await handleUiCommand({ type: 'runNow' })).toMatchObject({
      ok: false,
      error: 'El freno de seguridad está activo.',
    });

    await handleUiCommand({ type: 'resume' });
    const hour = new Date().getUTCHours();
    const outside =
      hour < 12
        ? { windowStart: '13:00', windowEnd: '14:00' }
        : { windowStart: '01:00', windowEnd: '02:00' };
    await setSchedule(outside);
    const r = await handleUiCommand({ type: 'runNow' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('Fuera del horario');
    expect(ensureManagedTab).not.toHaveBeenCalled();
  });

  it('runNow starts a manual session that is added to the plan', async () => {
    let finished: () => void = () => undefined;
    const done = new Promise<void>((r) => (finished = r));
    vi.mocked(ensureManagedTab).mockImplementation(() => {
      setTimeout(finished, 50);
      return Promise.resolve(null);
    });
    expect(await handleUiCommand({ type: 'runNow' })).toEqual({ ok: true });
    await done;
    const plan = await db.plan.get(dateKeyOf(Date.now(), TZ));
    expect(plan?.sessions.some((s) => s.kind === 'manual')).toBe(true);
    expect((await db.sessions.toArray()).some((s) => s.kind === 'manual')).toBe(true);
  });

  it('resume clears the user pause and a disabled kill switch', async () => {
    await setSchedule({ paused: true });
    await updateState(Date.now(), TZ, (s) => {
      let ks = s.killSwitch;
      for (let i = 0; i < 3; i++) ks = recordBlockEvent(ks, 'challenge', Date.now());
      return { ...s, killSwitch: ks };
    });
    expect(await handleUiCommand({ type: 'resume' })).toEqual({ ok: true });
    const state = await getState(Date.now(), TZ);
    expect(state.killSwitch.disabled).toBe(false);
    expect((await loadSettings()).schedule.paused).toBe(false);
  });

  it('stopSession reports when nothing is running', async () => {
    expect(await handleUiCommand({ type: 'stopSession' })).toMatchObject({ ok: false });
  });

  it('settingsChanged re-plans the rest of today but keeps past sessions', async () => {
    const now = Date.now();
    const today = dateKeyOf(now, TZ);
    await db.plan.put({
      date: today,
      timezone: TZ,
      dayOff: false,
      quota: { searches: 20, profiles: 30 },
      sessions: [
        planned('past', now - 120 * MINUTE_MS, 'done'),
        planned('future', now + 600 * MINUTE_MS, 'planned'),
      ],
      createdAt: now - 180 * MINUTE_MS,
    });
    const s = await loadSettings();
    await saveSettings({ ...s, limits: { searchesPerDay: 4, profilesPerDay: 6 } });
    expect(await handleUiCommand({ type: 'settingsChanged' })).toEqual({ ok: true });
    const plan = await db.plan.get(today);
    expect(plan?.sessions[0]?.id).toBe('past');
    expect(plan?.sessions.some((x) => x.id === 'future')).toBe(false);
    expect(plan?.quota.searches).toBeLessThanOrEqual(5);
    expect((await db.quota.get(today))?.plannedSearches).toBe(plan?.quota.searches);
  });

  it('clearData removes leads but keeps settings and state', async () => {
    await db.events.add({ ts: Date.now(), level: 'info', code: 'x', message: 'x' });
    await setSchedule({ windowStart: '01:00' });
    expect(await handleUiCommand({ type: 'clearData' })).toEqual({ ok: true });
    expect((await loadSettings()).schedule.windowStart).toBe('01:00');
    expect(await db.events.where('code').equals('data_cleared').count()).toBe(1);
  });
});
