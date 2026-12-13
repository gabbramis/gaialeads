import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '@/settings/schema';
import { makeProfile } from '@/test/factories';
import { scoreProfile, type ExclusionReason } from './scoring';
import { DAY_MS } from './time';
import type { ProfileSnapshot } from './types';

const NOW = Date.UTC(2026, 11, 13, 15, 0);
const daysAgo = (d: number) => NOW - d * DAY_MS;

function score(
  overrides: Partial<ProfileSnapshot>,
  settings: Settings = defaultSettings(),
  posts?: number[],
) {
  return scoreProfile(
    makeProfile(overrides),
    posts ? { username: null, postTimestamps: posts } : null,
    settings,
    NOW,
  );
}

describe('hard exclusions', () => {
  it.each<[string, Partial<ProfileSnapshot>, ExclusionReason | null]>([
    ['qualified baseline', {}, null],
    ['private', { isPrivate: true }, 'private'],
    ['verified', { isVerified: true }, 'verified'],
    ['below min followers', { followers: 150 }, 'followers_below_min'],
    ['above max followers', { followers: 20000 }, 'followers_above_max'],
    ['exclude keyword', { fullName: 'Peluquería Oficial' }, 'exclude_keyword'],
    ['franchise', { biography: 'Franquicia líder 099 123 456 Pocitos' }, 'exclude_keyword'],
    [
      'no uruguay signal',
      { fullName: 'Hair Studio', biography: 'Cortes', city: null, category: 'Hair Salon' },
      'no_uruguay_signal',
    ],
    ['inactive', { latestReelMediaAt: daysAgo(90) }, 'inactive'],
  ])('%s', (_label, overrides, expected) => {
    expect(score(overrides).exclusionReason).toBe(expected);
  });

  it('respects toggles', () => {
    const s = defaultSettings();
    s.filters.excludePrivate = false;
    s.filters.excludeVerified = false;
    s.filters.requireUruguaySignal = false;
    expect(
      score({ isPrivate: true, isVerified: true, city: null, biography: 'Cortes' }, s)
        .exclusionReason,
    ).not.toBe('private');
  });

  it('onlyBusiness excludes personal accounts without category', () => {
    const s = defaultSettings();
    s.filters.onlyBusiness = true;
    expect(score({ isBusiness: false, category: '' }, s).exclusionReason).toBe('not_business');
    expect(score({ isBusiness: false, category: 'Hair Salon' }, s).exclusionReason).toBe(null);
  });

  it('marks low scores as below_min_score', () => {
    const s = defaultSettings();
    s.filters.minScore = 95;
    const r = score({}, s);
    expect(r.qualified).toBe(false);
    expect(r.exclusionReason).toBe('below_min_score');
  });

  it('unknown follower count and activity are not exclusions', () => {
    expect(score({ followers: null, latestReelMediaAt: null }).exclusionReason).toBe(null);
  });
});

describe('points', () => {
  it('builds the expected breakdown for a typical lead', () => {
    const r = score({ latestReelMediaAt: daysAgo(3), mediaCount: 25 });
    const rules = Object.fromEntries(r.breakdown.map((b) => [b.rule, b.points]));
    expect(rules).toEqual({
      uruguaySignal: 25,
      keywordMatch: 15,
      followersInRange: 10,
      followersSweetSpot: 5,
      businessOrCategory: 5,
      activeWithin30Days: 15,
      contactFound: 10,
      noRealWebsite: 15,
      weakSocialPresence: 8,
    });
    expect(r.score).toBe(100); // 108 capped
    expect(r.tags).toEqual(['web', 'redes']);
    expect(r.whatsapp).toEqual(['+59899123456']);
  });

  it.each<[string, Partial<ProfileSnapshot>, number[] | undefined, string, number | undefined]>([
    ['activity 45 days', { latestReelMediaAt: daysAgo(45) }, undefined, 'activeWithin60Days', 8],
    ['no sweet spot', { followers: 300 }, undefined, 'followersSweetSpot', undefined],
    ['weak by last post 20 days', { mediaCount: 300 }, [daysAgo(20)], 'weakSocialPresence', 8],
    [
      'not weak with recent post',
      { mediaCount: 300 },
      [daysAgo(2)],
      'weakSocialPresence',
      undefined,
    ],
    [
      'real website removes web points',
      { externalUrl: 'https://ficticio.uy' },
      undefined,
      'noRealWebsite',
      undefined,
    ],
    [
      'aggregator keeps web points',
      { externalUrl: 'https://linktr.ee/x' },
      undefined,
      'noRealWebsite',
      15,
    ],
    ['chain penalty', { biography: '3 locales en Montevideo' }, undefined, 'chainPenalty', -20],
    ['multiple pins', { biography: '📍 Pocitos 📍 Carrasco' }, undefined, 'chainPenalty', -20],
    [
      'category only',
      { isBusiness: false, category: 'Barber Shop' },
      undefined,
      'businessOrCategory',
      5,
    ],
    ['no contact', { biography: 'Pocitos, Montevideo' }, undefined, 'contactFound', undefined],
  ])('%s', (_label, overrides, posts, rule, expected) => {
    const r = score(overrides, defaultSettings(), posts);
    expect(r.breakdown.find((b) => b.rule === rule)?.points).toBe(expected);
  });

  it('uses custom weights', () => {
    const s = defaultSettings();
    s.weights.uruguaySignal = 40;
    expect(score({}, s).breakdown.find((b) => b.rule === 'uruguaySignal')?.points).toBe(40);
  });

  it('never goes below zero', () => {
    const s = defaultSettings();
    s.weights.chainPenalty = -100;
    expect(score({ biography: 'sucursal centro' }, s).score).toBeGreaterThanOrEqual(0);
  });

  it('prefers the newest of last post and stories as activity', () => {
    const r = score({ latestReelMediaAt: daysAgo(50) }, defaultSettings(), [daysAgo(5)]);
    expect(r.lastActivityAt).toBe(daysAgo(5));
    expect(r.lastPostAt).toBe(daysAgo(5));
  });
});
