import { describe, expect, it } from 'vitest';
import { findExactTerms, findTerms, normalizeText, usernameToWords } from './text';

describe('normalizeText', () => {
  it.each([
    ['Peluquería  CORDÓN', 'peluqueria cordon'],
    ['Uñas', 'uñas'],
    ['  Salón\n de   Belleza ', 'salon de belleza'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeText(input)).toBe(expected);
  });
});

describe('findTerms', () => {
  it.each([
    ['Peluquero unisex', ['peluquer'], ['peluquer']],
    ['Nail bar | uñas esculpidas', ['uñas'], ['uñas']],
    ['Tengo unas ganas', ['uñas'], []],
    ['Spa urbano', ['spa'], ['spa']],
    ['Spain trip', ['spa'], []],
    ['ESTÉTICA integral', ['estética'], ['estética']],
    ['', ['spa'], []],
  ])('%s with %j', (text, terms, expected) => {
    expect(findTerms(text, terms)).toEqual(expected);
  });
});

describe('findExactTerms', () => {
  it('does not stem-match', () => {
    expect(findExactTerms('Sucursales en todo el país', ['sucursal'])).toEqual([]);
    expect(findExactTerms('Cuenta OFICIAL', ['oficial'])).toEqual(['oficial']);
  });
});

it('usernameToWords splits separators', () => {
  expect(usernameToWords('pelu_ficticia.pocitos')).toBe('pelu ficticia pocitos');
});
