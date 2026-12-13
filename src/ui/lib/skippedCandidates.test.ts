import { describe, expect, it } from 'vitest';
import type { CandidateRecord } from '@/db/schema';
import {
  candidateOrigin,
  countSkippedByReason,
  EMPTY_SKIPPED_FILTERS,
  filterSkipped,
  type SkippedFilters,
} from './skippedCandidates';

function candidate(overrides: Partial<CandidateRecord> & Pick<CandidateRecord, 'pk'>) {
  return {
    username: `fake_${overrides.pk}`,
    fullName: '',
    socialContext: null,
    queryId: null,
    source: { type: 'search', query: 'estética Pocitos', depth: 0 },
    seenAt: 0,
    triage: 'skipped',
    skipReason: 'no_keyword_no_uruguay',
    priority: 0,
    attempts: 0,
    ...overrides,
  } satisfies CandidateRecord;
}

const candidates: CandidateRecord[] = [
  candidate({ pk: '1', fullName: 'Studio Lú', seenAt: 10 }),
  candidate({ pk: '2', skipReason: 'followers_out_of_range', seenAt: 30 }),
  candidate({ pk: '3', skipReason: 'already_known', seenAt: 40 }),
  candidate({ pk: '4', triage: 'pending', skipReason: null, seenAt: 50 }),
  candidate({ pk: '5', triage: 'opened', skipReason: null, seenAt: 60 }),
  candidate({
    pk: '6',
    skipReason: 'exclude_keyword',
    seenAt: 20,
    source: { type: 'chaining', fromPk: '99', depth: 1 },
  }),
];

describe('filterSkipped', () => {
  it.each<[string, Partial<SkippedFilters>, string[]]>([
    ['all reviewable, newest first, no already_known', {}, ['2', '6', '1']],
    ['by reason', { reason: 'followers_out_of_range' }, ['2']],
    ['text matches full name without accents', { text: 'studio lu' }, ['1']],
    ['text matches username', { text: 'FAKE_6' }, ['6']],
    ['text matches search query', { text: 'pocitos' }, ['2', '1']],
    ['reason and text combined', { reason: 'exclude_keyword', text: 'pocitos' }, []],
  ])('%s', (_name, filters, expected) => {
    const result = filterSkipped(candidates, { ...EMPTY_SKIPPED_FILTERS, ...filters });
    expect(result.map((c) => c.pk)).toEqual(expected);
  });
});

describe('countSkippedByReason', () => {
  it('counts only skipped candidates, already_known included', () => {
    expect(countSkippedByReason(candidates)).toEqual({
      already_known: 1,
      no_keyword_no_uruguay: 1,
      followers_out_of_range: 1,
      exclude_keyword: 1,
      private: 0,
      verified: 0,
    });
  });
});

describe('candidateOrigin', () => {
  const names = new Map([['99', 'fake_origen']]);
  it.each<[string, CandidateRecord['source'], string]>([
    [
      'search with query',
      { type: 'search', query: 'uñas Centro', depth: 0 },
      'Búsqueda «uñas Centro»',
    ],
    ['search without query', { type: 'search', depth: 0 }, 'Búsqueda'],
    [
      'chaining from known account',
      { type: 'chaining', fromPk: '99', depth: 1 },
      'Similares de @fake_origen',
    ],
    [
      'chaining from unknown account',
      { type: 'chaining', fromPk: '7', depth: 1 },
      'Cuentas similares',
    ],
  ])('%s', (_name, source, expected) => {
    expect(candidateOrigin(source, names)).toBe(expected);
  });
});
