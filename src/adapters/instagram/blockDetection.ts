import type { PageBlockReason } from '@/messaging/protocol';
import { BLOCKED_DIALOG_TEXTS, URL_PATTERNS } from './selectors';

function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ');
}

export function blockReasonForUrl(url: string): PageBlockReason | null {
  let path: string;
  try {
    path = new URL(url, 'https://www.instagram.com').pathname;
  } catch {
    return null;
  }
  if (URL_PATTERNS.challenge.some((re) => re.test(path))) return 'challenge';
  if (URL_PATTERNS.login.some((re) => re.test(path))) return 'login_required';
  return null;
}

export function looksLikeBlockedDialog(text: string): boolean {
  const t = normalize(text);
  return BLOCKED_DIALOG_TEXTS.some((fragment) => t.includes(fragment));
}

/** HTTP statuses on a whitelisted operation that indicate rate limiting or a lost session. */
export const BLOCKING_HTTP_STATUSES: readonly number[] = [401, 403, 429];

/** Block signal carried by a capture itself (HTTP status or GraphQL errors), if any. */
export function blockReasonForCapture(capture: {
  status: number;
  graphqlErrors?: boolean;
}): 'blocked_http' | 'graphql_errors' | null {
  if (BLOCKING_HTTP_STATUSES.includes(capture.status)) return 'blocked_http';
  if (capture.graphqlErrors) return 'graphql_errors';
  return null;
}
