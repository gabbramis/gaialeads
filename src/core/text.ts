const ENYE = '\u0000';

/**
 * Lowercases, strips accents and collapses whitespace. Keeps "ñ" distinct from "n" so that
 * "uñas" (nails) never matches "unas" (some).
 */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ñ/g, ENYE)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(new RegExp(ENYE, 'g'), 'ñ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Turns "peluqueria_pocitos.uy" into "peluqueria pocitos uy" for matching. */
export function usernameToWords(username: string): string {
  return username.replace(/[._]+/g, ' ');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const termCache = new Map<string, RegExp>();

/**
 * Regex for a term on normalized text. The term must start at a word boundary. Terms of 5+
 * characters may be followed by more letters (stem match); shorter ones must be whole words.
 */
function termRegExp(term: string): RegExp {
  const cached = termCache.get(term);
  if (cached) return cached;
  const norm = normalizeText(term);
  const tail = norm.length >= 5 ? '' : '(?![\\p{L}\\p{N}])';
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(norm)}${tail}`, 'u');
  termCache.set(term, re);
  return re;
}

/** Returns the terms (as given) that appear in the text. */
export function findTerms(text: string, terms: readonly string[]): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  return terms.filter((t) => t.trim() && termRegExp(t.trim()).test(norm));
}

/** Whole-word / whole-phrase match (no stem matching), used for exclusions. */
export function findExactTerms(text: string, terms: readonly string[]): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  return terms.filter((t) => {
    const n = normalizeText(t);
    if (!n) return false;
    return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(n)}(?![\\p{L}\\p{N}])`, 'u').test(norm);
  });
}
