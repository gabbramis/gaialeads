import { z } from 'zod';

/** Absolute daily limits. Never exceeded, not configurable above. */
export const HARD_CAPS = { searches: 50, profiles: 120 } as const;

export const DEFAULT_BUSINESS_KEYWORDS = [
  'peluquería',
  'barbería',
  'salón de belleza',
  'uñas',
  'estética',
  'spa',
];

export const DEFAULT_LOCATIONS = [
  'Montevideo',
  'Pocitos',
  'Cordón',
  'Centro',
  'Ciudad Vieja',
  'Punta Carretas',
  'Carrasco',
  'Malvín',
  'Tres Cruces',
  'Punta del Este',
  'Maldonado',
  'Colonia',
];

export const DEFAULT_EXCLUDE_KEYWORDS = ['oficial', 'franquicia', 'sucursales', 'mayorista'];

/**
 * Extra ICP vocabulary used for matching (not for queries). Terms of 5+ characters match as a
 * word prefix ("peluquer" matches "peluquero", "peluquería").
 */
export const DEFAULT_MATCH_TERMS = [
  'peluquer',
  'barber',
  'hair',
  'nails',
  'manicur',
  'pedicur',
  'esteticista',
  'estetic',
  'beauty',
  'belleza',
  'cosmetolog',
  'lashes',
  'pestañas',
  'cejas',
  'brows',
  'makeup',
  'maquillaj',
  'depilaci',
  'masaje',
  'masajes',
];

/** Hosts that do not count as a "real website" (link aggregators, booking widgets, chat links). */
export const DEFAULT_LINK_AGGREGATORS = [
  'linktr.ee',
  'linktree',
  'beacons.ai',
  'bio.link',
  'lnk.bio',
  'taplink',
  'linkin.bio',
  'wa.me',
  'api.whatsapp.com',
  'wa.link',
  'fresha.com',
  'booksy',
  'agendapro',
  'calendly',
];

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:MM');
const terms = (defaults: string[]) =>
  z
    .array(z.string().trim().min(1))
    .transform((xs) => [...new Set(xs)])
    .default(() => [...defaults]);
const points = (def: number) => z.number().int().min(0).max(100).default(def);

export const weightsSchema = z
  .object({
    uruguaySignal: points(25),
    keywordMatch: points(15),
    followersInRange: points(10),
    followersSweetSpot: points(5),
    businessOrCategory: points(5),
    activeWithin30Days: points(15),
    activeWithin60Days: points(8),
    contactFound: points(10),
    noRealWebsite: points(15),
    weakSocialPresence: points(8),
    chainPenalty: z.number().int().min(-100).max(0).default(-20),
  })
  .prefault({});

export const filtersSchema = z
  .object({
    followersMin: z.number().int().min(0).default(200),
    followersMax: z.number().int().min(0).default(15000),
    onlyBusiness: z.boolean().default(false),
    requireUruguaySignal: z.boolean().default(true),
    maxDaysSinceActivity: z.number().int().min(1).max(3650).default(60),
    excludeVerified: z.boolean().default(true),
    excludePrivate: z.boolean().default(true),
    excludeKeywords: terms(DEFAULT_EXCLUDE_KEYWORDS),
    minScore: z.number().int().min(0).max(100).default(50),
  })
  .prefault({});

export const scheduleSchema = z
  .object({
    windowStart: hhmm.default('09:00'),
    windowEnd: hhmm.default('22:00'),
    timezone: z
      .string()
      .min(1)
      .default(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Montevideo'),
    paused: z.boolean().default(false),
  })
  .prefault({});

export const limitsSchema = z
  .object({
    /** Override of the ramp quota. null = follow the ramp. */
    searchesPerDay: z.number().int().min(1).max(HARD_CAPS.searches).nullable().default(null),
    profilesPerDay: z.number().int().min(1).max(HARD_CAPS.profiles).nullable().default(null),
  })
  .prefault({});

export const settingsSchema = z
  .object({
    businessKeywords: terms(DEFAULT_BUSINESS_KEYWORDS),
    locations: terms(DEFAULT_LOCATIONS),
    matchTerms: terms(DEFAULT_MATCH_TERMS),
    linkAggregators: terms(DEFAULT_LINK_AGGREGATORS),
    queryTemplate: z
      .string()
      .trim()
      .min(1)
      .refine((t) => t.includes('{keyword}'), 'Debe incluir {keyword}')
      .default('{keyword} {location}'),
    queryCooldownDays: z.number().int().min(0).max(365).default(14),
    refetchAfterDays: z.number().int().min(1).max(3650).default(60),
    filters: filtersSchema,
    triageEnabled: z.boolean().default(true),
    snowballEnabled: z.boolean().default(true),
    snowballDepth: z.number().int().min(0).max(3).default(1),
    snowballMinScore: z.number().int().min(0).max(100).default(70),
    schedule: scheduleSchema,
    limits: limitsSchema,
    weights: weightsSchema,
    /** 'tab' = background tab in the current window; 'window' = dedicated minimized window. */
    tabMode: z.enum(['tab', 'window']).default('tab'),
  })
  .superRefine((s, ctx) => {
    if (s.filters.followersMin > s.filters.followersMax) {
      ctx.addIssue({
        code: 'custom',
        path: ['filters', 'followersMax'],
        message: 'Debe ser mayor o igual al mínimo',
      });
    }
    if (s.schedule.windowStart >= s.schedule.windowEnd) {
      ctx.addIssue({
        code: 'custom',
        path: ['schedule', 'windowEnd'],
        message: 'Debe ser posterior al inicio',
      });
    }
  });

export type Settings = z.output<typeof settingsSchema>;
export type SettingsInput = z.input<typeof settingsSchema>;
export type ScoreWeights = Settings['weights'];

export function defaultSettings(): Settings {
  return settingsSchema.parse({});
}

/**
 * Parses stored settings without ever throwing: invalid top-level keys fall back to defaults,
 * so one bad field never wipes the rest.
 */
export function parseSettingsLenient(raw: unknown): Settings {
  const full = settingsSchema.safeParse(raw ?? {});
  if (full.success) return full.data;
  if (typeof raw !== 'object' || raw === null) return defaultSettings();
  const shape = settingsSchema.shape;
  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in shape)) continue;
    const field = shape[key as keyof typeof shape];
    if (field.safeParse(value).success) merged[key] = value;
  }
  const retry = settingsSchema.safeParse(merged);
  return retry.success ? retry.data : defaultSettings();
}
