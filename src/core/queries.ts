import { shuffle, type Rng } from './rng';
import { DAY_MS } from './time';

export interface QueryCombo {
  text: string;
  keyword: string;
  location: string | null;
}

export interface QueryHistoryEntry {
  text: string;
  ranAt: number;
}

/** Comparison key for a query: case-insensitive, whitespace-collapsed. Accents are kept. */
export function queryKey(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Expands the template with every keyword × location. Duplicates (by key) are dropped. */
export function buildQueryCombos(
  keywords: readonly string[],
  locations: readonly string[],
  template: string,
): QueryCombo[] {
  const usesLocation = template.includes('{location}');
  const locs: (string | null)[] = usesLocation ? [...locations] : [null];
  const seen = new Set<string>();
  const out: QueryCombo[] = [];
  for (const keyword of keywords) {
    for (const location of locs) {
      const text = template
        .replaceAll('{keyword}', keyword)
        .replaceAll('{location}', location ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      const key = queryKey(text);
      if (!text || seen.has(key)) continue;
      seen.add(key);
      out.push({ text, keyword, location });
    }
  }
  return out;
}

/**
 * Picks up to `count` combos that were not run within the cooldown. Never-run combos come first
 * (shuffled), then the least recently run ones.
 */
export function selectQueries(
  combos: readonly QueryCombo[],
  history: readonly QueryHistoryEntry[],
  now: number,
  cooldownDays: number,
  rng: Rng,
  count: number,
): QueryCombo[] {
  const lastRun = new Map<string, number>();
  for (const h of history) {
    const key = queryKey(h.text);
    lastRun.set(key, Math.max(lastRun.get(key) ?? 0, h.ranAt));
  }
  const cutoff = now - cooldownDays * DAY_MS;
  const eligible = combos.filter((c) => (lastRun.get(queryKey(c.text)) ?? -Infinity) <= cutoff);
  const fresh = shuffle(
    rng,
    eligible.filter((c) => !lastRun.has(queryKey(c.text))),
  );
  const stale = eligible
    .filter((c) => lastRun.has(queryKey(c.text)))
    .sort((a, b) => (lastRun.get(queryKey(a.text)) ?? 0) - (lastRun.get(queryKey(b.text)) ?? 0));
  return [...fresh, ...stale].slice(0, Math.max(0, count));
}

/** Number of combos currently available (not on cooldown). */
export function countAvailableQueries(
  combos: readonly QueryCombo[],
  history: readonly QueryHistoryEntry[],
  now: number,
  cooldownDays: number,
): number {
  const cutoff = now - cooldownDays * DAY_MS;
  const lastRun = new Map<string, number>();
  for (const h of history) {
    const key = queryKey(h.text);
    lastRun.set(key, Math.max(lastRun.get(key) ?? 0, h.ranAt));
  }
  return combos.filter((c) => (lastRun.get(queryKey(c.text)) ?? -Infinity) <= cutoff).length;
}
