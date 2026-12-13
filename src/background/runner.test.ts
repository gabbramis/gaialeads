import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createSeededRng } from '@/core/rng';
import type { PlannedSession } from '@/core/scheduler';
import type { StopReason } from '@/core/stopReasons';
import { dateKeyOf, DAY_MS, MINUTE_MS } from '@/core/time';
import type { SearchUser } from '@/core/types';
import { db } from '@/db';
import { getState } from '@/db/repos/state';
import { defaultSettings } from '@/settings/schema';
import { saveSettings } from '@/settings/store';
import { makeProfile } from '@/test/factories';
import { FakeInstagram, type FakeInstagramScript } from '@/test/fakeInstagram';
import { SessionRunner } from './runner';
import { closeManagedTab, ensureManagedTab, sendDriverCommand } from './tab';

vi.mock('./tab', () => ({
  closeManagedTab: vi.fn(() => Promise.resolve()),
  ensureManagedTab: vi.fn(),
  sendDriverCommand: vi.fn(),
}));

const TZ = 'UTC';

function user(pk: string, username: string, fullName: string, followers = '1.800'): SearchUser {
  return {
    pk,
    username,
    fullName,
    isVerified: false,
    socialContext: `${followers} seguidores`,
    position: 0,
  };
}

const PELU = makeProfile({
  pk: '9000000001',
  username: 'fixture_pelu_pocitos',
  latestReelMediaAt: Date.now() - 2 * DAY_MS,
});
const BARBER = makeProfile({
  pk: '9000000002',
  username: 'fixture_barber_centro',
  fullName: 'Barbería Ficticia Centro',
  biography: 'Barbería en el Centro, Montevideo. Turnos 098 765 432',
  latestReelMediaAt: Date.now() - 3 * DAY_MS,
});
const SIMILAR = makeProfile({
  pk: '9000000003',
  username: 'fixture_similar_uno',
  fullName: 'Uñas Ficticias Malvín',
  latestReelMediaAt: Date.now() - DAY_MS,
});

const BASE_SCRIPT: FakeInstagramScript = {
  searchUsers: (q) =>
    q.length > 3
      ? [
          user(PELU.pk, PELU.username, 'Peluquería Ficticia Pocitos'),
          user(BARBER.pk, BARBER.username, 'Barbería Ficticia Centro'),
        ]
      : [],
  profiles: { [PELU.username]: PELU, [BARBER.username]: BARBER, [SIMILAR.username]: SIMILAR },
  chainingUsers: [
    {
      pk: SIMILAR.pk,
      username: SIMILAR.username,
      fullName: SIMILAR.fullName,
      isVerified: false,
      isPrivate: false,
    },
  ],
};

interface RunResult {
  reason: StopReason | null;
  fake: FakeInstagram;
}

async function runSession(
  script: FakeInstagramScript,
  plannedActions: number,
  quota = { searches: 5, profiles: 10 },
): Promise<RunResult> {
  const now = Date.now();
  const today = dateKeyOf(now, TZ);
  const session: PlannedSession = {
    id: `s_test_${plannedActions}`,
    kind: 'manual',
    start: now,
    durationMs: 20 * MINUTE_MS,
    plannedActions,
    status: 'planned',
  };
  await db.plan.put({
    date: today,
    timezone: TZ,
    dayOff: false,
    quota,
    sessions: [session],
    createdAt: now,
  });

  let done: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => (done = resolve));
  const runner = new SessionRunner(createSeededRng(42), () => done(), { timeScale: 0.0005 });
  const fake = new FakeInstagram((c) => void runner.onCapture(c), script);
  vi.mocked(ensureManagedTab).mockResolvedValue(1);
  vi.mocked(sendDriverCommand).mockImplementation((_tab, command) => fake.handle(command));

  expect(await runner.start(session, today)).toBe(true);
  await finished;
  expect(runner.isRunning()).toBe(false);
  expect(closeManagedTab).toHaveBeenCalledWith(TZ);
  const record = await db.sessions.get(session.id);
  return { reason: record?.stopReason ?? null, fake };
}

beforeEach(async () => {
  fakeBrowser.reset();
  vi.mocked(sendDriverCommand).mockReset();
  vi.mocked(ensureManagedTab).mockReset();
  vi.mocked(closeManagedTab).mockClear();
  await Promise.all(db.tables.map((t) => t.clear()));
  const settings = defaultSettings();
  await saveSettings({
    ...settings,
    schedule: { ...settings.schedule, windowStart: '00:00', windowEnd: '23:59', timezone: TZ },
  });
});

describe('SessionRunner', () => {
  it('runs a full session: search, triage, profile opens, scoring, snowball', async () => {
    const { reason, fake } = await runSession(BASE_SCRIPT, 3);
    expect(reason).toBe('actions_done');

    const record = (await db.sessions.toArray())[0];
    expect(record).toMatchObject({
      outcome: 'completed',
      doneActions: 3,
      searches: 1,
      profiles: 3,
    });

    const quota = await db.quota.get(dateKeyOf(Date.now(), TZ));
    expect(quota).toMatchObject({ searches: 1, profiles: 3 });

    const [query] = await db.queries.toArray();
    expect(query).toMatchObject({ usersReturned: 2, newCandidates: 2 });
    expect(fake.commands.filter((c) => c === 'typeChar')).toHaveLength(query?.text.length ?? -1);

    const leads = await db.leads.toArray();
    expect(leads.map((l) => l.username).sort()).toEqual([PELU.username, SIMILAR.username].sort());
    const pelu = leads.find((l) => l.pk === PELU.pk);
    expect(pelu?.qualified).toBe(true);
    expect(pelu?.whatsapp.length).toBeGreaterThan(0);
    expect(pelu?.source).toMatchObject({ type: 'search', depth: 0 });

    const similar = await db.candidates.get(SIMILAR.pk);
    expect(similar?.source).toMatchObject({ type: 'chaining', fromPk: PELU.pk, depth: 1 });
    expect(similar?.triage).toBe('opened');
    expect((await db.candidates.get(BARBER.pk))?.triage).toBe('pending');

    const state = await getState(Date.now(), TZ);
    expect(state.activeSession).toBeNull();
    expect(state.killSwitch.level).toBe(0);
    expect((await db.opStats.get('profile'))?.successes).toBe(2);
    expect((await db.plan.toArray())[0]?.sessions[0]?.status).toBe('done');
  });

  it('goes from search results to the click quickly (exact query match)', async () => {
    const { reason, fake } = await runSession(BASE_SCRIPT, 2);
    expect(reason).toBe('actions_done');
    const lastType = fake.commands.lastIndexOf('typeChar');
    const click = fake.commands.indexOf('clickResult');
    // Unscaled waits only: no 12 s capture timeout between typing and clicking.
    expect((fake.times[click] ?? 0) - (fake.times[lastType] ?? 0)).toBeLessThan(1_000);
  });

  it(
    'does not wait for the full timeout when responses carry no query hint',
    { timeout: 15_000 },
    async () => {
      const started = Date.now();
      const { reason, fake } = await runSession({ ...BASE_SCRIPT, omitQueryHint: true }, 2);
      expect(reason).toBe('actions_done');
      const [query] = await db.queries.toArray();
      expect(query).toMatchObject({ usersReturned: 2, newCandidates: 2 });
      const lastType = fake.commands.lastIndexOf('typeChar');
      const click = fake.commands.indexOf('clickResult');
      const gap = (fake.times[click] ?? 0) - (fake.times[lastType] ?? 0);
      expect(gap).toBeGreaterThanOrEqual(1_900); // settle window
      expect(gap).toBeLessThan(4_000); // not the 12 s timeout
      expect(Date.now() - started).toBeLessThan(8_000);
    },
  );

  it('stops on a non-200 profile response and escalates the kill switch', async () => {
    const { reason } = await runSession({ ...BASE_SCRIPT, profileStatus: 429 }, 10);
    expect(reason).toBe('blocked_http');
    const state = await getState(Date.now(), TZ);
    expect(state.killSwitch.level).toBe(1);
    expect(state.killSwitch.pausedUntil).toBeGreaterThan(Date.now());
    expect((await db.sessions.toArray())[0]?.outcome).toBe('stopped');
    expect(await db.events.where('code').equals('block_signal').count()).toBe(1);
    expect(await db.leads.count()).toBe(0);
  });

  it('stops before doing anything when Instagram is logged out', async () => {
    const { reason, fake } = await runSession({ ...BASE_SCRIPT, loggedIn: false }, 10);
    expect(reason).toBe('login_required');
    expect(fake.commands).toEqual(['probe']);
    expect((await getState(Date.now(), TZ)).killSwitch.level).toBe(1);
  });

  it('stops after repeated driver failures without escalating the kill switch', async () => {
    const { reason } = await runSession({ ...BASE_SCRIPT, failOpenSearch: true }, 10);
    expect(reason).toBe('driver_error');
    expect((await db.sessions.toArray())[0]?.doneActions).toBe(3);
    expect((await getState(Date.now(), TZ)).killSwitch.level).toBe(0);
  });

  it('treats three searches in a row with zero users as a block signal', async () => {
    const { reason } = await runSession({ ...BASE_SCRIPT, searchUsers: () => [] }, 10);
    expect(reason).toBe('zero_results_streak');
    expect(await db.queries.count()).toBe(3);
    expect((await getState(Date.now(), TZ)).killSwitch.level).toBe(1);
  });

  it('never goes over the daily quota', async () => {
    const { reason } = await runSession(BASE_SCRIPT, 10, { searches: 1, profiles: 1 });
    expect(reason).toBe('quota_reached');
    expect(await db.quota.get(dateKeyOf(Date.now(), TZ))).toMatchObject({
      searches: 1,
      profiles: 1,
    });
  });

  it('stops right away when the user pauses mid-session', async () => {
    let runner: SessionRunner | null = null;
    const script: FakeInstagramScript = {
      ...BASE_SCRIPT,
      searchUsers: (q) => {
        if (q.length === 2) runner?.abort('user_paused');
        return BASE_SCRIPT.searchUsers?.(q) ?? [];
      },
    };
    const now = Date.now();
    const today = dateKeyOf(now, TZ);
    const session: PlannedSession = {
      id: 's_pause',
      kind: 'manual',
      start: now,
      durationMs: 20 * MINUTE_MS,
      plannedActions: 10,
      status: 'planned',
    };
    await db.plan.put({
      date: today,
      timezone: TZ,
      dayOff: false,
      quota: { searches: 5, profiles: 10 },
      sessions: [session],
      createdAt: now,
    });
    let done: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => (done = resolve));
    runner = new SessionRunner(createSeededRng(1), () => done(), { timeScale: 0.0005 });
    const r = runner;
    const fake = new FakeInstagram((c) => void r.onCapture(c), script);
    vi.mocked(ensureManagedTab).mockResolvedValue(1);
    vi.mocked(sendDriverCommand).mockImplementation((_t, c) => fake.handle(c));
    await runner.start(session, today);
    await finished;
    expect((await db.sessions.get('s_pause'))?.stopReason).toBe('user_paused');
    expect(await db.leads.count()).toBe(0);
    expect((await getState(Date.now(), TZ)).killSwitch.level).toBe(0);
  });

  it('stops with tab_unavailable when the managed tab cannot be opened', async () => {
    const now = Date.now();
    const today = dateKeyOf(now, TZ);
    const session: PlannedSession = {
      id: 's_tab',
      kind: 'manual',
      start: now,
      durationMs: MINUTE_MS,
      plannedActions: 5,
      status: 'planned',
    };
    let done: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => (done = resolve));
    const runner = new SessionRunner(createSeededRng(1), () => done(), { timeScale: 0.0005 });
    vi.mocked(ensureManagedTab).mockResolvedValue(null);
    await runner.start(session, today);
    await finished;
    expect((await db.sessions.get('s_tab'))?.stopReason).toBe('tab_unavailable');
  });

  it('closes a stale checkpoint as interrupted', async () => {
    const now = Date.now();
    const today = dateKeyOf(now, TZ);
    const runner = new SessionRunner(createSeededRng(1), () => undefined);
    await db.sessions.put({
      id: 's_stale',
      kind: 'scheduled',
      date: today,
      plannedStart: now - 30 * MINUTE_MS,
      plannedDurationMs: 20 * MINUTE_MS,
      plannedActions: 10,
      startedAt: now - 30 * MINUTE_MS,
      endedAt: null,
      doneActions: 4,
      searches: 1,
      profiles: 3,
      outcome: 'running',
      stopReason: null,
    });
    await runner.closeStale(
      {
        sessionId: 's_stale',
        planDate: today,
        kind: 'scheduled',
        startedAt: now - 30 * MINUTE_MS,
        deadline: now - 10 * MINUTE_MS,
        plannedActions: 10,
        doneActions: 4,
        consecutiveZeroResults: 0,
        consecutiveDriverFailures: 0,
        captures: 5,
        parseFailures: 0,
        lastStepAt: now - 12 * MINUTE_MS,
      },
      TZ,
    );
    expect(await db.sessions.get('s_stale')).toMatchObject({
      outcome: 'interrupted',
      stopReason: 'interrupted',
    });
    expect((await getState(now, TZ)).activeSession).toBeNull();
    expect(closeManagedTab).toHaveBeenCalledWith(TZ);
  });
});
