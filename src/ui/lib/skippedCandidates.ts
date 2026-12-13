import { normalizeText } from '@/core/text';
import type { SkipReason } from '@/core/triage';
import type { LeadSource } from '@/core/types';
import type { CandidateRecord } from '@/db/schema';

/**
 * Skip reasons worth reviewing for missed leads. "already_known" is left out: those accounts are
 * already in the leads table.
 */
export const REVIEWABLE_SKIP_REASONS = [
  'no_keyword_no_uruguay',
  'followers_out_of_range',
  'exclude_keyword',
  'private',
  'verified',
] as const satisfies readonly SkipReason[];

export type ReviewableSkipReason = (typeof REVIEWABLE_SKIP_REASONS)[number];

export interface SkippedFilters {
  reason: ReviewableSkipReason | 'all';
  text: string;
}

export const EMPTY_SKIPPED_FILTERS: SkippedFilters = { reason: 'all', text: '' };

function isReviewable(reason: SkipReason | null): reason is ReviewableSkipReason {
  return (REVIEWABLE_SKIP_REASONS as readonly string[]).includes(reason ?? '');
}

/** Candidates skipped at triage for a reviewable reason, matching the filters, newest first. */
export function filterSkipped(
  candidates: readonly CandidateRecord[],
  filters: SkippedFilters,
): CandidateRecord[] {
  const needle = normalizeText(filters.text);
  return candidates
    .filter((c) => {
      if (c.triage !== 'skipped' || !isReviewable(c.skipReason)) return false;
      if (filters.reason !== 'all' && c.skipReason !== filters.reason) return false;
      if (!needle) return true;
      const haystack = normalizeText(`${c.username}\n${c.fullName}\n${c.source.query ?? ''}`);
      return haystack.includes(needle);
    })
    .sort((a, b) => b.seenAt - a.seenAt);
}

/** How many skipped candidates there are per reason, already-known ones included. */
export function countSkippedByReason(
  candidates: readonly CandidateRecord[],
): Record<SkipReason, number> {
  const counts: Record<SkipReason, number> = {
    already_known: 0,
    no_keyword_no_uruguay: 0,
    followers_out_of_range: 0,
    exclude_keyword: 0,
    private: 0,
    verified: 0,
  };
  for (const c of candidates) {
    if (c.triage === 'skipped' && c.skipReason) counts[c.skipReason]++;
  }
  return counts;
}

/** Human-readable origin: the search text, or the account whose similar accounts listed it. */
export function candidateOrigin(
  source: LeadSource,
  usernameByPk: ReadonlyMap<string, string>,
): string {
  if (source.type === 'search') return source.query ? `Búsqueda «${source.query}»` : 'Búsqueda';
  const from = source.fromPk ? usernameByPk.get(source.fromPk) : undefined;
  return from ? `Similares de @${from}` : 'Cuentas similares';
}
