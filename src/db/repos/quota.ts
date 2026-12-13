import type { DailyQuota } from '@/core/scheduler';
import type { DateKey } from '@/core/time';
import { db } from '../index';
import type { QuotaRecord } from '../schema';

export async function getQuota(date: DateKey, planned?: DailyQuota): Promise<QuotaRecord> {
  return (
    (await db.quota.get(date)) ?? {
      date,
      searches: 0,
      profiles: 0,
      plannedSearches: planned?.searches ?? 0,
      plannedProfiles: planned?.profiles ?? 0,
    }
  );
}

export async function setPlannedQuota(date: DateKey, planned: DailyQuota): Promise<void> {
  await db.transaction('rw', db.quota, async () => {
    const q = await getQuota(date);
    await db.quota.put({
      ...q,
      plannedSearches: planned.searches,
      plannedProfiles: planned.profiles,
    });
  });
}

export async function incrementQuota(
  date: DateKey,
  kind: 'searches' | 'profiles',
): Promise<QuotaRecord> {
  return db.transaction('rw', db.quota, async () => {
    const q = await getQuota(date);
    const next = { ...q, [kind]: q[kind] + 1 };
    await db.quota.put(next);
    return next;
  });
}
