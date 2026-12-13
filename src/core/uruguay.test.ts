import { describe, expect, it } from 'vitest';
import { detectUruguaySignals, type UruguaySignalInput } from './uruguay';

const base: UruguaySignalInput = {
  fullName: '',
  biography: '',
  city: null,
  address: null,
  zip: null,
};

describe('detectUruguaySignals', () => {
  it.each<[string, Partial<typeof base>, string[]]>([
    ['city', { city: 'Montevideo' }, ['city:montevideo']],
    ['bio barrio', { biography: 'Estamos en Pocitos' }, ['bio:pocitos']],
    ['accents', { biography: 'Malvín y Cordón' }, ['bio:cordon', 'bio:malvin']],
    ['name', { fullName: 'Pelu | Centro de Montevideo' }, ['name:montevideo']],
    ['flag', { biography: 'Hecho en 🇺🇾' }, ['bio:flag']],
    ['uy token', { biography: 'Envíos a todo UY' }, ['bio:uy']],
    ['intl phone', { biography: 'Tel +598 99 123 456' }, ['phone:+598']],
    ['local mobile', { biography: 'Cel 099 123 456' }, ['phone:09x']],
    ['landline alone is not enough', { biography: 'Tel 2901 2345' }, []],
    ['ambiguous place', { biography: 'Palermo, Buenos Aires' }, []],
    ['nothing', { biography: 'Hair studio in Madrid' }, []],
    ['no partial word', { biography: 'Cordonería' }, []],
  ])('%s', (_label, input, expected) => {
    expect(detectUruguaySignals({ ...base, ...input }).sort()).toEqual(expected.sort());
  });
});
