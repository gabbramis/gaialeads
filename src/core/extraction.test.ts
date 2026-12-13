import { describe, expect, it } from 'vitest';
import {
  extractContacts,
  findEmails,
  findUruguayanPhones,
  findWhatsAppLinks,
  hasRealWebsite,
} from './extraction';
import { DEFAULT_LINK_AGGREGATORS } from '@/settings/schema';

describe('findUruguayanPhones', () => {
  it.each([
    ['Llamanos 099 123 456', ['+59899123456']],
    ['Cel: 098-765-432', ['+59898765432']],
    ['091.234.567 turnos', ['+59891234567']],
    ['+598 99 123 456', ['+59899123456']],
    ['+59899123456', ['+59899123456']],
    ['00598 94 555 666', ['+59894555666']],
    ['Tel 2901 2345', ['+59829012345']],
    ['Fijo: 4222 1234', ['+59842221234']],
    ['+598 2901 2345', ['+59829012345']],
    ['Desde 2015, más de 1200 clientas', []],
    ['Precio $1.500 - promo 30%', []],
    ['Horario 9 a 18 h', []],
    ['ID 0991234567 (10 digits)', []],
    ['099 123 456 / 098 765 432', ['+59899123456', '+59898765432']],
  ])('%s', (text, expected) => {
    expect(findUruguayanPhones(text).map((p) => p.e164)).toEqual(expected);
  });

  it('flags mobiles and international prefixes', () => {
    const [mobile, landline] = findUruguayanPhones('+598 99 123 456 y 2901 2345');
    expect(mobile).toMatchObject({ mobile: true, international: true });
    expect(landline).toMatchObject({ mobile: false, international: false });
  });
});

describe('findEmails', () => {
  it.each([
    ['Escribinos a Turnos@Ficticio-Salon.com.uy.', ['turnos@ficticio-salon.com.uy']],
    ['mail: a.b+c@example.com o x@y', ['a.b+c@example.com']],
    ['sin mails acá @usuario', []],
  ])('%s', (text, expected) => {
    expect(findEmails(text)).toEqual(expected);
  });
});

describe('findWhatsAppLinks', () => {
  it.each([
    ['https://wa.me/59899123456', ['+59899123456']],
    ['wa.me/099123456', ['+59899123456']],
    ['https://api.whatsapp.com/send?phone=59891234567&text=hola', ['+59891234567']],
    ['https://api.whatsapp.com/send/?text=hola&phone=59891234567', ['+59891234567']],
    ['https://wa.link/abc123', []],
  ])('%s', (text, expected) => {
    expect(findWhatsAppLinks(text)).toEqual(expected);
  });
});

describe('extractContacts', () => {
  it('classifies WhatsApp mentions, other phones, link numbers and emails', () => {
    const contacts = extractContacts(
      'Turnos por WhatsApp 📲 099 111 222\nFijo 2901 2345\nturnos@ficticio.uy',
      [{ url: 'https://wa.me/59898333444', title: 'Agenda' }],
    );
    expect(contacts.whatsapp.sort()).toEqual(['+59898333444', '+59899111222']);
    expect(contacts.phones).toEqual(['+59829012345']);
    expect(contacts.emails).toEqual(['turnos@ficticio.uy']);
  });

  it('keeps a mobile without a WhatsApp mention as a phone', () => {
    expect(extractContacts('Consultas 099 111 222', [])).toEqual({
      whatsapp: [],
      phones: ['+59899111222'],
      emails: [],
    });
  });
});

describe('hasRealWebsite', () => {
  it.each<[string | null, string[], boolean]>([
    [null, [], false],
    ['', [], false],
    ['https://linktr.ee/ficticio', [], false],
    ['https://www.fresha.com/a/ficticio', [], false],
    ['https://booksy.com/es-uy/123', [], false],
    ['wa.me/59899123456', [], false],
    ['https://www.instagram.com/otra', [], false],
    ['https://l.instagram.com/?u=https%3A%2F%2Flinktr.ee%2Fx&e=1', [], false],
    ['https://ficticio-salon.com.uy', [], true],
    [null, ['https://ficticio-salon.com'], true],
    ['https://l.instagram.com/?u=https%3A%2F%2Fficticio.uy&e=1', [], true],
  ])('%s %j -> %s', (externalUrl, links, expected) => {
    expect(
      hasRealWebsite(
        externalUrl,
        links.map((url) => ({ url, title: null })),
        DEFAULT_LINK_AGGREGATORS,
      ),
    ).toBe(expected);
  });
});
