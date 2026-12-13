import { describe, expect, it } from 'vitest';
import { scoreProfile } from '@/core/scoring';
import { defaultSettings } from '@/settings/schema';
import { makeProfile } from '@/test/factories';
import { buildLeadRecord, isFreshLead, leadArea } from './leadRecord';

const NOW = Date.UTC(2026, 11, 13);

describe('buildLeadRecord', () => {
  const profile = makeProfile();
  const score = scoreProfile(profile, null, defaultSettings(), NOW);

  it('creates a new lead', () => {
    const lead = buildLeadRecord(
      profile,
      score,
      { type: 'search', query: 'q', depth: 0 },
      undefined,
      NOW,
    );
    expect(lead).toMatchObject({
      pk: profile.pk,
      status: 'new',
      notes: '',
      firstSeenAt: NOW,
      lastFetchedAt: NOW,
    });
    expect(lead.whatsapp).toEqual(['+59899123456']);
  });

  it('keeps user data and the original source on refetch', () => {
    const first = buildLeadRecord(
      profile,
      score,
      { type: 'search', query: 'q', depth: 0 },
      undefined,
      NOW,
    );
    const edited = {
      ...first,
      status: 'contacted' as const,
      notes: 'llamar',
      statusChangedAt: NOW,
    };
    const again = buildLeadRecord(
      profile,
      score,
      { type: 'chaining', fromPk: 'x', depth: 1 },
      edited,
      NOW + 1000,
    );
    expect(again).toMatchObject({
      status: 'contacted',
      notes: 'llamar',
      firstSeenAt: NOW,
      lastFetchedAt: NOW + 1000,
    });
    expect(again.source.type).toBe('search');
  });
});

describe('isFreshLead', () => {
  it.each([
    [undefined, false],
    [{ lastFetchedAt: NOW - 59 * 86_400_000 }, true],
    [{ lastFetchedAt: NOW - 61 * 86_400_000 }, false],
  ])('%j -> %s', (lead, expected) => {
    expect(isFreshLead(lead, NOW, 60)).toBe(expected);
  });
});

describe('leadArea', () => {
  it.each([
    [{ city: 'Montevideo', uruguaySignals: [] }, 'Montevideo'],
    [{ city: null, uruguaySignals: ['phone:+598', 'bio:punta carretas'] }, 'Punta Carretas'],
    [{ city: null, uruguaySignals: ['bio:flag'] }, ''],
  ])('%j', (lead, expected) => {
    expect(leadArea(lead)).toBe(expected);
  });
});
