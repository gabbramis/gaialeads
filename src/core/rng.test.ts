import { describe, expect, it } from 'vitest';
import { createSeededRng, randomInt, shuffle, uniform } from './rng';

describe('rng', () => {
  it('is deterministic for a seed', () => {
    const a = createSeededRng(42);
    const b = createSeededRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('stays within bounds', () => {
    const rng = createSeededRng(1);
    for (let i = 0; i < 2000; i++) {
      const f = uniform(rng, 5, 10);
      expect(f).toBeGreaterThanOrEqual(5);
      expect(f).toBeLessThan(10);
      const n = randomInt(rng, 3, 5);
      expect([3, 4, 5]).toContain(n);
    }
  });

  it('shuffles without losing items', () => {
    const rng = createSeededRng(7);
    const input = [1, 2, 3, 4, 5, 6];
    expect(shuffle(rng, input).sort()).toEqual(input);
  });
});
