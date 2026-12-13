import { describe, expect, it } from 'vitest';
import { createSeededRng } from '@/core/rng';
import { HARD_CAPS } from '@/settings/schema';
import { generateSyntheticData } from './syntheticData';

const NOW = Date.UTC(2026, 11, 13, 16);

describe('generateSyntheticData', () => {
  const data = generateSyntheticData(createSeededRng(1), NOW, 'America/Montevideo');

  it('only produces obviously fake accounts', () => {
    for (const lead of data.leads) {
      expect(lead.username.startsWith('fake_')).toBe(true);
      for (const email of lead.emails) expect(email.endsWith('.example')).toBe(true);
      if (lead.externalUrl && !lead.externalUrl.includes('linktr.ee')) {
        expect(lead.externalUrl).toMatch(/\.example$/);
      }
    }
  });

  it('has a realistic mix', () => {
    expect(data.leads.length).toBe(80);
    expect(data.leads.some((l) => l.qualified)).toBe(true);
    expect(data.leads.some((l) => !l.qualified)).toBe(true);
    expect(data.leads.some((l) => l.tags.includes('web'))).toBe(true);
    expect(new Set(data.leads.map((l) => l.pk)).size).toBe(80);
  });

  it('respects quotas in the fake plan', () => {
    expect(data.quota.searches).toBeLessThanOrEqual(HARD_CAPS.searches);
    expect(data.quota.profiles).toBeLessThanOrEqual(data.quota.plannedProfiles);
  });
});
