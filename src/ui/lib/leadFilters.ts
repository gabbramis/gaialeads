import { toCsv } from '@/core/csv';
import { normalizeText } from '@/core/text';
import type { LeadStatus, LeadTag } from '@/core/types';
import { leadArea } from '@/db/leadRecord';
import type { LeadRecord } from '@/db/schema';
import { formatPhone, instagramUrl } from './format';

export interface LeadFilters {
  text: string;
  status: LeadStatus | 'all';
  tag: LeadTag | 'all';
  scoreMin: number | null;
  scoreMax: number | null;
  followersMin: number | null;
  followersMax: number | null;
  area: string | 'all';
  includeUnqualified: boolean;
}

export const EMPTY_FILTERS: LeadFilters = {
  text: '',
  status: 'all',
  tag: 'all',
  scoreMin: null,
  scoreMax: null,
  followersMin: null,
  followersMax: null,
  area: 'all',
  includeUnqualified: false,
};

export function filterLeads(leads: readonly LeadRecord[], f: LeadFilters): LeadRecord[] {
  const text = normalizeText(f.text);
  return leads.filter((l) => {
    if (!f.includeUnqualified && !l.qualified) return false;
    if (f.status !== 'all' && l.status !== f.status) return false;
    if (f.tag !== 'all' && !l.tags.includes(f.tag)) return false;
    if (f.scoreMin !== null && l.score < f.scoreMin) return false;
    if (f.scoreMax !== null && l.score > f.scoreMax) return false;
    if (f.followersMin !== null && (l.followers ?? -1) < f.followersMin) return false;
    if (f.followersMax !== null && (l.followers ?? Infinity) > f.followersMax) return false;
    if (f.area !== 'all' && normalizeText(leadArea(l)) !== normalizeText(f.area)) return false;
    if (text) {
      const haystack = normalizeText(
        `${l.username} ${l.fullName} ${l.biography} ${l.notes} ${l.category ?? ''}`,
      );
      if (!haystack.includes(text)) return false;
    }
    return true;
  });
}

export function distinctAreas(leads: readonly LeadRecord[]): string[] {
  const areas = new Map<string, string>();
  for (const l of leads) {
    const a = leadArea(l);
    if (a) areas.set(normalizeText(a), a);
  }
  return [...areas.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

export function leadsToCsv(leads: readonly LeadRecord[]): string {
  return toCsv(leads, [
    { header: 'usuario', value: (l) => l.username },
    { header: 'nombre', value: (l) => l.fullName },
    { header: 'puntaje', value: (l) => l.score },
    { header: 'calificado', value: (l) => (l.qualified ? 'sí' : 'no') },
    { header: 'estado', value: (l) => l.status },
    { header: 'etiquetas', value: (l) => l.tags.join(' ') },
    { header: 'seguidores', value: (l) => l.followers },
    { header: 'zona', value: (l) => leadArea(l) },
    { header: 'whatsapp', value: (l) => l.whatsapp.map(formatPhone).join(' ') },
    { header: 'telefonos', value: (l) => l.phones.map(formatPhone).join(' ') },
    { header: 'emails', value: (l) => l.emails.join(' ') },
    { header: 'web', value: (l) => l.externalUrl },
    { header: 'categoria', value: (l) => l.category },
    { header: 'notas', value: (l) => l.notes },
    {
      header: 'origen',
      value: (l) =>
        l.source.type === 'search' ? l.source.query : `similar a ${l.source.fromPk ?? ''}`,
    },
    { header: 'motivo_exclusion', value: (l) => l.exclusionReason },
    { header: 'primera_vez', value: (l) => new Date(l.firstSeenAt).toISOString() },
    { header: 'instagram', value: (l) => instagramUrl(l.username) },
  ]);
}
