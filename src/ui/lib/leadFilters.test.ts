import { describe, expect, it } from 'vitest';
import { scoreProfile } from '@/core/scoring';
import { buildLeadRecord } from '@/db/leadRecord';
import { defaultSettings } from '@/settings/schema';
import { makeProfile } from '@/test/factories';
import { distinctAreas, EMPTY_FILTERS, filterLeads, leadsToCsv } from './leadFilters';

const NOW = Date.UTC(2026, 11, 13);

function lead(
  overrides: Parameters<typeof makeProfile>[0],
  extra: Partial<ReturnType<typeof buildLeadRecord>> = {},
) {
  const p = makeProfile(overrides);
  return {
    ...buildLeadRecord(
      p,
      scoreProfile(p, null, defaultSettings(), NOW),
      { type: 'search', query: 'q', depth: 0 },
      undefined,
      NOW,
    ),
    ...extra,
  };
}

const leads = [
  lead({ pk: '1', username: 'demo_uno', city: 'Pocitos' }),
  lead(
    { pk: '2', username: 'demo_dos', city: 'Carrasco', followers: 9000 },
    { status: 'contacted', notes: 'llamar lunes' },
  ),
  lead({ pk: '3', username: 'demo_tres', isPrivate: true }),
];

describe('filterLeads', () => {
  it.each<[string, Partial<typeof EMPTY_FILTERS>, string[]]>([
    ['default hides unqualified', {}, ['1', '2']],
    ['include unqualified', { includeUnqualified: true }, ['1', '2', '3']],
    ['status', { status: 'contacted' }, ['2']],
    ['text in notes', { text: 'LUNES' }, ['2']],
    ['area', { area: 'pocitos' }, ['1']],
    ['followers range', { followersMin: 5000 }, ['2']],
    ['score range', { scoreMin: 101 }, []],
    ['tag', { tag: 'web' }, ['1', '2']],
  ])('%s', (_label, f, expected) => {
    expect(filterLeads(leads, { ...EMPTY_FILTERS, ...f }).map((l) => l.pk)).toEqual(expected);
  });
});

it('lists distinct areas', () => {
  expect(distinctAreas(leads)).toEqual(['Carrasco', 'Montevideo', 'Pocitos']);
});

it('exports CSV with a header and one row per lead', () => {
  const csv = leadsToCsv(leads.slice(0, 2));
  const lines = csv.trim().split('\r\n');
  expect(lines).toHaveLength(3);
  expect(lines[0]).toContain('usuario,nombre,puntaje');
  expect(lines[1]).toContain('099 123 456');
});
