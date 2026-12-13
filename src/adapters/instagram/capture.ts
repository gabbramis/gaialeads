import type { Capture } from '@/messaging/protocol';
import { operationForFriendlyName, operationForResponse } from './operations';
import {
  hasGraphqlErrors,
  parseChaining,
  parseProfile,
  parseResponseText,
  parseSearch,
  parseTimeline,
  type ParseResult,
} from './parsers';

export interface RequestHints {
  friendlyName?: string;
  query?: string;
  userId?: string;
  username?: string;
  targetId?: string;
}

function readParam(body: unknown, key: string): string | null {
  if (typeof body === 'string') return new URLSearchParams(body).get(key);
  if (body instanceof URLSearchParams) return body.get(key);
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const v = body.get(key);
    return typeof v === 'string' ? v : null;
  }
  return null;
}

function asIdString(v: unknown): string | undefined {
  if (typeof v === 'string' && v) return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return undefined;
}

/**
 * Reads ONLY `fb_api_req_friendly_name` and, from `variables`, the fields `data.query`, `id`,
 * `username` and `target_id`. Nothing else in the request body (session tokens included) is read,
 * kept or forwarded.
 */
export function extractRequestHints(body: unknown): RequestHints {
  const hints: RequestHints = {};
  try {
    const friendly = readParam(body, 'fb_api_req_friendly_name');
    if (friendly) hints.friendlyName = friendly;
    const variablesRaw = readParam(body, 'variables');
    if (variablesRaw) {
      const v: unknown = JSON.parse(variablesRaw);
      if (v && typeof v === 'object') {
        const vars = v as Record<string, unknown>;
        const data = vars.data;
        const query =
          data && typeof data === 'object' ? (data as Record<string, unknown>).query : undefined;
        if (typeof query === 'string') hints.query = query;
        const id = asIdString(vars.id);
        if (id) hints.userId = id;
        if (typeof vars.username === 'string') hints.username = vars.username;
        const target = asIdString(vars.target_id);
        if (target) hints.targetId = target;
      }
    }
  } catch {
    // Unknown body shape: no hints.
  }
  return hints;
}

/**
 * Turns one observed GraphQL response into a normalized capture, or null when the operation is not
 * whitelisted. `body` is the response text or an already-parsed object.
 */
export function processResponse(
  hints: RequestHints,
  status: number,
  body: unknown,
  now: number,
): Capture | null {
  const json = typeof body === 'string' ? parseResponseText(body) : body;
  const operation = operationForFriendlyName(hints.friendlyName) ?? operationForResponse(json);
  if (!operation) return null;
  const base = { ok: false, status, hints, capturedAt: now } as const;

  if (status !== 200) return { operation, ...base };
  if (json === undefined) return { operation, ...base, missingPaths: ['<response body>'] };
  if (hasGraphqlErrors(json)) return { operation, ...base, graphqlErrors: true };

  const finish = <T>(r: ParseResult<T>) =>
    r.ok
      ? {
          ok: true as const,
          status,
          hints,
          capturedAt: now,
          data: r.data,
          missingPaths: r.missingPaths,
        }
      : { ...base, missingPaths: r.missingPaths };

  switch (operation) {
    case 'search':
      return { operation, ...finish(parseSearch(json)) };
    case 'profile':
      return { operation, ...finish(parseProfile(json)) };
    case 'chaining':
      return { operation, ...finish(parseChaining(json)) };
    case 'timeline':
      return { operation, ...finish(parseTimeline(json)) };
  }
}
