import { describe, expect, it } from 'vitest';
import { decideNextAction, type DecisionContext } from './runnerDecision';

const base: DecisionContext = {
  now: 1000,
  deadline: 2000,
  plannedActions: 10,
  doneActions: 0,
  searchesLeft: 5,
  profilesLeft: 5,
  pendingCandidates: 0,
  queriesAvailable: 10,
  paused: false,
  killSwitch: { ok: true },
  withinWindow: true,
  demoMode: false,
};

describe('decideNextAction', () => {
  it.each<[string, Partial<DecisionContext>, string]>([
    ['search when nothing pending', {}, 'search'],
    ['open pending first', { pendingCandidates: 2 }, 'openProfile'],
    ['search when profile quota is out', { pendingCandidates: 2, profilesLeft: 0 }, 'search'],
    ['demo', { demoMode: true }, 'stop:demo_mode'],
    ['paused', { paused: true }, 'stop:user_paused'],
    ['kill switch', { killSwitch: { ok: false, mode: 'disabled' } }, 'stop:killswitch_active'],
    ['window', { withinWindow: false }, 'stop:outside_window'],
    ['time up', { now: 2000 }, 'stop:session_time_up'],
    ['actions done', { doneActions: 10 }, 'stop:actions_done'],
    ['all quota used', { searchesLeft: 0, profilesLeft: 0 }, 'stop:quota_reached'],
    ['search quota used, nothing pending', { searchesLeft: 0 }, 'stop:quota_reached'],
    ['no queries left', { queriesAvailable: 0 }, 'stop:no_queries_available'],
  ])('%s', (_label, ctx, expected) => {
    const r = decideNextAction({ ...base, ...ctx });
    expect(r.kind === 'stop' ? `stop:${r.reason}` : r.kind).toBe(expected);
  });
});
