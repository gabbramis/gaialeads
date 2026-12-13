import { describe, expect, it } from 'vitest';
import { defaultSettings, parseSettingsLenient, settingsSchema } from './schema';

describe('settings schema', () => {
  it('produces full defaults from nothing', () => {
    const s = defaultSettings();
    expect(s.businessKeywords).toContain('peluquería');
    expect(s.locations).toHaveLength(12);
    expect(s.queryTemplate).toBe('{keyword} {location}');
    expect(s.queryCooldownDays).toBe(14);
    expect(s.filters).toMatchObject({
      followersMin: 200,
      followersMax: 15000,
      minScore: 50,
      maxDaysSinceActivity: 60,
    });
    expect(s.snowballMinScore).toBe(70);
    expect(s.schedule.windowStart).toBe('09:00');
    expect(s.limits).toEqual({ searchesPerDay: null, profilesPerDay: null });
    expect(s.weights.chainPenalty).toBe(-20);
  });

  it('does not share default arrays between instances', () => {
    const a = defaultSettings();
    a.locations.push('Atlántida');
    expect(defaultSettings().locations).not.toContain('Atlántida');
  });

  it.each([
    ['quota above hard cap', { limits: { searchesPerDay: 51 } }],
    ['min > max followers', { filters: { followersMin: 500, followersMax: 100 } }],
    ['window end before start', { schedule: { windowStart: '20:00', windowEnd: '10:00' } }],
    ['bad time format', { schedule: { windowStart: '9am' } }],
    ['template without keyword', { queryTemplate: '{location}' }],
  ])('rejects %s', (_label, input) => {
    expect(settingsSchema.safeParse(input).success).toBe(false);
  });

  it('lenient parse keeps valid keys and drops invalid ones', () => {
    const s = parseSettingsLenient({
      locations: ['Pocitos'],
      limits: { searchesPerDay: 999 },
      unknownKey: true,
    });
    expect(s.locations).toEqual(['Pocitos']);
    expect(s.limits.searchesPerDay).toBeNull();
  });

  it('lenient parse survives garbage', () => {
    expect(parseSettingsLenient('nope').queryCooldownDays).toBe(14);
    expect(parseSettingsLenient(null).queryCooldownDays).toBe(14);
  });
});
