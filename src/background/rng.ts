import { createSeededRng, type Rng } from '@/core/rng';

/** Fresh RNG for real runs. Tests inject seeded RNGs instead. */
export function freshRng(): Rng {
  const seed = new Uint32Array(1);
  crypto.getRandomValues(seed);
  return createSeededRng(seed[0] ?? Date.now());
}
