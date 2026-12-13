import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { sendDriverCommand } from './tab';

/** The fake's sendMessage is typed as Promise<void>; replies here are arbitrary data. */
function mockReply(impl: () => Promise<unknown>) {
  return vi.spyOn(fakeBrowser.tabs, 'sendMessage').mockImplementation(impl as never);
}

describe('sendDriverCommand', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  it('returns a validated driver result', async () => {
    const page = {
      url: 'https://www.instagram.com/explore/',
      loggedIn: true,
      challenge: false,
      blockedDialog: false,
      searchInputVisible: false,
    };
    const spy = mockReply(() => Promise.resolve({ ok: true, page }));
    const r = await sendDriverCommand(7, { kind: 'probe' });
    expect(r).toEqual({ ok: true, page });
    expect(spy).toHaveBeenCalledWith(7, { type: 'driver', command: { kind: 'probe' } });
  });

  it('rejects malformed replies', async () => {
    mockReply(() => Promise.resolve({ ok: 'yes' }));
    const r = await sendDriverCommand(7, { kind: 'back' });
    expect(r).toMatchObject({ ok: false, failure: 'exception' });
  });

  it('maps messaging errors to exception', async () => {
    mockReply(() => Promise.reject(new Error('No receiving end')));
    const r = await sendDriverCommand(7, { kind: 'back' });
    expect(r).toEqual({ ok: false, failure: 'exception', detail: 'No receiving end' });
  });

  it('times out when the content script never answers', async () => {
    mockReply(() => new Promise(() => undefined));
    const r = await sendDriverCommand(7, { kind: 'probe' }, 20);
    expect(r).toEqual({ ok: false, failure: 'timeout' });
  });
});
