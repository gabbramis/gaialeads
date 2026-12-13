import { describe, expect, it } from 'vitest';
import { createSeededRng } from './rng';
import { buildQueryCombos, countAvailableQueries, queryKey, selectQueries } from './queries';
import { DAY_MS } from './time';

const NOW = Date.UTC(2026, 11, 13);

describe('buildQueryCombos', () => {
  it('expands keyword x location', () => {
    const combos = buildQueryCombos(
      ['peluquería', 'spa'],
      ['Pocitos', 'Centro'],
      '{keyword} {location}',
    );
    expect(combos.map((c) => c.text)).toEqual([
      'peluquería Pocitos',
      'peluquería Centro',
      'spa Pocitos',
      'spa Centro',
    ]);
  });

  it('handles templates without location and dedupes', () => {
    const combos = buildQueryCombos(['spa', 'SPA'], ['Pocitos'], '{keyword} uruguay');
    expect(combos).toEqual([{ text: 'spa uruguay', keyword: 'spa', location: null }]);
  });
});

describe('selectQueries', () => {
  const combos = buildQueryCombos(['a', 'b', 'c'], ['x', 'y'], '{keyword} {location}');

  it('never repeats a query within the cooldown', () => {
    const rng = createSeededRng(3);
    const history: { text: string; ranAt: number }[] = [];
    let now = NOW;
    for (let day = 0; day < 60; day++) {
      const picked = selectQueries(combos, history, now, 14, rng, 1);
      for (const q of picked) {
        const previous = history.filter((h) => queryKey(h.text) === queryKey(q.text));
        for (const p of previous) expect(now - p.ranAt).toBeGreaterThanOrEqual(14 * DAY_MS);
        history.push({ text: q.text, ranAt: now });
      }
      now += DAY_MS;
    }
    expect(history.length).toBeGreaterThan(0);
  });

  it('prefers never-run, then least recent', () => {
    const rng = createSeededRng(1);
    const history = [
      { text: 'a x', ranAt: NOW - 30 * DAY_MS },
      { text: 'a y', ranAt: NOW - 20 * DAY_MS },
      { text: 'b x', ranAt: NOW - DAY_MS },
    ];
    const picked = selectQueries(combos, history, NOW, 14, rng, 10).map((c) => c.text);
    expect(picked).toHaveLength(5);
    expect(picked.slice(0, 3).sort()).toEqual(['b y', 'c x', 'c y']);
    expect(picked.slice(3)).toEqual(['a x', 'a y']);
    expect(picked).not.toContain('b x');
  });

  it('is case-insensitive about history', () => {
    expect(countAvailableQueries(combos, [{ text: 'A  X', ranAt: NOW }], NOW, 14)).toBe(5);
  });

  it('returns nothing when everything is on cooldown', () => {
    const history = combos.map((c) => ({ text: c.text, ranAt: NOW - DAY_MS }));
    expect(selectQueries(combos, history, NOW, 14, createSeededRng(1), 3)).toEqual([]);
  });
});
