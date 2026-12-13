import { initialKillSwitch } from '@/core/killSwitch';
import { dateKeyOf } from '@/core/time';
import { db } from '../index';
import type { StateRecord } from '../schema';

export function defaultState(now: number, timezone: string): StateRecord {
  return {
    id: 'current',
    installedAt: now,
    rampStart: dateKeyOf(now, timezone),
    killSwitch: initialKillSwitch(),
    activeSession: null,
    managedTabId: null,
    managedWindowId: null,
    demoSeeded: false,
  };
}

export async function getState(now: number, timezone: string): Promise<StateRecord> {
  const existing = await db.state.get('current');
  if (existing) return existing;
  const fresh = defaultState(now, timezone);
  await db.state.put(fresh);
  return fresh;
}

/** Read-modify-write inside a transaction. */
export async function updateState(
  now: number,
  timezone: string,
  fn: (s: StateRecord) => StateRecord,
): Promise<StateRecord> {
  return db.transaction('rw', db.state, async () => {
    const current = (await db.state.get('current')) ?? defaultState(now, timezone);
    const next = fn(current);
    await db.state.put(next);
    return next;
  });
}
