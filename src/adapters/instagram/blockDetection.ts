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

/**
 * Block signal carried by a capture itself: any non-200 status (aborted requests, status 0, never
 * reach here) or a GraphQL `errors` field on a whitelisted operation.
 */
export function blockReasonForCapture(capture: {
  status: number;
  graphqlErrors?: boolean;
}): 'blocked_http' | 'graphql_errors' | null {
  if (capture.status !== 200) return 'blocked_http';
  if (capture.graphqlErrors) return 'graphql_errors';
  return null;
}
