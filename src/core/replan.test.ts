import { describe, expect, it } from 'vitest';
import { createSeededRng } from './rng';
import {
  glanceDelayMs,
  mergeReplan,
  nextWakeAt,
  PACING,
  type DayPlan,
  type PlannedSession,
} from './scheduler';
import { MINUTE_MS } from './time';

function session(id: string, start: number, status: PlannedSession['status']): PlannedSession {
  return { id, kind: 'scheduled', start, durationMs: 20 * MINUTE_MS, plannedActions: 10, status };
}

function plan(sessions: PlannedSession[], dayOff = false): DayPlan {
  return {
    date: '2026-12-14',
    timezone: 'America/Montevideo',
    dayOff,
    quota: { searches: 20, profiles: 30 },
    sessions,
    createdAt: 0,
  };
}

describe('mergeReplan', () => {
  const T = 1_000_000_000_000;

  it('keeps past sessions and replaces only future planned ones', () => {
    const old = plan([
      session('done', T, 'done'),
      session('skip', T + 60 * MINUTE_MS, 'skipped'),
      session('old-future', T + 300 * MINUTE_MS, 'planned'),
    ]);
    const fresh = {
      ...plan([
        session('new-early', T + 30 * MINUTE_MS, 'planned'),
        session('new', T + 400 * MINUTE_MS, 'planned'),
      ]),
      quota: { searches: 10, profiles: 15 },
    };
    const merged = mergeReplan(old, fresh);
    expect(merged.sessions.map((s) => s.id)).toEqual(['done', 'skip', 'new']);
    expect(merged.quota).toEqual({ searches: 10, profiles: 15 });
    expect(merged.date).toBe(old.date);
  });

  it('keeps a day off', () => {
    const old = plan([], true);
    const merged = mergeReplan(old, plan([session('n', T, 'planned')]));
    expect(merged.dayOff).toBe(true);
    expect(merged.sessions).toEqual([]);
  });

  it('adds nothing when the fresh plan rolled a day off', () => {
    const merged = mergeReplan(plan([session('d', T, 'done')]), plan([], true));
    expect(merged.sessions.map((s) => s.id)).toEqual(['d']);
    expect(merged.dayOff).toBe(false);
  });
});

describe('nextWakeAt', () => {
  it('wakes at the next planned start when there is one', () => {
    expect(nextWakeAt(5_000, 10_000, createSeededRng(1))).toBe(5_000);
  });

  it('otherwise wakes 1-20 minutes after the next day starts', () => {
    const rng = createSeededRng(7);
    for (let i = 0; i < 200; i++) {
      const at = nextWakeAt(null, 0, rng);
      expect(at).toBeGreaterThanOrEqual(MINUTE_MS);
      expect(at).toBeLessThanOrEqual(20 * MINUTE_MS);
    }
  });
});

describe('glanceDelayMs', () => {
  it('stays within 2-6 s, shorter than the normal pause between actions', () => {
    const rng = createSeededRng(3);
    for (let i = 0; i < 500; i++) {
      const ms = glanceDelayMs(rng);
      expect(ms).toBeGreaterThanOrEqual(PACING.minGlanceMs);
      expect(ms).toBeLessThanOrEqual(PACING.maxGlanceMs);
    }
    expect(PACING.maxGlanceMs).toBeLessThanOrEqual(PACING.minActionDelayMs);
  });
});
