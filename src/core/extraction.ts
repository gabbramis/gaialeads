import { normalizeText } from './text';
import type { BioLink } from './types';

export interface ExtractedContacts {
  /** E.164 numbers known to be on WhatsApp (from wa.me links or next to a WhatsApp mention). */
  whatsapp: string[];
  /** Other E.164 phone numbers. */
  phones: string[];
  emails: string[];
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

/**
 * Uruguayan numbers:
 *  1. international: +598 / 00598 / 598, then 8 digits starting with 9 (mobile) or 2/4 (landline)
 *  2. local mobile: 09X XXX XXX (or 9X XXX XXX without the leading 0)
 *  3. local landline: 2XXX XXXX (Montevideo) or 4XXX XXXX (interior)
 * Separators between digits: a single space, dot or dash.
 */
const PHONE_RE =
  /(?<![\w+])(?:(?:\+|00)\s?598|598)[\s.-]?(?:\(0\)\s?)?([249](?:[\s.-]?\d){7})(?!\d)|(?<![\w+])(0?9\d(?:[\s.-]?\d){6})(?!\d)|(?<![\w+])([24]\d{3}[\s.-]?\d{4})(?!\d)/g;

const WA_LINK_RE = /(?:wa\.me\/|whatsapp\.com\/send\/?\?(?:[^\s#]*&)?phone=)\+?(\d{8,15})/gi;

const WHATSAPP_WORD_RE = /(?<![\p{L}])(whats\s?app|whatsapp|wsp|wpp|whats|wa)(?![\p{L}])|📲|💬/u;

function unique(xs: string[]): string[] {
  return [...new Set(xs)];
}

function digitsOnly(s: string): string {
  return s.replace(/\D/g, '');
}

/** Normalizes a raw digit string from a WhatsApp link to E.164. */
function waDigitsToE164(digits: string): string | null {
  if (digits.startsWith('598') && digits.length === 11) return `+${digits}`;
  if (digits.startsWith('09') && digits.length === 9) return `+598${digits.slice(1)}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

export interface PhoneMatch {
  e164: string;
  mobile: boolean;
  /** Index in the source text, used to look for a nearby WhatsApp mention. */
  index: number;
  /** True when written with an explicit +598/598 prefix. */
  international: boolean;
}

export function findUruguayanPhones(text: string): PhoneMatch[] {
  const out: PhoneMatch[] = [];
  for (const m of text.matchAll(PHONE_RE)) {
    const index = m.index ?? 0;
    if (m[1]) {
      const d = digitsOnly(m[1]);
      out.push({ e164: `+598${d}`, mobile: d.startsWith('9'), index, international: true });
    } else if (m[2]) {
      const d = digitsOnly(m[2]);
      const local = d.startsWith('0') ? d.slice(1) : d;
      out.push({ e164: `+598${local}`, mobile: true, index, international: false });
    } else if (m[3]) {
      out.push({ e164: `+598${digitsOnly(m[3])}`, mobile: false, index, international: false });
    }
  }
  return out;
}

export function findEmails(text: string): string[] {
  return unique([...text.matchAll(EMAIL_RE)].map((m) => m[0].toLowerCase().replace(/\.+$/, '')));
}

export function findWhatsAppLinks(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(WA_LINK_RE)) {
    const e164 = m[1] ? waDigitsToE164(m[1]) : null;
    if (e164) out.push(e164);
  }
  return unique(out);
}

/** True when a WhatsApp mention appears within `radius` characters before or after `index`. */
function mentionsWhatsAppNear(text: string, index: number, radius = 40): boolean {
  const start = Math.max(0, index - radius);
  return WHATSAPP_WORD_RE.test(normalizeText(text.slice(start, index + radius)));
}

/** Extracts WhatsApp numbers, other phones and emails from a bio and its links. */
export function extractContacts(biography: string, links: readonly BioLink[]): ExtractedContacts {
  const linkText = links.map((l) => `${l.url} ${l.title ?? ''}`).join('\n');
  const whatsapp = new Set<string>([
    ...findWhatsAppLinks(biography),
    ...findWhatsAppLinks(linkText),
  ]);
  const phones = new Set<string>();
  for (const p of findUruguayanPhones(biography)) {
    if (p.mobile && mentionsWhatsAppNear(biography, p.index)) whatsapp.add(p.e164);
    else phones.add(p.e164);
  }
  for (const p of findUruguayanPhones(linkText)) phones.add(p.e164);
  for (const w of whatsapp) phones.delete(w);
  return {
    whatsapp: [...whatsapp],
    phones: [...phones],
    emails: findEmails(`${biography}\n${linkText}`),
  };
}

const SOCIAL_HOSTS = [
  'instagram.com',
  'facebook.com',
  'fb.com',
  'fb.me',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'twitter.com',
  'x.com',
  'threads.net',
  'pinterest.com',
];

export function hostOf(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withScheme).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function hostMatches(host: string, pattern: string): boolean {
  const p = pattern.toLowerCase().replace(/^www\./, '');
  return p.includes('.') ? host === p || host.endsWith(`.${p}`) : host.includes(p);
}

/** Instagram wraps outbound links (l.instagram.com/?u=...). Unwrap when possible. */
export function unwrapRedirect(url: string): string {
  try {
    const u = new URL(url);
    if (/(^|\.)l\.instagram\.com$|(^|\.)l\.facebook\.com$/.test(u.hostname)) {
      return u.searchParams.get('u') ?? url;
    }
  } catch {
    // not a URL: keep as is
  }
  return url;
}

/**
 * A "real website" is any outbound link that is not a link aggregator, booking widget, chat link
 * or another social network.
 */
export function hasRealWebsite(
  externalUrl: string | null,
  links: readonly BioLink[],
  aggregators: readonly string[],
): boolean {
  const urls = [externalUrl ?? '', ...links.map((l) => l.url)].map(unwrapRedirect);
  return urls.some((url) => {
    const host = hostOf(url);
    if (!host) return false;
    if (SOCIAL_HOSTS.some((s) => hostMatches(host, s))) return false;
    return !aggregators.some((a) => hostMatches(host, a));
  });
}
