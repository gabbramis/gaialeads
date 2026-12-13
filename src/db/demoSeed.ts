import { chance, createSeededRng, randomId, randomInt, type Rng } from '@/core/rng';
import { planDay, reconcilePlan, type DayPlan } from '@/core/scheduler';
import { scoreProfile } from '@/core/scoring';
import { addDays, dateKeyOf, DAY_MS, HOUR_MS, MINUTE_MS } from '@/core/time';
import { LEAD_STATUSES, type LeadStatus, type ProfileSnapshot } from '@/core/types';
import { defaultSettings, DEFAULT_LOCATIONS } from '@/settings/schema';
import { db } from './index';
import { buildLeadRecord } from './leadRecord';
import { defaultState } from './repos/state';
import type {
  CandidateRecord,
  EventRecord,
  LeadRecord,
  OpStatsRecord,
  QueryRecord,
  QuotaRecord,
  SessionRecord,
} from './schema';

/**
 * Synthetic demo data. Every name is invented, every username starts with "demo_", every email
 * and website uses the reserved ".example" TLD.
 */
const NAMES = [
  'Aurora',
  'Lumen',
  'Nácar',
  'Brisa',
  'Coral',
  'Magnolia',
  'Ámbar',
  'Celeste',
  'Olivo',
  'Jazmín',
  'Índigo',
  'Lavanda',
  'Arce',
  'Cuarzo',
  'Marea',
  'Alba',
  'Musgo',
  'Ceibo',
  'Trébol',
  'Duna',
];
const TYPES = [
  { label: 'Peluquería', slug: 'pelu', category: 'Hair Salon' },
  { label: 'Barbería', slug: 'barber', category: 'Barber Shop' },
  { label: 'Nails Studio · Uñas', slug: 'nails', category: 'Nail Salon' },
  { label: 'Estética Integral', slug: 'estetica', category: 'Beauty Salon' },
  { label: 'Spa Urbano', slug: 'spa', category: 'Day Spa' },
  { label: 'Salón de Belleza', slug: 'salon', category: '' },
];

function pick<T>(rng: Rng, xs: readonly T[]): T {
  return xs[randomInt(rng, 0, xs.length - 1)] as T;
}

function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function makeDemoProfile(rng: Rng, index: number, now: number): ProfileSnapshot {
  const name = pick(rng, NAMES);
  const type = pick(rng, TYPES);
  const area = pick(rng, DEFAULT_LOCATIONS);
  const hasWhatsapp = chance(rng, 0.7);
  const hasWebsite = chance(rng, 0.25);
  const aggregator = !hasWebsite && chance(rng, 0.4);
  const mobile = `09${randomInt(rng, 1, 9)} 000 ${String(100 + index).padStart(3, '0')}`;
  const bioLines = [
    pick(rng, [
      'Turnos online ✂️',
      'Cuidamos tu imagen ✨',
      'Agenda abierta',
      'Atención con reserva',
    ]),
    hasWhatsapp ? `WhatsApp ${mobile}` : '',
    chance(rng, 0.8) ? `📍 ${area}${chance(rng, 0.5) ? ', Montevideo' : ''}` : '',
    chance(rng, 0.3) ? `turnos@${slug(name)}.example` : '',
    chance(rng, 0.06) ? '2 sucursales' : '',
  ].filter(Boolean);
  return {
    pk: `demo${100000 + index}`,
    username: `demo_${slug(name)}_${type.slug}${index}`,
    fullName: `${name} | ${type.label} | ${area}`,
    biography: bioLines.join('\n'),
    externalUrl: hasWebsite
      ? `https://${slug(name)}${index}.example`
      : aggregator
        ? `https://linktr.ee/demo_${slug(name)}${index}`
        : null,
    bioLinks: [],
    followers: Math.round(Math.exp(5 + rng() * 5)),
    following: randomInt(rng, 50, 1500),
    mediaCount: randomInt(rng, 5, 600),
    isBusiness: chance(rng, 0.8),
    category: type.category || null,
    city: chance(rng, 0.4) ? area : null,
    address: null,
    zip: null,
    isPrivate: chance(rng, 0.05),
    isVerified: false,
    latestReelMediaAt: chance(rng, 0.85) ? now - randomInt(rng, 0, 100) * DAY_MS : null,
  };
}

export interface DemoData {
  leads: LeadRecord[];
  candidates: CandidateRecord[];
  queries: QueryRecord[];
  sessions: SessionRecord[];
  events: EventRecord[];
  opStats: OpStatsRecord[];
  plan: DayPlan;
  quota: QuotaRecord;
}

export function generateDemoData(rng: Rng, now: number, timezone: string, count = 80): DemoData {
  const settings = defaultSettings();
  const today = dateKeyOf(now, timezone);
  const queries: QueryRecord[] = [];
  for (let i = 0; i < 24; i++) {
    queries.push({
      id: i + 1,
      text: `${pick(rng, settings.businessKeywords)} ${pick(rng, settings.locations)}`,
      keyword: pick(rng, settings.businessKeywords),
      location: pick(rng, settings.locations),
      ranAt: now - randomInt(rng, 1, 20 * 24) * HOUR_MS,
      usersReturned: randomInt(rng, 0, 5),
      newCandidates: randomInt(rng, 0, 4),
      sessionId: null,
    });
  }
  const leads: LeadRecord[] = [];
  for (let i = 0; i < count; i++) {
    const profile = makeDemoProfile(rng, i, now);
    const fetchedAt = now - randomInt(rng, 0, 20 * 24) * HOUR_MS;
    const score = scoreProfile(profile, null, settings, fetchedAt);
    const query = pick(rng, queries);
    const source = chance(rng, 0.8)
      ? { type: 'search' as const, query: query.text, depth: 0 }
      : {
          type: 'chaining' as const,
          fromPk: `demo${100000 + randomInt(rng, 0, count - 1)}`,
          depth: 1,
        };
    const lead = buildLeadRecord(profile, score, source, undefined, fetchedAt);
    if (lead.qualified) {
      const status: LeadStatus = chance(rng, 0.6) ? 'new' : pick(rng, LEAD_STATUSES);
      lead.status = status;
      lead.statusChangedAt = status === 'new' ? null : fetchedAt + HOUR_MS;
      if (status !== 'new' && chance(rng, 0.5)) lead.notes = 'Nota de ejemplo: consultar precios.';
    }
    leads.push(lead);
  }
  const candidates: CandidateRecord[] = Array.from({ length: 15 }, (_, i) => {
    const profile = makeDemoProfile(rng, 500 + i, now);
    const skipped = chance(rng, 0.5);
    return {
      pk: profile.pk,
      username: profile.username,
      fullName: profile.fullName,
      socialContext: `${randomInt(rng, 1, 30)}K followers`,
      queryId: pick(rng, queries).id ?? null,
      source: { type: 'search', query: pick(rng, queries).text, depth: 0 },
      seenAt: now - randomInt(rng, 0, 48) * HOUR_MS,
      triage: skipped ? 'skipped' : 'pending',
      skipReason: skipped ? 'no_keyword_no_uruguay' : null,
      priority: randomInt(rng, 0, 3),
      attempts: 0,
    };
  });

  const planned = planDay({
    date: today,
    timezone,
    windowStart: settings.schedule.windowStart,
    windowEnd: settings.schedule.windowEnd,
    rampStart: addDays(today, -10),
    overrides: settings.limits,
    rng,
    now,
  });
  const plan = reconcilePlan({ ...planned, dayOff: false }, now, null).plan;
  plan.sessions = plan.sessions.map((s) =>
    s.status === 'skipped' && chance(rng, 0.7) ? { ...s, status: 'done' } : s,
  );
  const done = plan.sessions.filter((s) => s.status === 'done').length;
  const quota: QuotaRecord = {
    date: today,
    searches: Math.min(plan.quota.searches, done * 5),
    profiles: Math.min(plan.quota.profiles, done * 8),
    plannedSearches: plan.quota.searches,
    plannedProfiles: plan.quota.profiles,
  };

  const sessions: SessionRecord[] = [];
  for (let d = 1; d <= 6; d++) {
    for (let k = 0; k < randomInt(rng, 2, 4); k++) {
      const start = now - d * DAY_MS + randomInt(rng, 0, 10) * HOUR_MS;
      const doneActions = randomInt(rng, 6, 18);
      sessions.push({
        id: randomId(rng, 's_demo_'),
        kind: 'scheduled',
        date: dateKeyOf(start, timezone),
        plannedStart: start,
        plannedDurationMs: 20 * MINUTE_MS,
        plannedActions: doneActions + 2,
        startedAt: start,
        endedAt: start + randomInt(rng, 10, 24) * MINUTE_MS,
        doneActions,
        searches: Math.floor(doneActions / 3),
        profiles: doneActions - Math.floor(doneActions / 3),
        outcome: 'completed',
        stopReason: chance(rng, 0.7) ? 'actions_done' : 'session_time_up',
      });
    }
  }

  const events: EventRecord[] = [
    {
      ts: now - 3 * DAY_MS,
      level: 'info',
      code: 'installed',
      message: 'Extensión instalada (demo).',
    },
    {
      ts: now - 2 * DAY_MS,
      level: 'warn',
      code: 'driver_failure',
      message: 'No se encontró el resultado en la búsqueda (demo).',
    },
    {
      ts: now - DAY_MS,
      level: 'info',
      code: 'session_end',
      message: 'Sesión terminada: actions_done (demo).',
    },
    {
      ts: now - 2 * HOUR_MS,
      level: 'info',
      code: 'plan_created',
      message: 'Plan del día creado (demo).',
    },
  ];

  const opStats: OpStatsRecord[] = [
    {
      operation: 'search',
      lastCapturedAt: now - HOUR_MS,
      lastSuccessAt: now - HOUR_MS,
      successes: 112,
      parseFailures: 1,
      httpErrors: 0,
      lastMissingPaths: ['users[2].user.pk'],
      lastFailureAt: now - 3 * DAY_MS,
    },
    {
      operation: 'profile',
      lastCapturedAt: now - HOUR_MS,
      lastSuccessAt: now - HOUR_MS,
      successes: 240,
      parseFailures: 0,
      httpErrors: 0,
      lastMissingPaths: [],
      lastFailureAt: null,
    },
    {
      operation: 'chaining',
      lastCapturedAt: now - DAY_MS,
      lastSuccessAt: now - DAY_MS,
      successes: 14,
      parseFailures: 0,
      httpErrors: 0,
      lastMissingPaths: [],
      lastFailureAt: null,
    },
    {
      operation: 'timeline',
      lastCapturedAt: now - HOUR_MS,
      lastSuccessAt: null,
      successes: 0,
      parseFailures: 9,
      httpErrors: 0,
      lastMissingPaths: ['data.xdt_api__v1__feed__user_timeline_graphql_connection.edges'],
      lastFailureAt: now - HOUR_MS,
    },
  ];

  return { leads, candidates, queries, sessions, events, opStats, plan, quota };
}

/** Seeds the DB with demo data if it has no leads yet. */
export async function seedDemoData(
  timezone: string,
  now = Date.now(),
  seed = 20261213,
): Promise<boolean> {
  if ((await db.leads.count()) > 0) return false;
  const data = generateDemoData(createSeededRng(seed), now, timezone);
  await db.transaction(
    'rw',
    [db.leads, db.candidates, db.queries, db.sessions, db.events, db.opStats, db.plan, db.quota],
    async () => {
      await db.leads.bulkPut(data.leads);
      await db.candidates.bulkPut(data.candidates);
      await db.queries.bulkPut(data.queries);
      await db.sessions.bulkPut(data.sessions);
      await db.events.bulkAdd(data.events);
      await db.opStats.bulkPut(data.opStats);
      await db.plan.put(data.plan);
      await db.quota.put(data.quota);
    },
  );
  await db.state.put({
    ...((await db.state.get('current')) ?? defaultState(now, timezone)),
    rampStart: addDays(dateKeyOf(now, timezone), -10),
    demoSeeded: true,
  });
  return true;
}
