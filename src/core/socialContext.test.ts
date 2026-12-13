import { describe, expect, it } from 'vitest';
import { parseFollowerCount } from './socialContext';

describe('parseFollowerCount', () => {
  it.each<[string | null, number | null]>([
    ['24.5K followers', 24500],
    ['1.2M followers', 1200000],
    ['24,5 mil seguidores', 24500],
    ['1,2 M seguidores', 1200000],
    ['1,234 followers', 1234],
    ['850 seguidores', 850],
    ['Followed by alguien + 3 more', null],
    ['', null],
    [null, null],
  ])('%s -> %s', (input, expected) => {
    expect(parseFollowerCount(input)).toBe(expected);
  });
});
