import { describe, expect, it } from 'vitest';
import { HARD_CAPS } from '@/settings/schema';
import { createSeededRng } from './rng';
import {
  clampToHardCaps,
  dailyQuota,
  dwellMs,
  keystrokeDelayMs,
  manualSession,
  MISSED_GRACE_MS,
  nextActionDelayMs,
  PACING,
  PLAN_BOUNDS,
  planDay,
  rampDay,
  rampQuota,
  reconcilePlan,
  type DayPlan,
} from './scheduler';
import { addDays, MINUTE_MS, zonedTimeToUtc } from './time';

const TZ = 'America/Montevideo';
const START = '2026-12-13';
const noOverrides = { searchesPerDay: null, profilesPerDay: null };

function simulate(days: number, seed: number, rampStart = START): DayPlan[] {
  const rng = createSeededRng(seed);
  const plans: DayPlan[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(START, i);
    plans.push(
      planDay({
        date,
        timezone: TZ,
        windowStart: '09:00',
        windowEnd: '22:00',
        rampStart,
        overrides: noOverrides,
        rng,
        now: zonedTimeToUtc(date, '00:05', TZ),
      }),
    );
  }
  return plans;
}

describe('ramp', () => {
  it.each([
    [1, 20, 30],
    [7, 20, 30],
    [8, 30, 60],
    [14, 30, 60],
    [15, 40, 90],
    [400, 40, 90],
  ])('day %i -> %i searches / %i profiles', (day, searches, profiles) => {
    expect(rampQuota(day)).toEqual({ searches, profiles });
  });

  it('counts days from the ramp start', () => {
    expect(rampDay('2026-12-13', '2026-12-13')).toBe(1);
    expect(rampDay('2026-12-13', '2026-12-20')).toBe(8);
  });

  it('never exceeds hard caps, even with overrides and jitter', () => {
    const rng = createSeededRng(9);
    for (let i = 0; i < 500; i++) {
      const q = dailyQuota(
        100,
        { searchesPerDay: HARD_CAPS.searches, profilesPerDay: HARD_CAPS.profiles },
        rng,
      );
      expect(q.searches).toBeLessThanOrEqual(HARD_CAPS.searches);
      expect(q.profiles).toBeLessThanOrEqual(HARD_CAPS.profiles);
    }
    expect(clampToHardCaps({ searches: 999, profiles: 999 })).toEqual({
      searches: 50,
      profiles: 120,
    });
  });

  it('applies ±25% jitter around the ramp', () => {
    const rng = createSeededRng(4);
    for (let i = 0; i < 500; i++) {
      const q = dailyQuota(20, noOverrides, rng);
      expect(q.searches).toBeGreaterThanOrEqual(30);
      expect(q.searches).toBeLessThanOrEqual(50);
      expect(q.profiles).toBeGreaterThanOrEqual(67);
      expect(q.profiles).toBeLessThanOrEqual(113);
    }
  });
});

describe('planDay invariants over a long simulation', () => {
  const plans = simulate(700, 12345);

  it('places sessions inside the window with valid durations, gaps and actions', () => {
    for (const plan of plans) {
      const windowStart = zonedTimeToUtc(plan.date, '09:00', TZ);
      const windowEnd = zonedTimeToUtc(plan.date, '22:00', TZ);
      if (plan.dayOff) {
        expect(plan.sessions).toEqual([]);
        continue;
      }
      expect(plan.sessions.length).toBeGreaterThanOrEqual(1);
      expect(plan.sessions.length).toBeLessThanOrEqual(PLAN_BOUNDS.maxSessions);
      plan.sessions.forEach((s, i) => {
        expect(s.start).toBeGreaterThanOrEqual(windowStart);
        expect(s.start + s.durationMs).toBeLessThanOrEqual(windowEnd);
        expect(s.durationMs).toBeGreaterThanOrEqual(PLAN_BOUNDS.minDurationMin * MINUTE_MS);
        expect(s.durationMs).toBeLessThanOrEqual(PLAN_BOUNDS.maxDurationMin * MINUTE_MS);
        expect(s.plannedActions).toBeGreaterThanOrEqual(PLAN_BOUNDS.minActions);
        expect(s.plannedActions).toBeLessThanOrEqual(PLAN_BOUNDS.maxActions);
        const prev = plan.sessions[i - 1];
        if (prev) {
          const gap = s.start - (prev.start + prev.durationMs);
          expect(gap).toBeGreaterThanOrEqual(PLAN_BOUNDS.minGapMin * MINUTE_MS);
          expect(gap).toBeLessThanOrEqual(PLAN_BOUNDS.maxGapMin * MINUTE_MS);
        }
      });
    }
  });

  it('mostly plans 3 to 5 sessions', () => {
    const active = plans.filter((p) => !p.dayOff);
    const inRange = active.filter((p) => p.sessions.length >= PLAN_BOUNDS.minSessions);
    expect(inRange.length / active.length).toBeGreaterThan(0.9);
  });

  it('takes about one day off in seven', () => {
    const rate = plans.filter((p) => p.dayOff).length / plans.length;
    expect(rate).toBeGreaterThan(0.1);
    expect(rate).toBeLessThan(0.19);
  });

  it('never repeats a daily pattern of start times', () => {
    const patterns = plans
      .filter((p) => !p.dayOff)
      .map((p) => p.sessions.map((s) => s.start - zonedTimeToUtc(p.date, '00:00', TZ)).join(','));
    expect(new Set(patterns).size).toBe(patterns.length);
  });

  it('keeps quotas within caps and follows the ramp', () => {
    for (const [i, plan] of plans.entries()) {
      expect(plan.quota.searches).toBeLessThanOrEqual(HARD_CAPS.searches);
      expect(plan.quota.profiles).toBeLessThanOrEqual(HARD_CAPS.profiles);
      if (i < 7) expect(plan.quota.searches).toBeLessThanOrEqual(25);
    }
  });

  it('is deterministic for a seed', () => {
    expect(simulate(20, 77)).toEqual(simulate(20, 77));
  });
});

describe('planDay mid-day', () => {
  it('only uses the remaining window', () => {
    const rng = createSeededRng(5);
    const notBefore = zonedTimeToUtc(START, '18:00', TZ);
    for (let i = 0; i < 200; i++) {
      const plan = planDay({
        date: START,
        timezone: TZ,
        windowStart: '09:00',
        windowEnd: '22:00',
        rampStart: START,
        overrides: noOverrides,
        rng,
        now: notBefore,
        notBefore,
      });
      for (const s of plan.sessions) expect(s.start).toBeGreaterThanOrEqual(notBefore);
      for (const s of plan.sessions) {
        expect(s.start + s.durationMs).toBeLessThanOrEqual(zonedTimeToUtc(START, '22:00', TZ));
      }
    }
  });

  it('plans nothing when the window is over', () => {
    const notBefore = zonedTimeToUtc(START, '21:55', TZ);
    const rng = createSeededRng(1);
    for (let i = 0; i < 20; i++) {
      const plan = planDay({
        date: START,
        timezone: TZ,
        windowStart: '09:00',
        windowEnd: '22:00',
        rampStart: START,
        overrides: noOverrides,
        rng,
        now: notBefore,
        notBefore,
      });
      expect(plan.sessions).toEqual([]);
    }
  });
});

describe('reconcilePlan', () => {
  const t = (hhmm: string) => zonedTimeToUtc(START, hhmm, TZ);
  const plan: DayPlan = {
    date: START,
    timezone: TZ,
    dayOff: false,
    quota: { searches: 20, profiles: 30 },
    createdAt: t('00:01'),
    sessions: [
      {
        id: 'a',
        kind: 'scheduled',
        start: t('10:00'),
        durationMs: 15 * MINUTE_MS,
        plannedActions: 10,
        status: 'planned',
      },
      {
        id: 'b',
        kind: 'scheduled',
        start: t('13:00'),
        durationMs: 15 * MINUTE_MS,
        plannedActions: 10,
        status: 'planned',
      },
      {
        id: 'c',
        kind: 'scheduled',
        start: t('17:00'),
        durationMs: 15 * MINUTE_MS,
        plannedActions: 10,
        status: 'planned',
      },
    ],
  };

  it('skips missed sessions instead of catching up', () => {
    const r = reconcilePlan(plan, t('13:30'), null);
    expect(r.skipped.map((s) => s.id)).toEqual(['a', 'b']);
    expect(r.due).toBeNull();
    expect(r.nextStartAt).toBe(t('17:00'));
  });

  it('starts a session within the grace period', () => {
    const r = reconcilePlan(plan, t('13:00') + MISSED_GRACE_MS - 1, null);
    expect(r.due?.id).toBe('b');
    expect(r.skipped.map((s) => s.id)).toEqual(['a']);
  });

  it('closes sessions left running by a killed worker', () => {
    const running: DayPlan = {
      ...plan,
      sessions: plan.sessions.map((s) => (s.id === 'a' ? { ...s, status: 'running' } : s)),
    };
    expect(reconcilePlan(running, t('12:00'), null).plan.sessions[0]?.status).toBe('interrupted');
    expect(reconcilePlan(running, t('12:00'), 'a').plan.sessions[0]?.status).toBe('running');
  });

  it('has nothing to wake for after the last session', () => {
    expect(reconcilePlan(plan, t('21:00'), null).nextStartAt).toBeNull();
  });
});

describe('pacing', () => {
  it('keeps delays within bounds and takes long pauses ~10% of the time', () => {
    const rng = createSeededRng(21);
    let long = 0;
    const n = 5000;
    for (let i = 0; i < n; i++) {
      const d = nextActionDelayMs(rng);
      expect(d).toBeGreaterThanOrEqual(PACING.minActionDelayMs);
      expect(d).toBeLessThanOrEqual(PACING.maxLongPauseMs);
      if (d >= PACING.minLongPauseMs) long++;
      const dwell = dwellMs(rng);
      expect(dwell).toBeGreaterThanOrEqual(3000);
      expect(dwell).toBeLessThanOrEqual(10000);
      const k = keystrokeDelayMs(rng);
      expect(k).toBeGreaterThanOrEqual(60);
      expect(k).toBeLessThanOrEqual(180);
    }
    expect(long / n).toBeGreaterThan(0.07);
    expect(long / n).toBeLessThan(0.13);
  });

  it('builds manual sessions within bounds', () => {
    const s = manualSession(createSeededRng(2), 1000, START);
    expect(s.kind).toBe('manual');
    expect(s.start).toBe(1000);
    expect(s.plannedActions).toBeGreaterThanOrEqual(PLAN_BOUNDS.minActions);
  });
});
