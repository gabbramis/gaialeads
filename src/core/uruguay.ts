import { findUruguayanPhones } from './extraction';
import { findExactTerms, normalizeText } from './text';

/**
 * Place names that are distinctive enough to signal Uruguay on their own. Ambiguous names that
 * also exist elsewhere (Centro, Colonia, Florida, Palermo, Flores, Salto, Rivera, Unión, ...) are
 * deliberately left out: they only help when written next to one of these.
 */
export const URUGUAY_STRONG_PLACES = [
  'uruguay',
  'uruguaya',
  'uruguayo',
  'montevideo',
  'mvd',
  'pocitos',
  'cordon',
  'ciudad vieja',
  'punta carretas',
  'carrasco',
  'malvin',
  'tres cruces',
  'parque rodo',
  'buceo',
  'punta gorda',
  'la blanqueada',
  'jacinto vera',
  'brazo oriental',
  'paso molino',
  'sayago',
  'maronas',
  'piedras blancas',
  'punta del este',
  'maldonado',
  'piriapolis',
  'la paloma',
  'atlantida',
  'ciudad de la costa',
  'solymar',
  'shangrila',
  'lagomar',
  'el pinar',
  'las piedras',
  'canelones',
  'paysandu',
  'tacuarembo',
  'treinta y tres',
  'cerro largo',
  'lavalleja',
  'soriano',
  'fray bentos',
  'colonia del sacramento',
  'nueva helvecia',
  'carmelo',
  'san jose de mayo',
];

const FLAG = '🇺🇾';
const UY_TOKEN_RE = /(?<![\p{L}\p{N}])uy(?![\p{L}\p{N}])/u;

export interface UruguaySignalInput {
  fullName: string;
  biography: string;
  city: string | null;
  address: string | null;
  zip: string | null;
  linkText?: string;
}

/**
 * Returns human-readable signal ids such as "city:pocitos", "bio:montevideo", "phone:+598" or
 * "phone:09x". Empty array = no Uruguay signal.
 */
export function detectUruguaySignals(input: UruguaySignalInput): string[] {
  const signals = new Set<string>();
  const sources: [string, string][] = [
    ['city', input.city ?? ''],
    ['address', `${input.address ?? ''} ${input.zip ?? ''}`],
    ['bio', input.biography],
    ['name', input.fullName],
  ];
  for (const [source, text] of sources) {
    if (!text.trim()) continue;
    for (const place of findExactTerms(text, URUGUAY_STRONG_PLACES)) {
      signals.add(`${source}:${normalizeText(place)}`);
    }
    if (text.includes(FLAG)) signals.add(`${source}:flag`);
    if (UY_TOKEN_RE.test(normalizeText(text))) signals.add(`${source}:uy`);
  }
  const phoneText = `${input.biography}\n${input.linkText ?? ''}`;
  for (const phone of findUruguayanPhones(phoneText)) {
    if (phone.international) signals.add('phone:+598');
    else if (phone.mobile) signals.add('phone:09x');
  }
  return [...signals];
}
