import { useLiveQuery } from 'dexie-react-hooks';
import { initialKillSwitch } from '@/core/killSwitch';
import { computeStatus, type StatusInfo } from '@/core/status';
import { dateKeyOf, type DateKey } from '@/core/time';
import { db } from '@/db';
import type { PlanRecord, QuotaRecord, StateRecord } from '@/db/schema';
import { parseSettingsLenient, type Settings } from '@/settings/schema';

export interface AppData {
  settings: Settings;
  state: StateRecord | null;
  today: DateKey;
  plan: PlanRecord | null;
  quota: QuotaRecord | null;
  status: StatusInfo;
}

/** Live view of settings, state, today's plan and quota. Undefined while loading. */
export function useAppData(now: number): AppData | undefined {
  return useLiveQuery(async () => {
    const settingsRecord = await db.settings.get('current');
    const settings = parseSettingsLenient(settingsRecord?.value);
    const state = (await db.state.get('current')) ?? null;
    const today = dateKeyOf(now, settings.schedule.timezone);
    const plan = (await db.plan.get(today)) ?? null;
    const quota = (await db.quota.get(today)) ?? null;
    const status = computeStatus({
      userPaused: settings.schedule.paused,
      killSwitch: state?.killSwitch ?? initialKillSwitch(),
      sessionActive: state?.activeSession !== null && state?.activeSession !== undefined,
      now,
    });
    return { settings, state, today, plan, quota, status };
  }, [now]);
}
