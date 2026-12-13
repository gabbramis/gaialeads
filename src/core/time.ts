/** Timezone-aware date helpers built on Intl only. Timestamps are epoch milliseconds. */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** Calendar date in a timezone, "YYYY-MM-DD". */
export type DateKey = string;

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

export function localParts(ts: number, timeZone: string): LocalParts {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(new Date(ts))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return {
    year: parts.year ?? 1970,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: (parts.hour ?? 0) % 24,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function dateKeyOf(ts: number, timeZone: string): DateKey {
  const p = localParts(ts, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

function parseDateKey(key: DateKey): [number, number, number] {
  const [y, m, d] = key.split('-').map(Number);
  return [y ?? 1970, m ?? 1, d ?? 1];
}

/** Offset of the timezone from UTC at a given instant (local - UTC), in ms. */
export function timezoneOffsetMs(ts: number, timeZone: string): number {
  const p = localParts(ts, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/** Minutes since midnight for "HH:MM". */
export function parseHhmm(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Epoch ms of a local wall-clock time ("HH:MM") on a local date in a timezone. */
export function zonedTimeToUtc(key: DateKey, hhmm: string, timeZone: string): number {
  const [y, mo, d] = parseDateKey(key);
  const minutes = parseHhmm(hhmm);
  const guess = Date.UTC(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60);
  const first = guess - timezoneOffsetMs(guess, timeZone);
  const second = guess - timezoneOffsetMs(first, timeZone);
  return second;
}

export function addDays(key: DateKey, days: number): DateKey {
  const [y, m, d] = parseDateKey(key);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: DateKey, b: DateKey): number {
  const [ay, am, ad] = parseDateKey(a);
  const [by, bm, bd] = parseDateKey(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / DAY_MS);
}

export function startOfNextDay(ts: number, timeZone: string): number {
  return zonedTimeToUtc(addDays(dateKeyOf(ts, timeZone), 1), '00:00', timeZone);
}

/** True when the local time of ts is inside [start, end) given as "HH:MM". */
export function isWithinWindow(ts: number, timeZone: string, start: string, end: string): boolean {
  const p = localParts(ts, timeZone);
  const minutes = p.hour * 60 + p.minute;
  return minutes >= parseHhmm(start) && minutes < parseHhmm(end);
}

export function daysSince(ts: number, now: number): number {
  return (now - ts) / DAY_MS;
}
