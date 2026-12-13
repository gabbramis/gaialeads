import type { ScoreResult } from '@/core/scoring';
import type { LeadSource, LeadStatus, ProfileSnapshot } from '@/core/types';
import { db } from '../index';
import { buildLeadRecord, isFreshLead } from '../leadRecord';
import type { LeadRecord } from '../schema';

export async function upsertLead(
  profile: ProfileSnapshot,
  score: ScoreResult,
  source: LeadSource,
  now: number,
): Promise<LeadRecord> {
  return db.transaction('rw', db.leads, async () => {
    const existing = await db.leads.get(profile.pk);
    const record = buildLeadRecord(profile, score, source, existing, now);
    await db.leads.put(record);
    return record;
  });
}

export async function isKnownLead(
  pk: string,
  now: number,
  refetchAfterDays: number,
): Promise<boolean> {
  return isFreshLead(await db.leads.get(pk), now, refetchAfterDays);
}

export async function setLeadStatus(
  pks: string[],
  status: LeadStatus,
  now = Date.now(),
): Promise<void> {
  await db.leads.where('pk').anyOf(pks).modify({ status, statusChangedAt: now });
}

export async function setLeadNotes(pk: string, notes: string): Promise<void> {
  await db.leads.update(pk, { notes });
}
