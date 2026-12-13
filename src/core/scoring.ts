import type { Settings } from '@/settings/schema';
import { extractContacts, hasRealWebsite } from './extraction';
import { findExactTerms, findTerms, normalizeText } from './text';
import { daysSince } from './time';
import type { LeadTag, ProfileSnapshot, TimelineSnapshot } from './types';
import { detectUruguaySignals } from './uruguay';

export type ExclusionReason =
  | 'private'
  | 'verified'
  | 'followers_below_min'
  | 'followers_above_max'
  | 'exclude_keyword'
  | 'no_uruguay_signal'
  | 'inactive'
  | 'not_business'
  | 'below_min_score';

export type ScoreRule =
  | 'uruguaySignal'
  | 'keywordMatch'
  | 'followersInRange'
  | 'followersSweetSpot'
  | 'businessOrCategory'
  | 'activeWithin30Days'
  | 'activeWithin60Days'
  | 'contactFound'
  | 'noRealWebsite'
  | 'weakSocialPresence'
  | 'chainPenalty';

export interface ScoreItem {
  rule: ScoreRule;
  points: number;
  detail?: string;
}

export interface ScoreResult {
  qualified: boolean;
  /** Hard exclusion or "below_min_score"; null when qualified. */
  exclusionReason: ExclusionReason | null;
  exclusionDetail: string | null;
  score: number;
  breakdown: ScoreItem[];
  tags: LeadTag[];
  whatsapp: string[];
  phones: string[];
  emails: string[];
  uruguaySignals: string[];
  keywordMatches: string[];
  hasRealWebsite: boolean;
  lastActivityAt: number | null;
  lastPostAt: number | null;
}

export const SWEET_SPOT = { min: 500, max: 5000 } as const;
export const WEAK_SOCIAL = {
  mediaCountBelow: 40,
  lastPostMinDays: 14,
  lastPostMaxDays: 60,
} as const;

const CHAIN_RE =
  /(?<![\p{L}])(sucursal(es)?|locales|sedes|franquicia(s)?|cadena de|\d+\s*(locales|sucursales|sedes))(?![\p{L}])/u;

function chainSignal(text: string): string | null {
  const norm = normalizeText(text);
  const m = CHAIN_RE.exec(norm);
  if (m) return m[0];
  if ((text.match(/📍/gu) ?? []).length >= 2) return 'varias ubicaciones';
  return null;
}

/** Pure scoring of one profile. `now` is epoch ms. */
export function scoreProfile(
  profile: ProfileSnapshot,
  timeline: TimelineSnapshot | null,
  settings: Settings,
  now: number,
): ScoreResult {
  const f = settings.filters;
  const w = settings.weights;
  const linkText = profile.bioLinks.map((l) => `${l.url} ${l.title ?? ''}`).join(' ');
  const contacts = extractContacts(profile.biography, profile.bioLinks);
  const uruguaySignals = detectUruguaySignals({
    fullName: profile.fullName,
    biography: profile.biography,
    city: profile.city,
    address: profile.address,
    zip: profile.zip,
    linkText,
  });
  const descriptive = `${profile.fullName}\n${profile.biography}\n${profile.category ?? ''}`;
  const keywordMatches = findTerms(descriptive, [
    ...settings.businessKeywords,
    ...settings.matchTerms,
  ]);
  const realWebsite = hasRealWebsite(
    profile.externalUrl,
    profile.bioLinks,
    settings.linkAggregators,
  );
  const lastPostAt = timeline?.postTimestamps.length ? Math.max(...timeline.postTimestamps) : null;
  const activityCandidates = [lastPostAt, profile.latestReelMediaAt].filter(
    (x): x is number => x !== null && x > 0,
  );
  const lastActivityAt = activityCandidates.length ? Math.max(...activityCandidates) : null;
  const followers = profile.followers;

  // Points
  const breakdown: ScoreItem[] = [];
  const tags: LeadTag[] = [];
  const add = (rule: ScoreRule, points: number, detail?: string) => {
    if (points !== 0)
      breakdown.push(detail === undefined ? { rule, points } : { rule, points, detail });
  };
  if (uruguaySignals.length) add('uruguaySignal', w.uruguaySignal, uruguaySignals.join(', '));
  if (keywordMatches.length) add('keywordMatch', w.keywordMatch, keywordMatches.join(', '));
  const inRange = followers !== null && followers >= f.followersMin && followers <= f.followersMax;
  if (inRange) {
    add('followersInRange', w.followersInRange);
    if (followers >= SWEET_SPOT.min && followers <= SWEET_SPOT.max) {
      add('followersSweetSpot', w.followersSweetSpot);
    }
  }
  if (profile.isBusiness === true || (profile.category ?? '').trim() !== '') {
    add('businessOrCategory', w.businessOrCategory, profile.category ?? undefined);
  }
  if (lastActivityAt !== null) {
    const days = daysSince(lastActivityAt, now);
    if (days <= 30) add('activeWithin30Days', w.activeWithin30Days);
    else if (days <= 60) add('activeWithin60Days', w.activeWithin60Days);
  }
  if (contacts.whatsapp.length || contacts.phones.length) add('contactFound', w.contactFound);
  if (!realWebsite) {
    add('noRealWebsite', w.noRealWebsite);
    tags.push('web');
  }
  const lastPostDays = lastPostAt === null ? null : daysSince(lastPostAt, now);
  const weakByCount =
    profile.mediaCount !== null && profile.mediaCount < WEAK_SOCIAL.mediaCountBelow;
  const weakByDate =
    lastPostDays !== null &&
    lastPostDays >= WEAK_SOCIAL.lastPostMinDays &&
    lastPostDays <= WEAK_SOCIAL.lastPostMaxDays;
  if (weakByCount || weakByDate) {
    add(
      'weakSocialPresence',
      w.weakSocialPresence,
      weakByCount ? `${profile.mediaCount} posts` : undefined,
    );
    tags.push('redes');
  }
  const chain = chainSignal(`${profile.fullName}\n${profile.biography}`);
  if (chain) add('chainPenalty', w.chainPenalty, chain);

  const raw = breakdown.reduce((sum, item) => sum + item.points, 0);
  const score = Math.max(0, Math.min(100, raw));

  // Hard exclusions, in a fixed order so the stored reason is stable.
  let exclusionReason: ExclusionReason | null = null;
  let exclusionDetail: string | null = null;
  const excluded = (reason: ExclusionReason, detail?: string) => {
    if (exclusionReason === null) {
      exclusionReason = reason;
      exclusionDetail = detail ?? null;
    }
  };
  if (f.excludePrivate && profile.isPrivate === true) excluded('private');
  if (f.excludeVerified && profile.isVerified === true) excluded('verified');
  if (followers !== null && followers < f.followersMin)
    excluded('followers_below_min', String(followers));
  if (followers !== null && followers > f.followersMax)
    excluded('followers_above_max', String(followers));
  const excludedTerms = findExactTerms(descriptive, f.excludeKeywords);
  if (excludedTerms.length) excluded('exclude_keyword', excludedTerms.join(', '));
  if (f.requireUruguaySignal && uruguaySignals.length === 0) excluded('no_uruguay_signal');
  if (lastActivityAt !== null && daysSince(lastActivityAt, now) > f.maxDaysSinceActivity) {
    excluded('inactive', `${Math.floor(daysSince(lastActivityAt, now))} días`);
  }
  if (f.onlyBusiness && profile.isBusiness !== true && !(profile.category ?? '').trim()) {
    excluded('not_business');
  }
  if (score < f.minScore) excluded('below_min_score', String(score));

  return {
    qualified: exclusionReason === null,
    exclusionReason,
    exclusionDetail,
    score,
    breakdown,
    tags,
    whatsapp: contacts.whatsapp,
    phones: contacts.phones,
    emails: contacts.emails,
    uruguaySignals,
    keywordMatches,
    hasRealWebsite: realWebsite,
    lastActivityAt,
    lastPostAt,
  };
}
