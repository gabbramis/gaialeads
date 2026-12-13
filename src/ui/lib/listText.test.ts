import { describe, expect, it } from 'vitest';
import { formatListText, parseListText } from './listText';

describe('parseListText', () => {
  it.each([
    ['', []],
    ['peluqueria', ['peluqueria']],
    ['peluqueria\n', ['peluqueria']],
    ['peluqueria\n\nbarberia', ['peluqueria', 'barberia']],
    ['  uñas esculpidas  \nspa ', ['uñas esculpidas', 'spa']],
    ['\n \n', []],
  ])('parses %j', (text, expected) => {
    expect(parseListText(text)).toEqual(expected);
  });
});

describe('formatListText', () => {
  it('joins one entry per line and round-trips', () => {
    const list = ['peluqueria', 'uñas esculpidas'];
    expect(formatListText(list)).toBe('peluqueria\nuñas esculpidas');
    expect(parseListText(formatListText(list))).toEqual(list);
  });
});
