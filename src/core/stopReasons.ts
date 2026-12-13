/** Every way a session can end. Each stop is written to the event log with one of these. */
export type StopReason =
  | 'actions_done'
  | 'session_time_up'
  | 'quota_reached'
  | 'no_queries_available'
  | 'user_paused'
  | 'user_stopped'
  | 'outside_window'
  | 'killswitch_active'
  | 'tab_unavailable'
  | 'driver_error'
  | 'interrupted'
  | 'demo_mode'
  // Block / failure signals (escalate the kill switch):
  | 'blocked_http'
  | 'graphql_errors'
  | 'login_required'
  | 'challenge'
  | 'action_blocked_dialog'
  | 'zero_results_streak'
  | 'parse_failure_rate';

export type BlockReason = Extract<
  StopReason,
  | 'blocked_http'
  | 'graphql_errors'
  | 'login_required'
  | 'challenge'
  | 'action_blocked_dialog'
  | 'zero_results_streak'
  | 'parse_failure_rate'
>;

export const BLOCK_REASONS: readonly BlockReason[] = [
  'blocked_http',
  'graphql_errors',
  'login_required',
  'challenge',
  'action_blocked_dialog',
  'zero_results_streak',
  'parse_failure_rate',
];

export function isBlockReason(reason: StopReason): reason is BlockReason {
  return (BLOCK_REASONS as readonly StopReason[]).includes(reason);
}

/** Consecutive searches with zero users that count as a block signal. */
export const ZERO_RESULTS_STREAK_LIMIT = 3;
/** Parse failure rate (per session) above which the session stops as a block signal. */
export const PARSE_FAILURE_RATE_LIMIT = 0.5;
export const PARSE_FAILURE_MIN_SAMPLES = 4;
/** Consecutive driver failures (not block signals) before the session stops. */
export const DRIVER_FAILURE_LIMIT = 3;
