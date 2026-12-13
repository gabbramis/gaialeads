import Dexie, { type EntityTable } from 'dexie';
import type { KillSwitchState } from '@/core/killSwitch';
import type { DayPlan } from '@/core/scheduler';
import type { ExclusionReason, ScoreItem } from '@/core/scoring';
import type { StopReason } from '@/core/stopReasons';
import type { DateKey } from '@/core/time';
import type { SkipReason } from '@/core/triage';
import type { BioLink, CaptureOperation, LeadSource, LeadStatus, LeadTag } from '@/core/types';

export interface LeadRecord {
  pk: string;
  username: string;
  fullName: string;
  biography: string;
  externalUrl: string | null;
  bioLinks: BioLink[];
  followers: number | null;
  following: number | null;
  mediaCount: number | null;
  isBusiness: boolean | null;
  category: string | null;
  city: string | null;
  address: string | null;
  isPrivate: boolean | null;
  isVerified: boolean | null;
  whatsapp: string[];
  phones: string[];
  emails: string[];
  uruguaySignals: string[];
  keywordMatches: string[];
  hasRealWebsite: boolean;
  score: number;
  scoreBreakdown: ScoreItem[];
  tags: LeadTag[];
  qualified: boolean;
  exclusionReason: ExclusionReason | null;
  exclusionDetail: string | null;
  status: LeadStatus;
  statusChangedAt: number | null;
  notes: string;
  source: LeadSource;
  firstSeenAt: number;
  lastFetchedAt: number;
  lastPostAt: number | null;
  lastActivityAt: number | null;
}

export type CandidateTriage = 'pending' | 'opened' | 'skipped' | 'failed';

export interface CandidateRecord {
  pk: string;
  username: string;
  fullName: string;
  socialContext: string | null;
  queryId: number | null;
  source: LeadSource;
  seenAt: number;
  triage: CandidateTriage;
  skipReason: SkipReason | null;
  priority: number;
  attempts: number;
}

export interface QueryRecord {
  id?: number;
  text: string;
  keyword: string;
  location: string | null;
  ranAt: number;
  usersReturned: number;
  newCandidates: number;
  sessionId: string | null;
}

export type SessionOutcome =
  'planned' | 'running' | 'completed' | 'stopped' | 'skipped' | 'interrupted';

export interface SessionRecord {
  id: string;
  kind: 'scheduled' | 'manual';
  date: DateKey;
  plannedStart: number;
  plannedDurationMs: number;
  plannedActions: number;
  startedAt: number | null;
  endedAt: number | null;
  doneActions: number;
  searches: number;
  profiles: number;
  outcome: SessionOutcome;
  stopReason: StopReason | null;
}

export interface QuotaRecord {
  date: DateKey;
  searches: number;
  profiles: number;
  plannedSearches: number;
  plannedProfiles: number;
}

export type PlanRecord = DayPlan;

export type EventLevel = 'info' | 'warn' | 'error';

export interface EventRecord {
  id?: number;
  ts: number;
  level: EventLevel;
  code: string;
  message: string;
  data?: Record<string, string | number | boolean | null>;
}

export interface ParseErrorRecord {
  id?: number;
  ts: number;
  operation: CaptureOperation;
  missingPaths: string[];
}

export interface OpStatsRecord {
  operation: CaptureOperation;
  lastCapturedAt: number | null;
  lastSuccessAt: number | null;
  successes: number;
  parseFailures: number;
  httpErrors: number;
  lastMissingPaths: string[];
  lastFailureAt: number | null;
}

export interface SettingsRecord {
  id: 'current';
  value: unknown;
  updatedAt: number;
}

export interface ActiveSessionCheckpoint {
  sessionId: string;
  planDate: DateKey;
  kind: 'scheduled' | 'manual';
  startedAt: number;
  deadline: number;
  plannedActions: number;
  doneActions: number;
  consecutiveZeroResults: number;
  consecutiveDriverFailures: number;
  captures: number;
  parseFailures: number;
  lastStepAt: number;
}

export interface StateRecord {
  id: 'current';
  installedAt: number;
  rampStart: DateKey;
  killSwitch: KillSwitchState;
  activeSession: ActiveSessionCheckpoint | null;
  managedTabId: number | null;
  managedWindowId: number | null;
  demoSeeded: boolean;
}

export const DB_NAME = 'gaia-lead-finder';

export class GaiaDb extends Dexie {
  leads!: EntityTable<LeadRecord, 'pk'>;
  candidates!: EntityTable<CandidateRecord, 'pk'>;
  queries!: EntityTable<QueryRecord, 'id'>;
  sessions!: EntityTable<SessionRecord, 'id'>;
  quota!: EntityTable<QuotaRecord, 'date'>;
  plan!: EntityTable<PlanRecord, 'date'>;
  events!: EntityTable<EventRecord, 'id'>;
  parseErrors!: EntityTable<ParseErrorRecord, 'id'>;
  opStats!: EntityTable<OpStatsRecord, 'operation'>;
  settings!: EntityTable<SettingsRecord, 'id'>;
  state!: EntityTable<StateRecord, 'id'>;

  constructor(name = DB_NAME) {
    super(name);
    // Never edit a published version. Add db.version(n + 1) with an upgrade() instead.
    this.version(1).stores({
      leads: 'pk, username, status, score, qualified, lastFetchedAt, firstSeenAt',
      candidates: 'pk, username, triage, seenAt, priority',
      queries: '++id, text, ranAt, sessionId',
      sessions: 'id, plannedStart, date',
      quota: 'date',
      plan: 'date',
      events: '++id, ts, level, code',
      parseErrors: '++id, ts, operation',
      opStats: 'operation',
      settings: 'id',
      state: 'id',
    });
  }
}

export const ALL_TABLES = [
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
  'state',
] as const;
export type TableName = (typeof ALL_TABLES)[number];
