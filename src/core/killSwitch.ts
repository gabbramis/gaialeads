import type { BlockReason } from './stopReasons';
import { DAY_MS, HOUR_MS } from './time';

export interface KillSwitchState {
  /** 0 = clean, 1 = paused 6 h, 2 = paused 24 h, 3 = disabled until manual resume. */
  level: 0 | 1 | 2 | 3;
  pausedUntil: number | null;
  disabled: boolean;
  lastEventAt: number | null;
  history: { at: number; reason: BlockReason; level: number }[];
}

export const PAUSE_BY_LEVEL: Record<1 | 2, number> = { 1: 6 * HOUR_MS, 2: 24 * HOUR_MS };
export const DECAY_AFTER_MS = 7 * DAY_MS;
const HISTORY_LIMIT = 50;

export function initialKillSwitch(): KillSwitchState {
  return { level: 0, pausedUntil: null, disabled: false, lastEventAt: null, history: [] };
}

/** Lowers the level by one for every full 7 days without block events. */
export function decayKillSwitch(state: KillSwitchState, now: number): KillSwitchState {
  if (state.disabled || state.level === 0 || state.lastEventAt === null) return state;
  const steps = Math.floor((now - state.lastEventAt) / DECAY_AFTER_MS);
  if (steps <= 0) return state;
  const level = Math.max(0, state.level - steps) as KillSwitchState['level'];
  return { ...state, level, lastEventAt: state.lastEventAt + steps * DECAY_AFTER_MS };
}

/** Escalates on a block event: 1st pauses 6 h, 2nd pauses 24 h, 3rd disables. */
export function recordBlockEvent(
  state: KillSwitchState,
  reason: BlockReason,
  now: number,
): KillSwitchState {
  const current = decayKillSwitch(state, now);
  const level = Math.min(3, current.level + 1) as KillSwitchState['level'];
  const history = [...current.history, { at: now, reason, level }].slice(-HISTORY_LIMIT);
  if (level === 3) {
    return { level, pausedUntil: null, disabled: true, lastEventAt: now, history };
  }
  return {
    level,
    pausedUntil: now + PAUSE_BY_LEVEL[level as 1 | 2],
    disabled: false,
    lastEventAt: now,
    history,
  };
}

/** Manual resume: clears pauses and the disabled flag. From "disabled" the level stays at 2. */
export function manualResume(state: KillSwitchState): KillSwitchState {
  return {
    ...state,
    level: state.level === 3 ? 2 : state.level,
    pausedUntil: null,
    disabled: false,
  };
}

export type KillSwitchCheck =
  { ok: true } | { ok: false; mode: 'paused'; until: number } | { ok: false; mode: 'disabled' };

export function checkKillSwitch(state: KillSwitchState, now: number): KillSwitchCheck {
  if (state.disabled) return { ok: false, mode: 'disabled' };
  if (state.pausedUntil !== null && now < state.pausedUntil) {
    return { ok: false, mode: 'paused', until: state.pausedUntil };
  }
  return { ok: true };
}
