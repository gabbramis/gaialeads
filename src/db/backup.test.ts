import { describe, expect, it } from 'vitest';
import { createSeededRng } from '@/core/rng';
import { BACKUP_FORMAT, BACKUP_VERSION, parseBackup } from './backup';
import { generateSyntheticData } from '@/test/syntheticData';

const NOW = Date.UTC(2026, 11, 13, 16);

describe('parseBackup', () => {
  it('accepts a round-tripped export', () => {
    const data = generateSyntheticData(createSeededRng(3), NOW, 'America/Montevideo', 10);
    const json = JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: NOW,
      tables: { ...data, plan: [data.plan], quota: [data.quota], settings: [] },
    });
    const r = parseBackup(json);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.backup.tables.leads).toHaveLength(10);
  });

  it.each([
    ['not json', '{nope'],
    ['wrong format', JSON.stringify({ format: 'other', version: 1, exportedAt: 1, tables: {} })],
    [
      'wrong version',
      JSON.stringify({ format: BACKUP_FORMAT, version: 99, exportedAt: 1, tables: {} }),
    ],
    [
      'lead without pk',
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt: 1,
        tables: { leads: [{ username: 'x' }] },
      }),
    ],
  ])('rejects %s', (_label, json) => {
    expect(parseBackup(json).ok).toBe(false);
  });

  it('repairs bad optional lead fields instead of failing', () => {
    const json = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      tables: {
        leads: [
          {
            pk: '1',
            username: 'fake_x',
            score: 60,
            qualified: true,
            source: { type: 'search', depth: 0 },
            firstSeenAt: 1,
            lastFetchedAt: 1,
            status: 'weird',
            tags: 'nope',
          },
        ],
      },
    });
    const r = parseBackup(json);
    expect(r.ok && r.backup.tables.leads[0]).toMatchObject({
      status: 'new',
      tags: [],
      whatsapp: [],
    });
  });
});
