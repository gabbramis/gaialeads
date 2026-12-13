import { describe, expect, it } from 'vitest';
import { scoreProfile } from '@/core/scoring';
import { defaultSettings } from '@/settings/schema';
import { fixtures } from '@/test/fixtures/instagram';
import {
  parseChaining,
  parseProfile,
  parseResponseText,
  parseSearch,
  parseTimeline,
  postsPerMonth,
} from './parsers';

describe('parseResponseText', () => {
  it.each([
    ['plain', '{"a":1}', { a: 1 }],
    ['for(;;) prefix', 'for (;;);{"a":1}', { a: 1 }],
    ['compact prefix', 'for(;;);{"a":2}', { a: 2 }],
    [
      'multi-document',
      '{"data":{"x":1}}\r\n{"label":"deferred","data":{"y":2}}',
      { data: { x: 1 } },
    ],
    ['garbage', '<html>', undefined],
    ['empty', '', undefined],
  ])('%s', (_label, text, expected) => {
    expect(parseResponseText(text)).toEqual(expected);
  });
});

describe('parseSearch', () => {
  it('normalizes users and ignores hashtags/places', () => {
    const r = parseSearch(fixtures.search);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.users).toHaveLength(3);
    expect(r.data.users[0]).toEqual({
      pk: '9000000001',
      username: 'fixture_pelu_pocitos',
      fullName: 'Fixture Pelu | Peluquería | Pocitos',
      isVerified: false,
      socialContext: '2,345 followers',
      position: 0,
    });
    expect(r.data.users[1]?.pk).toBe('9000000002');
    expect(r.missingPaths).toEqual([]);
  });

  it('keeps valid users and reports broken ones', () => {
    const r = parseSearch(fixtures.searchPartial);
    expect(r.ok && r.data.users.map((u) => u.username)).toEqual(['fixture_ok', 'fixture_ok_2']);
    expect(r.missingPaths).toHaveLength(2);
    expect(r.ok && r.data.users[1]).toMatchObject({ fullName: '', isVerified: null });
  });

  it('accepts empty results', () => {
    expect(parseSearch(fixtures.searchEmpty)).toEqual({
      ok: true,
      data: { users: [] },
      missingPaths: [],
    });
  });

  it.each([
    ['no root', {}],
    ['null root', { data: { xdt_api__v1__fbsearch__topsearch_connection: null } }],
    ['users not array', { data: { xdt_api__v1__fbsearch__topsearch_connection: { users: 'x' } } }],
    [
      'all users broken',
      { data: { xdt_api__v1__fbsearch__topsearch_connection: { users: [{}, { user: {} }] } } },
    ],
  ])('fails on %s', (_label, json) => {
    const r = parseSearch(json);
    expect(r.ok).toBe(false);
    expect(r.missingPaths.length).toBeGreaterThan(0);
  });
});

describe('parseProfile', () => {
  it('normalizes a full profile and ignores unexpected extra fields', () => {
    const r = parseProfile(fixtures.profile);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      pk: '9000000001',
      username: 'fixture_pelu_pocitos',
      followers: 2345,
      mediaCount: 35,
      isBusiness: true,
      category: 'Hair Salon',
      city: 'Montevideo',
      address: null,
      externalUrl: 'https://linktr.ee/fixture_pelu',
      latestReelMediaAt: 1797000000 * 1000,
    });
    expect(r.data.bioLinks).toEqual([{ url: 'https://linktr.ee/fixture_pelu', title: 'Reservas' }]);
    expect(r.missingPaths).toEqual([]);
    expect(JSON.stringify(r.data)).not.toContain('some_future_field');
  });

  it('handles nulls, numeric ids and missing fields', () => {
    const r = parseProfile(fixtures.profileMinimal);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      pk: '9000000020',
      fullName: '',
      biography: '',
      followers: null,
      category: null,
      latestReelMediaAt: null,
      bioLinks: [],
    });
    expect(r.missingPaths).toEqual(
      expect.arrayContaining([
        'data.user.following_count',
        'data.user.media_count',
        'data.user.bio_links',
      ]),
    );
  });

  it.each([
    ['no user', { data: {} }],
    ['errors payload', fixtures.profileErrors],
    ['no username', { data: { user: { pk: '1', follower_count: 1, biography: '' } } }],
    ['wrong types', { data: { user: { pk: '1', username: 'x', follower_count: 'many' } } }],
  ])('fails on %s', (_label, json) => {
    expect(parseProfile(json).ok).toBe(false);
  });

  it('feeds scoring end to end', () => {
    const r = parseProfile(fixtures.profile);
    if (!r.ok) throw new Error('fixture must parse');
    const score = scoreProfile(r.data, null, defaultSettings(), 1797000000 * 1000 + 86_400_000);
    expect(score.qualified).toBe(true);
    expect(score.whatsapp).toEqual(['+59899000001']);
    expect(score.tags).toEqual(['web', 'redes']);
  });
});

describe('parseChaining', () => {
  it('normalizes users and skips broken ones', () => {
    const r = parseChaining(fixtures.chaining);
    expect(r.ok && r.data.users.map((u) => [u.pk, u.username, u.isPrivate])).toEqual([
      ['9000000101', 'fixture_similar_uno', false],
      ['9000000102', 'fixture_similar_dos', true],
    ]);
    expect(r.missingPaths).toHaveLength(1);
  });
});

describe('parseTimeline', () => {
  it('extracts post timestamps from edges', () => {
    const r = parseTimeline(fixtures.timelineEdges);
    expect(r.ok && r.data).toEqual({
      username: 'fixture_pelu_pocitos',
      postTimestamps: [1796900000000, 1796000000000, 1795000000000],
    });
  });

  it('degrades gracefully on an unknown inner shape', () => {
    const r = parseTimeline(fixtures.timelineUnknown);
    expect(r.ok && r.data.postTimestamps).toEqual([]);
    expect(r.missingPaths.length).toBe(1);
  });

  it('fails only when the root is missing', () => {
    expect(parseTimeline({ data: {} }).ok).toBe(false);
  });

  it('computes a rough posting frequency', () => {
    expect(postsPerMonth([30 * 86_400_000, 0])).toBe(1);
    expect(postsPerMonth([1])).toBeNull();
  });
});
