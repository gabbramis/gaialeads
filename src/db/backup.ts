import { z } from 'zod';
import { CAPTURE_OPERATIONS, LEAD_STATUSES } from '@/core/types';
import { db } from './index';
import type { TableName } from './schema';

export const BACKUP_FORMAT = 'gaia-lead-finder-backup';
export const BACKUP_VERSION = 1;

/** Tables included in backups. `state` is excluded on purpose: the kill switch, ramp and tab ids
 * of this browser must never be overwritten by an old file. */
export const BACKUP_TABLES = [
  'leads',
  'candidates',
  'queries',
  'sessions',
  'quota',
  'plan',
  'events',
  'parseErrors',
  'opStats',
  'settings',
] as const satisfies readonly TableName[];

const nullableString = z.string().nullable().catch(null);
const nullableNumber = z.number().nullable().catch(null);
const nullableBool = z.boolean().nullable().catch(null);
const stringList = z.array(z.string()).catch([]);

const sourceSchema = z.object({
  type: z.enum(['search', 'chaining']),
  query: z.string().optional(),
  fromPk: z.string().optional(),
  depth: z.number().int().min(0).catch(0),
});

export const leadBackupSchema = z.object({
  pk: z.string().min(1),
  username: z.string().min(1),
  fullName: z.string().catch(''),
  biography: z.string().catch(''),
  externalUrl: nullableString,
  bioLinks: z.array(z.object({ url: z.string(), title: z.string().nullable() })).catch([]),
  followers: nullableNumber,
  following: nullableNumber,
  mediaCount: nullableNumber,
  isBusiness: nullableBool,
  category: nullableString,
  city: nullableString,
  address: nullableString,
  isPrivate: nullableBool,
  isVerified: nullableBool,
  whatsapp: stringList,
  phones: stringList,
  emails: stringList,
  uruguaySignals: stringList,
  keywordMatches: stringList,
  hasRealWebsite: z.boolean().catch(false),
  score: z.number().min(0).max(100),
  scoreBreakdown: z
    .array(
      z.object({
        rule: z.enum([
          'uruguaySignal',
          'keywordMatch',
          'followersInRange',
          'followersSweetSpot',
          'businessOrCategory',
          'activeWithin30Days',
          'activeWithin60Days',
          'contactFound',
          'noRealWebsite',
          'weakSocialPresence',
          'chainPenalty',
        ]),
        points: z.number(),
        detail: z.string().optional(),
      }),
    )
    .catch([]),
  tags: z.array(z.enum(['web', 'redes'])).catch([]),
  qualified: z.boolean(),
  exclusionReason: z
    .enum([
      'private',
      'verified',
      'followers_below_min',
      'followers_above_max',
      'exclude_keyword',
      'no_uruguay_signal',
      'inactive',
      'not_business',
      'below_min_score',
    ])
    .nullable()
    .catch(null),
  exclusionDetail: nullableString,
  status: z.enum(LEAD_STATUSES as [string, ...string[]]).catch('new'),
  statusChangedAt: nullableNumber,
  notes: z.string().catch(''),
  source: sourceSchema,
  firstSeenAt: z.number(),
  lastFetchedAt: z.number(),
  lastPostAt: nullableNumber,
  lastActivityAt: nullableNumber,
});

export const candidateBackupSchema = z.object({
  pk: z.string().min(1),
  username: z.string().min(1),
  fullName: z.string().catch(''),
  socialContext: nullableString,
  queryId: nullableNumber,
  source: sourceSchema,
  seenAt: z.number(),
  triage: z.enum(['pending', 'opened', 'skipped', 'failed']),
  skipReason: z
    .enum([
      'already_known',
      'verified',
      'private',
      'exclude_keyword',
      'followers_out_of_range',
      'no_keyword_no_uruguay',
    ])
    .nullable()
    .catch(null),
  priority: z.number().catch(0),
  attempts: z.number().int().min(0).catch(0),
});

const looseWith = <K extends string>(key: K, keySchema: z.ZodType) =>
  z.looseObject({ [key]: keySchema } as Record<K, z.ZodType>);

export const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.number(),
  tables: z.object({
    leads: z.array(leadBackupSchema).default([]),
    candidates: z.array(candidateBackupSchema).default([]),
    queries: z
      .array(
        z.object({
          id: z.number().optional(),
          text: z.string(),
          keyword: z.string(),
          location: z.string().nullable(),
          ranAt: z.number(),
          usersReturned: z.number(),
          newCandidates: z.number(),
          sessionId: z.string().nullable(),
        }),
      )
      .default([]),
    sessions: z.array(looseWith('id', z.string())).default([]),
    quota: z.array(looseWith('date', z.string())).default([]),
    plan: z.array(looseWith('date', z.string())).default([]),
    events: z
      .array(
        z.object({
          id: z.number().optional(),
          ts: z.number(),
          level: z.enum(['info', 'warn', 'error']),
          code: z.string(),
          message: z.string(),
          data: z
            .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
            .optional(),
        }),
      )
      .default([]),
    parseErrors: z
      .array(
        z.object({
          id: z.number().optional(),
          ts: z.number(),
          operation: z.enum(CAPTURE_OPERATIONS as [string, ...string[]]),
          missingPaths: z.array(z.string()),
        }),
      )
      .default([]),
    opStats: z
      .array(looseWith('operation', z.enum(CAPTURE_OPERATIONS as [string, ...string[]])))
      .default([]),
    settings: z
      .array(z.object({ id: z.literal('current'), value: z.unknown(), updatedAt: z.number() }))
      .default([]),
  }),
});

export type Backup = z.output<typeof backupSchema>;

export type ParseBackupResult = { ok: true; backup: Backup } | { ok: false; error: string };

export function parseBackup(json: string): ParseBackupResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: 'El archivo no es JSON válido.' };
  }
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: `Formato de respaldo inválido${first ? ` (${first.path.join('.')}: ${first.message})` : ''}.`,
    };
  }
  return { ok: true, backup: parsed.data };
}

export async function exportBackup(now = Date.now()): Promise<string> {
  const tables: Record<string, unknown[]> = {};
  for (const name of BACKUP_TABLES) tables[name] = await db.table(name).toArray();
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    tables,
  });
}

/** Replaces backed-up tables with the backup content (state is kept). */
export async function importBackup(backup: Backup): Promise<{ leads: number }> {
  await db.transaction(
    'rw',
    BACKUP_TABLES.map((t) => db.table(t)),
    async () => {
      for (const name of BACKUP_TABLES) {
        const table = db.table(name);
        await table.clear();
        const rows = backup.tables[name] as unknown[];
        if (rows.length) await table.bulkPut(rows);
      }
    },
  );
  return { leads: backup.tables.leads.length };
}

/** "Clear all data": removes leads and history. Keeps settings, state (kill switch, ramp), today's
 * quota and plan, so clearing data can never be used to exceed daily limits. */
export async function clearCollectedData(): Promise<void> {
  const tables = [
    'leads',
    'candidates',
    'queries',
    'sessions',
    'events',
    'parseErrors',
    'opStats',
  ] as const;
  await db.transaction(
    'rw',
    tables.map((t) => db.table(t)),
    async () => {
      for (const t of tables) await db.table(t).clear();
    },
  );
}
