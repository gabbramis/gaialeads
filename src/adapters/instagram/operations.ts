import type { CaptureOperation } from '@/core/types';

/**
 * Whitelist of observed operations. ASSUMPTION (2026-12-13): identified by
 * `fb_api_req_friendly_name` when present, otherwise by the response root key. `doc_id`s rotate and
 * are never used. Anything not listed here is dropped immediately.
 */
export const OPERATIONS: Record<CaptureOperation, { friendlyNames: string[]; rootPath: string[] }> =
  {
    search: {
      friendlyNames: ['PolarisSearchBoxRefetchableQuery'],
      rootPath: ['data', 'xdt_api__v1__fbsearch__topsearch_connection'],
    },
    profile: {
      friendlyNames: ['PolarisProfilePageContentQuery'],
      rootPath: ['data', 'user'],
    },
    chaining: {
      friendlyNames: [],
      rootPath: ['data', 'xdt_api__v1__discover__chaining'],
    },
    timeline: {
      friendlyNames: [],
      rootPath: ['data', 'xdt_api__v1__feed__user_timeline_graphql_connection'],
    },
  };

/** ASSUMPTION: the web app's GraphQL endpoints. */
const GRAPHQL_PATHS = ['/api/graphql', '/graphql/query'];

export function isGraphqlUrl(url: string, base = 'https://www.instagram.com'): boolean {
  try {
    const u = new URL(url, base);
    return (
      u.hostname === 'www.instagram.com' && GRAPHQL_PATHS.some((p) => u.pathname.startsWith(p))
    );
  } catch {
    return false;
  }
}

export function operationForFriendlyName(name: string | undefined): CaptureOperation | null {
  if (!name) return null;
  for (const [op, def] of Object.entries(OPERATIONS) as [
    CaptureOperation,
    (typeof OPERATIONS)[CaptureOperation],
  ][]) {
    if (def.friendlyNames.includes(name)) return op;
  }
  return null;
}

export function getPath(value: unknown, path: readonly (string | number)[]): unknown {
  let cur: unknown = value;
  for (const key of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[key];
  }
  return cur;
}

/** Identifies the operation from the response root key (profile also needs profile-ish fields). */
export function operationForResponse(json: unknown): CaptureOperation | null {
  for (const op of ['search', 'chaining', 'timeline'] as const) {
    if (getPath(json, OPERATIONS[op].rootPath) !== undefined) return op;
  }
  const user = getPath(json, OPERATIONS.profile.rootPath);
  if (user && typeof user === 'object' && 'follower_count' in user && 'biography' in user)
    return 'profile';
  return null;
}
