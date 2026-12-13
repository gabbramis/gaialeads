import type { KillSwitchState } from './killSwitch';

export type RunStatus = 'running' | 'idle' | 'paused' | 'blocked';

export interface StatusInfo {
  status: RunStatus;
  /** Why it is paused: by the user, or by the kill switch (with pausedUntil). */
  pauseReason: 'user' | 'killswitch' | null;
  pausedUntil: number | null;
}

export function computeStatus(input: {
  userPaused: boolean;
  killSwitch: KillSwitchState;
  sessionActive: boolean;
  now: number;
}): StatusInfo {
  const ks = input.killSwitch;
  if (ks.disabled) return { status: 'blocked', pauseReason: 'killswitch', pausedUntil: null };
  if (input.userPaused) return { status: 'paused', pauseReason: 'user', pausedUntil: null };
  if (ks.pausedUntil !== null && input.now < ks.pausedUntil) {
    return { status: 'paused', pauseReason: 'killswitch', pausedUntil: ks.pausedUntil };
  }
  if (input.sessionActive) return { status: 'running', pauseReason: null, pausedUntil: null };
  return { status: 'idle', pauseReason: null, pausedUntil: null };
}
