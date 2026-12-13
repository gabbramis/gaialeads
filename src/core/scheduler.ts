import { HARD_CAPS } from '@/settings/schema';
import { chance, randomId, randomInt, uniform, type Rng } from './rng';
import { daysBetween, MINUTE_MS, zonedTimeToUtc, type DateKey } from './time';

export interface DailyQuota {
  searches: number;
  profiles: number;
}

export type PlannedSessionStatus = 'planned' | 'running' | 'done' | 'skipped' | 'interrupted';

export interface PlannedSession {
  id: string;
  kind: 'scheduled' | 'manual';
  start: number;
  durationMs: number;
  plannedActions: number;
  status: PlannedSessionStatus;
}

export interface DayPlan {
  date: DateKey;
  timezone: string;
  dayOff: boolean;
  quota: DailyQuota;
  sessions: PlannedSession[];
  createdAt: number;
}

export const RAMP: readonly { throughDay: number; quota: DailyQuota }[] = [
  { throughDay: 7, quota: { searches: 20, profiles: 30 } },
  { throughDay: 14, quota: { searches: 30, profiles: 60 } },
  { throughDay: Infinity, quota: { searches: 40, profiles: 90 } },
];

export const PLAN_BOUNDS = {
  minSessions: 3,
  maxSessions: 5,
  minDurationMin: 10,
  maxDurationMin: 25,
  minActions: 8,
  maxActions: 20,
  minGapMin: 45,
  maxGapMin: 180,
} as const;

export const PACING = {
  minActionDelayMs: 6_000,
  maxActionDelayMs: 20_000,
  longPauseChance: 0.1,
  minLongPauseMs: 30_000,
  maxLongPauseMs: 90_000,
  minDwellMs: 3_000,
  maxDwellMs: 10_000,
  minKeystrokeMs: 60,
  maxKeystrokeMs: 180,
  scrollChance: 0.3,
  /** Looking at fresh search results before clicking one. */
  minGlanceMs: 2_000,
  maxGlanceMs: 6_000,
} as const;

export const DAY_OFF_PROBABILITY = 1 / 7;
export const QUOTA_JITTER = 0.25;
/** A planned session may still start this long after its planned time; later it is skipped. */
export const MISSED_GRACE_MS = 10 * MINUTE_MS;

/** 1-based day number since the ramp started. */
export function rampDay(rampStart: DateKey, date: DateKey): number {
  return Math.max(1, daysBetween(rampStart, date) + 1);
}

export function rampQuota(day: number): DailyQuota {
  const step = RAMP.find((r) => day <= r.throughDay) ?? RAMP[RAMP.length - 1];
  return { ...(step?.quota ?? { searches: 0, profiles: 0 }) };
}

export function clampToHardCaps(q: DailyQuota): DailyQuota {
  return {
    searches: Math.max(0, Math.min(HARD_CAPS.searches, Math.round(q.searches))),
    profiles: Math.max(0, Math.min(HARD_CAPS.profiles, Math.round(q.profiles))),
  };
}

export interface QuotaOverrides {
  searchesPerDay: number | null;
  profilesPerDay: number | null;
}

/** Base quota (override or ramp) with ±25% jitter, clamped to the hard caps. */
export function dailyQuota(day: number, overrides: QuotaOverrides, rng: Rng): DailyQuota {
  const ramp = rampQuota(day);
  const base = {
    searches: overrides.searchesPerDay ?? ramp.searches,
    profiles: overrides.profilesPerDay ?? ramp.profiles,
  };
  return clampToHardCaps({
    searches: base.searches * uniform(rng, 1 - QUOTA_JITTER, 1 + QUOTA_JITTER),
    profiles: base.profiles * uniform(rng, 1 - QUOTA_JITTER, 1 + QUOTA_JITTER),
  });
}

export interface PlanDayInput {
  date: DateKey;
  timezone: string;
  windowStart: string;
  windowEnd: string;
  rampStart: DateKey;
  overrides: QuotaOverrides;
  rng: Rng;
  now: number;
  /** Do not place sessions before this instant (used when planning mid-day). */
  notBefore?: number;
}

/**
 * Plans one day: day off or 3-5 sessions with random durations and gaps inside the window. The
 * block of sessions is shifted by a random offset, and start times carry random seconds, so no
 * two days look alike.
 */
export function planDay(input: PlanDayInput): DayPlan {
  const { rng } = input;
  const day = rampDay(input.rampStart, input.date);
  const quota = dailyQuota(day, input.overrides, rng);
  const base: DayPlan = {
    date: input.date,
    timezone: input.timezone,
    dayOff: false,
    quota,
    sessions: [],
    createdAt: input.now,
  };
  if (chance(rng, DAY_OFF_PROBABILITY)) return { ...base, dayOff: true };

  const windowStart = zonedTimeToUtc(input.date, input.windowStart, input.timezone);
  const windowEnd = zonedTimeToUtc(input.date, input.windowEnd, input.timezone);
  const effectiveStart = Math.max(windowStart, input.notBefore ?? windowStart);
  const available = windowEnd - effectiveStart;
  const b = PLAN_BOUNDS;
  if (available < b.minDurationMin * MINUTE_MS) return base;

  let count = randomInt(rng, b.minSessions, b.maxSessions);
  for (let attempt = 0; attempt < 40 && count > 0; attempt++) {
    const durations = Array.from(
      { length: count },
      () => randomInt(rng, b.minDurationMin * 60, b.maxDurationMin * 60) * 1000,
    );
    const gaps = Array.from(
      { length: count - 1 },
      () => randomInt(rng, b.minGapMin * 60, b.maxGapMin * 60) * 1000,
    );
    const total = durations.reduce((s, x) => s + x, 0) + gaps.reduce((s, x) => s + x, 0);
    if (total > available) {
      if (attempt % 4 === 3) count--;
      continue;
    }
    let cursor = effectiveStart + Math.floor(uniform(rng, 0, available - total));
    const sessions: PlannedSession[] = durations.map((durationMs, i) => {
      const session: PlannedSession = {
        id: randomId(rng, `s_${input.date}_`),
        kind: 'scheduled',
        start: cursor,
        durationMs,
        plannedActions: randomInt(rng, b.minActions, b.maxActions),
        status: 'planned',
      };
      cursor += durationMs + (gaps[i] ?? 0);
      return session;
    });
    return { ...base, sessions };
  }
  return base;
}

export interface ReconcileResult {
  plan: DayPlan;
  /** Planned session that should start now, if any. */
  due: PlannedSession | null;
  /** Next instant worth waking up for a planned session today, or null. */
  nextStartAt: number | null;
  /** Sessions newly marked as skipped (missed while Chrome was closed or the worker slept). */
  skipped: PlannedSession[];
}

/**
 * Reconciles a persisted plan with the current time. Missed sessions are skipped, never caught
 * up. Sessions left "running" past their end are closed as interrupted.
 */
export function reconcilePlan(
  plan: DayPlan,
  now: number,
  activeSessionId: string | null,
): ReconcileResult {
  const skipped: PlannedSession[] = [];
  let due: PlannedSession | null = null;
  const sessions = plan.sessions.map((s) => {
    if (s.status === 'running' && s.id !== activeSessionId && now > s.start + s.durationMs) {
      return { ...s, status: 'interrupted' as const };
    }
    if (s.status !== 'planned') return s;
    if (now > s.start + MISSED_GRACE_MS) {
      const updated = { ...s, status: 'skipped' as const };
      skipped.push(updated);
      return updated;
    }
    if (now >= s.start && due === null) due = s;
    return s;
  });
  const upcoming = sessions
    .filter((s) => s.status === 'planned' && s.start > now)
    .map((s) => s.start);
  return {
    plan: { ...plan, sessions },
    due,
    nextStartAt: upcoming.length ? Math.min(...upcoming) : null,
    skipped,
  };
}

/** Builds an ad-hoc session for "Run a session now". */
export function manualSession(rng: Rng, now: number, date: DateKey): PlannedSession {
  const b = PLAN_BOUNDS;
  return {
    id: randomId(rng, `m_${date}_`),
    kind: 'manual',
    start: now,
    durationMs: randomInt(rng, b.minDurationMin * 60, b.maxDurationMin * 60) * 1000,
    plannedActions: randomInt(rng, b.minActions, b.maxActions),
    status: 'planned',
  };
}

/** 6-20 s between actions, with a 10% chance of a 30-90 s pause. */
export function nextActionDelayMs(rng: Rng): number {
  const p = PACING;
  return Math.round(
    chance(rng, p.longPauseChance)
      ? uniform(rng, p.minLongPauseMs, p.maxLongPauseMs)
      : uniform(rng, p.minActionDelayMs, p.maxActionDelayMs),
  );
}

/** 2-6 s: the pause between a search and clicking one of its results, still on screen. */
export function glanceDelayMs(rng: Rng): number {
  return Math.round(uniform(rng, PACING.minGlanceMs, PACING.maxGlanceMs));
}

export function dwellMs(rng: Rng): number {
  return Math.round(uniform(rng, PACING.minDwellMs, PACING.maxDwellMs));
}

export function keystrokeDelayMs(rng: Rng): number {
  return Math.round(uniform(rng, PACING.minKeystrokeMs, PACING.maxKeystrokeMs));
}

export function shouldScroll(rng: Rng): boolean {
  return chance(rng, PACING.scrollChance);
}

/** Small scroll distance in pixels, mostly downward. */
export function scrollDelta(rng: Rng): number {
  const px = randomInt(rng, 120, 520);
  return chance(rng, 0.2) ? -px : px;
}

/**
 * Applies a fresh plan (after a settings change) to today's persisted plan. Sessions that already
 * ran, were skipped or are running are kept; only future planned sessions are replaced, and new
 * ones never overlap a kept session. A day off stays a day off.
 */
export function mergeReplan(old: DayPlan, fresh: DayPlan): DayPlan {
  if (old.dayOff) return { ...old, quota: fresh.quota };
  const kept = old.sessions.filter((s) => s.status !== 'planned');
  const keptEnd = kept.reduce((max, s) => Math.max(max, s.start + s.durationMs), 0);
  const added = fresh.dayOff ? [] : fresh.sessions.filter((s) => s.start >= keptEnd);
  return {
    ...old,
    quota: fresh.quota,
    sessions: [...kept, ...added].sort((a, b) => a.start - b.start),
  };
}

/** When the background should wake next: the next planned start, else the next day plus jitter. */
export function nextWakeAt(nextStartAt: number | null, nextDayStart: number, rng: Rng): number {
  if (nextStartAt !== null) return nextStartAt;
  return nextDayStart + randomInt(rng, 1, 20) * MINUTE_MS;
}
