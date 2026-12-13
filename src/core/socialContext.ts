import { normalizeText } from './text';

const COUNT_RE = /([\d][\d.,]*)\s*(k|m|mil|mill(?:on|ones)?)?\.?\s*(followers|seguidores)/u;

/**
 * Parses follower counts out of search social context strings such as "24.5K followers",
 * "1,2 M seguidores", "24,5 mil seguidores" or "1,234 followers". Returns null when the string has
 * no count (e.g. "Followed by x").
 */
export function parseFollowerCount(context: string | null): number | null {
  if (!context) return null;
  const m = COUNT_RE.exec(normalizeText(context));
  if (!m?.[1]) return null;
  const rawNumber = m[1];
  const suffix = m[2] ?? '';
  const multiplier =
    suffix === 'k' || suffix === 'mil' ? 1_000 : suffix.startsWith('m') ? 1_000_000 : 1;
  let value: number;
  if (multiplier === 1) {
    value = Number(rawNumber.replace(/[.,]/g, ''));
  } else {
    // With a suffix the single separator is a decimal mark ("24.5K", "24,5 mil").
    value = Number(rawNumber.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'));
  }
  return Number.isFinite(value) ? Math.round(value * multiplier) : null;
}
