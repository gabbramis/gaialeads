import type { ScoreResult } from '@/core/scoring';
import type { LeadSource, ProfileSnapshot } from '@/core/types';
import type { LeadRecord } from './schema';

/**
 * Builds the stored lead from a normalized profile and its score. Keeps the user's own data
 * (status, notes) and the original source when the lead already exists.
 */
export function buildLeadRecord(
  profile: ProfileSnapshot,
  score: ScoreResult,
  source: LeadSource,
  existing: LeadRecord | undefined,
  now: number,
): LeadRecord {
  return {
    pk: profile.pk,
    username: profile.username,
    fullName: profile.fullName,
    biography: profile.biography,
    externalUrl: profile.externalUrl,
    bioLinks: profile.bioLinks,
    followers: profile.followers,
    following: profile.following,
    mediaCount: profile.mediaCount,
    isBusiness: profile.isBusiness,
    category: profile.category,
    city: profile.city,
    address: profile.address,
    isPrivate: profile.isPrivate,
    isVerified: profile.isVerified,
    whatsapp: score.whatsapp,
    phones: score.phones,
    emails: score.emails,
    uruguaySignals: score.uruguaySignals,
    keywordMatches: score.keywordMatches,
    hasRealWebsite: score.hasRealWebsite,
    score: score.score,
    scoreBreakdown: score.breakdown,
    tags: score.tags,
    qualified: score.qualified,
    exclusionReason: score.exclusionReason,
    exclusionDetail: score.exclusionDetail,
    status: existing?.status ?? 'new',
    statusChangedAt: existing?.statusChangedAt ?? null,
    notes: existing?.notes ?? '',
    source: existing?.source ?? source,
    firstSeenAt: existing?.firstSeenAt ?? now,
    lastFetchedAt: now,
    lastPostAt: score.lastPostAt ?? existing?.lastPostAt ?? null,
    lastActivityAt: score.lastActivityAt ?? existing?.lastActivityAt ?? null,
  };
}

/** True when a profile was fetched recently enough that it must not be opened again. */
export function isFreshLead(
  lead: Pick<LeadRecord, 'lastFetchedAt'> | undefined,
  now: number,
  refetchAfterDays: number,
): boolean {
  return lead !== undefined && now - lead.lastFetchedAt < refetchAfterDays * 86_400_000;
}

/** Area shown in the leads table: city, else the first place-based Uruguay signal. */
export function leadArea(lead: Pick<LeadRecord, 'city' | 'uruguaySignals'>): string {
  if (lead.city?.trim()) return lead.city.trim();
  const place = lead.uruguaySignals
    .map((s) => s.split(':')[1] ?? '')
    .find((v) => v && v !== 'flag' && v !== 'uy' && !v.startsWith('+') && v !== '09x');
  return place ? place.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : '';
}
