import { describe, expect, it } from 'vitest';
import { initialKillSwitch, recordBlockEvent } from './killSwitch';
import { computeStatus } from './status';

const NOW = 1_000_000;

describe('computeStatus', () => {
  const ks = initialKillSwitch();
  it.each([
    ['idle', { userPaused: false, killSwitch: ks, sessionActive: false }, 'idle'],
    ['running', { userPaused: false, killSwitch: ks, sessionActive: true }, 'running'],
    ['user paused', { userPaused: true, killSwitch: ks, sessionActive: true }, 'paused'],
    [
      'kill switch pause',
      {
        userPaused: false,
        killSwitch: recordBlockEvent(ks, 'blocked_http', NOW),
        sessionActive: false,
      },
      'paused',
    ],
    [
      'blocked',
      {
        userPaused: true,
        killSwitch: { ...ks, level: 3 as const, disabled: true },
        sessionActive: false,
      },
      'blocked',
    ],
  ])('%s', (_label, input, expected) => {
    expect(computeStatus({ ...input, now: NOW }).status).toBe(expected);
  });
});
