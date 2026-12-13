import type { KillSwitchCheck } from './killSwitch';
import type { StopReason } from './stopReasons';

export interface DecisionContext {
  now: number;
  deadline: number;
  plannedActions: number;
  doneActions: number;
  searchesLeft: number;
  profilesLeft: number;
  pendingCandidates: number;
  queriesAvailable: number;
  paused: boolean;
  killSwitch: KillSwitchCheck;
  withinWindow: boolean;
  demoMode: boolean;
}

export type NextAction =
  { kind: 'stop'; reason: StopReason } | { kind: 'openProfile' } | { kind: 'search' };

/**
 * Decides the next step of a running session. Stop conditions come first; then pending
 * candidates are opened before new searches, so search results are used while still fresh.
 */
export function decideNextAction(ctx: DecisionContext): NextAction {
  if (ctx.demoMode) return { kind: 'stop', reason: 'demo_mode' };
  if (ctx.paused) return { kind: 'stop', reason: 'user_paused' };
  if (!ctx.killSwitch.ok) return { kind: 'stop', reason: 'killswitch_active' };
  if (!ctx.withinWindow) return { kind: 'stop', reason: 'outside_window' };
  if (ctx.now >= ctx.deadline) return { kind: 'stop', reason: 'session_time_up' };
  if (ctx.doneActions >= ctx.plannedActions) return { kind: 'stop', reason: 'actions_done' };
  if (ctx.pendingCandidates > 0 && ctx.profilesLeft > 0) return { kind: 'openProfile' };
  if (ctx.searchesLeft > 0 && ctx.queriesAvailable > 0) return { kind: 'search' };
  if (ctx.searchesLeft > 0 && ctx.profilesLeft > 0 && ctx.pendingCandidates === 0) {
    return { kind: 'stop', reason: 'no_queries_available' };
  }
  return { kind: 'stop', reason: 'quota_reached' };
}
