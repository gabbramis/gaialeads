import { z } from 'zod';
import type {
  CaptureOperation,
  ChainingResult,
  ProfileSnapshot,
  SearchResult,
  TimelineSnapshot,
} from '@/core/types';
import { getPath, OPERATIONS } from './operations';

/*
 * Defensive parsers. Permissive zod schemas (nullish everywhere), normalization to internal types,
 * and a list of missing field paths for diagnostics. They never throw.
 *   - `ok: false` = the shape is unusable (hard failure, counted as a parse failure).
 *   - `ok: true` with `missingPaths` = usable, but some expected fields were absent (soft).
 */

export type ParseResult<T> =
  { ok: true; data: T; missingPaths: string[] } | { ok: false; missingPaths: string[] };

const PREFIX = /^\s*for\s*\(\s*;\s*;\s*\)\s*;/;

/**
 * Parses a response body. Strips the `for (;;);` guard. Some responses carry several JSON documents
 * separated by newlines (deferred payloads); the first one with a `data` key wins.
 */
export function parseResponseText(text: string): unknown {
  const body = text.replace(PREFIX, '').trim();
  if (!body) return undefined;
  try {
    return JSON.parse(body);
  } catch {
    for (const line of body.split(/\r?\n/)) {
      const t = line.replace(PREFIX, '').trim();
      if (!t.startsWith('{')) continue;
      try {
        const doc: unknown = JSON.parse(t);
        if (doc && typeof doc === 'object' && 'data' in doc) return doc;
      } catch {
        // keep looking
      }
    }
    return undefined;
  }
}

export function hasGraphqlErrors(json: unknown): boolean {
  const errors = getPath(json, ['errors']);
  return Array.isArray(errors) && errors.length > 0;
}

const idLike = z.union([z.string(), z.number()]).nullish();
const str = z.string().nullish();
const num = z.number().nullish();
const bool = z.boolean().nullish();

function toId(...values: (string | number | null | undefined)[]): string | null {
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

/** Instagram timestamps are seconds; tolerate milliseconds. */
function toMs(v: number | null | undefined): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  return v > 1e12 ? v : v * 1000;
}

function pathString(base: readonly (string | number)[], extra: readonly PropertyKey[]): string {
  return [...base, ...extra]
    .map((k, i) => (typeof k === 'number' ? `[${k}]` : i === 0 ? String(k) : `.${String(k)}`))
    .join('');
}

function rootMissing(op: CaptureOperation): ParseResult<never> {
  return { ok: false, missingPaths: [OPERATIONS[op].rootPath.join('.')] };
}

// ---------- search ----------

const searchUserSchema = z.object({
  pk: idLike,
  id: idLike,
  username: str,
  full_name: str,
  is_verified: bool,
  search_social_context: str,
});
const searchItemSchema = z.object({ position: num, user: searchUserSchema.nullish() });

export function parseSearch(json: unknown): ParseResult<SearchResult> {
  const root = getPath(json, OPERATIONS.search.rootPath);
  if (root === undefined || root === null) return rootMissing('search');
  const base = [...OPERATIONS.search.rootPath];
  const items = getPath(root, ['users']);
  if (!Array.isArray(items)) return { ok: false, missingPaths: [pathString(base, ['users'])] };
  const missing = new Set<string>();
  const users: SearchResult['users'] = [];
  items.forEach((raw, i) => {
    const parsed = searchItemSchema.safeParse(raw);
    const user = parsed.success ? parsed.data.user : null;
    const pk = toId(user?.pk, user?.id);
    if (!user || !pk || !user.username) {
      missing.add(
        pathString(base, ['users', i, 'user', !user ? '' : !pk ? 'pk' : 'username']).replace(
          /\.$/,
          '',
        ),
      );
      return;
    }
    users.push({
      pk,
      username: user.username,
      fullName: user.full_name ?? '',
      isVerified: user.is_verified ?? null,
      socialContext: user.search_social_context ?? null,
      position: parsed.success ? (parsed.data.position ?? null) : null,
    });
  });
  if (items.length > 0 && users.length === 0) return { ok: false, missingPaths: [...missing] };
  return { ok: true, data: { users }, missingPaths: [...missing] };
}

// ---------- profile ----------

const bioLinkSchema = z.object({ url: str, lynx_url: str, title: str });
const profileSchema = z.object({
  pk: idLike,
  id: idLike,
  username: str,
  full_name: str,
  biography: str,
  bio_links: z.array(z.unknown()).nullish(),
  external_url: str,
  follower_count: num,
  following_count: num,
  media_count: num,
  is_business: bool,
  is_professional_account: bool,
  category: str,
  city_name: str,
  address_street: str,
  zip: str,
  is_private: bool,
  is_verified: bool,
  latest_reel_media: num,
});

/** Fields we rely on; their absence is reported as a soft missing path. */
const EXPECTED_PROFILE_FIELDS = [
  'biography',
  'follower_count',
  'following_count',
  'media_count',
  'is_private',
  'is_verified',
  'external_url',
  'bio_links',
] as const;

export function parseProfile(json: unknown): ParseResult<ProfileSnapshot> {
  const base = OPERATIONS.profile.rootPath;
  const raw = getPath(json, base);
  if (raw === undefined || raw === null || typeof raw !== 'object') return rootMissing('profile');
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, missingPaths: parsed.error.issues.map((i) => pathString(base, i.path)) };
  }
  const u = parsed.data;
  const pk = toId(u.pk, u.id);
  const missing: string[] = [];
  if (!pk) missing.push(pathString(base, ['pk']));
  if (!u.username) missing.push(pathString(base, ['username']));
  if (!pk || !u.username) return { ok: false, missingPaths: missing };
  for (const field of EXPECTED_PROFILE_FIELDS) {
    if (!(field in raw)) missing.push(pathString(base, [field]));
  }
  const bioLinks: ProfileSnapshot['bioLinks'] = [];
  for (const link of u.bio_links ?? []) {
    const l = bioLinkSchema.safeParse(link);
    const url = l.success ? (l.data.url ?? l.data.lynx_url) : null;
    if (url) bioLinks.push({ url, title: l.success ? (l.data.title ?? null) : null });
  }
  const category = u.category?.trim() ? u.category.trim() : null;
  return {
    ok: true,
    missingPaths: missing,
    data: {
      pk,
      username: u.username,
      fullName: u.full_name ?? '',
      biography: u.biography ?? '',
      externalUrl: u.external_url?.trim() ? u.external_url.trim() : null,
      bioLinks,
      followers: u.follower_count ?? null,
      following: u.following_count ?? null,
      mediaCount: u.media_count ?? null,
      isBusiness: u.is_business ?? u.is_professional_account ?? null,
      category,
      city: u.city_name?.trim() ? u.city_name.trim() : null,
      address: u.address_street?.trim() ? u.address_street.trim() : null,
      zip: u.zip?.trim() ? u.zip.trim() : null,
      isPrivate: u.is_private ?? null,
      isVerified: u.is_verified ?? null,
      latestReelMediaAt: toMs(u.latest_reel_media),
    },
  };
}

// ---------- chaining ----------

const chainingUserSchema = z.object({
  pk: idLike,
  id: idLike,
  username: str,
  full_name: str,
  is_verified: bool,
  is_private: bool,
});

export function parseChaining(json: unknown): ParseResult<ChainingResult> {
  const base = OPERATIONS.chaining.rootPath;
  const root = getPath(json, base);
  if (root === undefined || root === null) return rootMissing('chaining');
  const items = getPath(root, ['users']);
  if (!Array.isArray(items)) return { ok: false, missingPaths: [pathString(base, ['users'])] };
  const missing = new Set<string>();
  const users: ChainingResult['users'] = [];
  items.forEach((raw, i) => {
    const p = chainingUserSchema.safeParse(raw);
    const pk = p.success ? toId(p.data.pk, p.data.id) : null;
    if (!p.success || !pk || !p.data.username) {
      missing.add(pathString(base, ['users', i, !pk ? 'pk' : 'username']));
      return;
    }
    users.push({
      pk,
      username: p.data.username,
      fullName: p.data.full_name ?? '',
      isVerified: p.data.is_verified ?? null,
      isPrivate: p.data.is_private ?? null,
    });
  });
  if (items.length > 0 && users.length === 0) return { ok: false, missingPaths: [...missing] };
  return { ok: true, data: { users }, missingPaths: [...missing] };
}

// ---------- timeline (inner shape not inspected: very defensive) ----------

const nodeSchema = z.object({
  taken_at: num,
  user: z.object({ username: str }).nullish(),
  owner: z.object({ username: str }).nullish(),
});

export function parseTimeline(json: unknown): ParseResult<TimelineSnapshot> {
  const base = OPERATIONS.timeline.rootPath;
  const root = getPath(json, base);
  if (root === undefined || root === null) return rootMissing('timeline');
  const edges = getPath(root, ['edges']);
  const items = getPath(root, ['items']);
  const nodes: unknown[] = Array.isArray(edges)
    ? edges.map((e) => getPath(e, ['node']))
    : Array.isArray(items)
      ? items
      : [];
  const timestamps: number[] = [];
  let username: string | null = null;
  for (const node of nodes) {
    const p = nodeSchema.safeParse(node);
    if (!p.success) continue;
    const ts = toMs(p.data.taken_at);
    if (ts !== null) timestamps.push(ts);
    username ??= p.data.user?.username ?? p.data.owner?.username ?? null;
  }
  const missing: string[] = [];
  if (!Array.isArray(edges) && !Array.isArray(items)) missing.push(pathString(base, ['edges']));
  else if (nodes.length > 0 && timestamps.length === 0)
    missing.push(pathString(base, ['edges', 0, 'node', 'taken_at']));
  timestamps.sort((a, b) => b - a);
  return { ok: true, data: { username, postTimestamps: timestamps }, missingPaths: missing };
}

/** Posts per 30 days from timestamps (newest first). Null when fewer than 2 posts. */
export function postsPerMonth(timestamps: readonly number[]): number | null {
  if (timestamps.length < 2) return null;
  const newest = timestamps[0] ?? 0;
  const oldest = timestamps[timestamps.length - 1] ?? 0;
  const days = Math.max(1, (newest - oldest) / 86_400_000);
  return Math.round(((timestamps.length - 1) / days) * 30 * 10) / 10;
}
