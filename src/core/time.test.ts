import { describe, expect, it } from 'vitest';
import {
  addDays,
  dateKeyOf,
  daysBetween,
  isWithinWindow,
  startOfNextDay,
  zonedTimeToUtc,
} from './time';

const TZ = 'America/Montevideo'; // UTC-3, no DST

describe('time helpers', () => {
  it('converts local wall time to UTC', () => {
    expect(zonedTimeToUtc('2026-12-13', '09:00', TZ)).toBe(Date.UTC(2026, 11, 13, 12, 0));
    expect(zonedTimeToUtc('2026-07-01', '00:00', 'Europe/Madrid')).toBe(
      Date.UTC(2026, 5, 30, 22, 0),
    );
  });

  it('computes local date keys', () => {
    expect(dateKeyOf(Date.UTC(2026, 11, 14, 2, 0), TZ)).toBe('2026-12-13');
    expect(dateKeyOf(Date.UTC(2026, 11, 14, 3, 0), TZ)).toBe('2026-12-14');
  });

  it('adds and diffs days across months', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
  });

  it('finds the next local midnight', () => {
    expect(startOfNextDay(Date.UTC(2026, 11, 13, 15), TZ)).toBe(Date.UTC(2026, 11, 14, 3));
  });

  it('checks the window', () => {
    expect(isWithinWindow(Date.UTC(2026, 11, 13, 12, 0), TZ, '09:00', '22:00')).toBe(true);
    expect(isWithinWindow(Date.UTC(2026, 11, 14, 1, 0), TZ, '09:00', '22:00')).toBe(false);
  });
});
