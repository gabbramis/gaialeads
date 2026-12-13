import { describe, expect, it } from 'vitest';
import { blockReasonForCapture, blockReasonForUrl, looksLikeBlockedDialog } from './blockDetection';

describe('blockReasonForUrl', () => {
  it.each([
    ['https://www.instagram.com/explore/', null],
    ['https://www.instagram.com/fixture_user/', null],
    ['https://www.instagram.com/accounts/login/?next=%2Fexplore%2F', 'login_required'],
    ['https://www.instagram.com/challenge/AbC/', 'challenge'],
    ['https://www.instagram.com/accounts/suspended/', 'challenge'],
    ['not a url %%', null],
  ])('%s', (url, expected) => {
    expect(blockReasonForUrl(url)).toBe(expected);
  });
});

describe('looksLikeBlockedDialog', () => {
  it.each([
    ['Action Blocked\nThis action was blocked. Please try again later.', true],
    ['Acción bloqueada. Vuelve a intentarlo más tarde.', true],
    ['Inténtalo de nuevo más tarde', true],
    ['Turn on notifications', false],
    ['Activar notificaciones', false],
  ])('%s', (text, expected) => {
    expect(looksLikeBlockedDialog(text)).toBe(expected);
  });
});

describe('blockReasonForCapture', () => {
  it.each([
    [{ status: 429 }, 'blocked_http'],
    [{ status: 401 }, 'blocked_http'],
    [{ status: 403 }, 'blocked_http'],
    [{ status: 500 }, 'blocked_http'],
    [{ status: 302 }, 'blocked_http'],
    [{ status: 200 }, null],
    [{ status: 200, graphqlErrors: true }, 'graphql_errors'],
  ] as const)('%o -> %s', (capture, expected) => {
    expect(blockReasonForCapture(capture)).toBe(expected);
  });
});
