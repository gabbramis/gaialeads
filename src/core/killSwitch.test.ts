import { describe, expect, it } from 'vitest';
import {
  checkKillSwitch,
  decayKillSwitch,
  initialKillSwitch,
  manualResume,
  recordBlockEvent,
} from './killSwitch';
import { DAY_MS, HOUR_MS } from './time';

const T0 = Date.UTC(2026, 11, 13, 12);

describe('kill switch ladder', () => {
  it('escalates 6 h -> 24 h -> disabled', () => {
    let s = initialKillSwitch();
    expect(checkKillSwitch(s, T0)).toEqual({ ok: true });

    s = recordBlockEvent(s, 'blocked_http', T0);
    expect(s.level).toBe(1);
    expect(checkKillSwitch(s, T0 + 5 * HOUR_MS)).toEqual({
      ok: false,
      mode: 'paused',
      until: T0 + 6 * HOUR_MS,
    });
    expect(checkKillSwitch(s, T0 + 6 * HOUR_MS)).toEqual({ ok: true });

    const t2 = T0 + 7 * HOUR_MS;
    s = recordBlockEvent(s, 'challenge', t2);
    expect(s.level).toBe(2);
    expect(s.pausedUntil).toBe(t2 + 24 * HOUR_MS);

    const t3 = t2 + 25 * HOUR_MS;
    s = recordBlockEvent(s, 'action_blocked_dialog', t3);
    expect(s.level).toBe(3);
    expect(s.disabled).toBe(true);
    expect(checkKillSwitch(s, t3 + 365 * DAY_MS)).toEqual({ ok: false, mode: 'disabled' });
    expect(s.history.map((h) => h.reason)).toEqual([
      'blocked_http',
      'challenge',
      'action_blocked_dialog',
    ]);
  });

  it('stays disabled until manual resume, which keeps level 2', () => {
    let s = initialKillSwitch();
    for (let i = 0; i < 4; i++) s = recordBlockEvent(s, 'login_required', T0 + i * HOUR_MS);
    expect(s.level).toBe(3);
    s = manualResume(s);
    expect(s.level).toBe(2);
    expect(checkKillSwitch(s, T0 + 5 * HOUR_MS)).toEqual({ ok: true });
    s = recordBlockEvent(s, 'login_required', T0 + 6 * HOUR_MS);
    expect(s.disabled).toBe(true);
  });

  it('manual resume clears a timed pause', () => {
    const s = manualResume(recordBlockEvent(initialKillSwitch(), 'graphql_errors', T0));
    expect(checkKillSwitch(s, T0 + HOUR_MS)).toEqual({ ok: true });
    expect(s.level).toBe(1);
  });

  it('decays one level per 7 quiet days', () => {
    let s = recordBlockEvent(initialKillSwitch(), 'blocked_http', T0);
    s = recordBlockEvent(s, 'blocked_http', T0 + HOUR_MS);
    expect(decayKillSwitch(s, T0 + 8 * DAY_MS).level).toBe(1);
    expect(decayKillSwitch(s, T0 + 15 * DAY_MS).level).toBe(0);
    const later = recordBlockEvent(s, 'blocked_http', T0 + 8 * DAY_MS);
    expect(later.level).toBe(2);
  });
});
