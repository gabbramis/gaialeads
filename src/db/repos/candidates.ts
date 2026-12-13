import type { SkipReason } from '@/core/triage';
import type { LeadSource } from '@/core/types';
import { db } from '../index';
import type { CandidateRecord } from '../schema';

/** Max attempts to open a candidate before it is marked failed. */
export const MAX_CANDIDATE_ATTEMPTS = 2;

export async function putCandidateIfNew(
  candidate: Omit<CandidateRecord, 'attempts'>,
): Promise<boolean> {
  return db.transaction('rw', db.candidates, async () => {
    if (await db.candidates.get(candidate.pk)) return false;
    await db.candidates.put({ ...candidate, attempts: 0 });
    return true;
  });
}

/** Pending candidates, best first (priority, then newest). */
export async function pendingCandidates(limit: number): Promise<CandidateRecord[]> {
  const pending = await db.candidates.where('triage').equals('pending').toArray();
  return pending.sort((a, b) => b.priority - a.priority || b.seenAt - a.seenAt).slice(0, limit);
}

export async function countPendingCandidates(): Promise<number> {
  return db.candidates.where('triage').equals('pending').count();
}

export async function markCandidate(
  pk: string,
  triage: CandidateRecord['triage'],
  skipReason: SkipReason | null = null,
): Promise<void> {
  await db.candidates.update(pk, { triage, skipReason });
}

/** Records a failed open attempt; gives up after MAX_CANDIDATE_ATTEMPTS. */
export async function recordCandidateFailure(pk: string): Promise<void> {
  await db.transaction('rw', db.candidates, async () => {
    const c = await db.candidates.get(pk);
    if (!c) return;
    const attempts = c.attempts + 1;
    await db.candidates.update(pk, {
      attempts,
      triage: attempts >= MAX_CANDIDATE_ATTEMPTS ? 'failed' : 'pending',
    });
  });
}

export function candidateSourceLabel(source: LeadSource): string {
  return source.type === 'search' ? (source.query ?? '') : `similar:${source.fromPk ?? ''}`;
}
