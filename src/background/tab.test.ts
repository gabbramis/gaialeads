import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { db } from '@/db';
import { getState, updateState } from '@/db/repos/state';
import { closeManagedTab, groupManagedTab, sessionGroupTitle, sendDriverCommand } from './tab';

const TZ = 'America/Montevideo';
/** 2026-12-13 14:05 in Montevideo (UTC-3). */
const NOW = Date.UTC(2026, 11, 13, 17, 5);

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

describe('sessionGroupTitle', () => {
  it.each([
    [NOW, TZ, 'GLF-14:05'],
    [Date.UTC(2026, 11, 13, 3, 7), TZ, 'GLF-00:07'],
    [Date.UTC(2026, 11, 13, 9, 30), 'UTC', 'GLF-09:30'],
  ])('formats %i in %s as %s', (now, tz, title) => {
    expect(sessionGroupTitle(now, tz)).toBe(title);
  });
});

describe('groupManagedTab', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  it('puts the tab in a purple GLF group', async () => {
    const group = vi.spyOn(fakeBrowser.tabs, 'group').mockResolvedValue(42 as never);
    const update = vi.spyOn(fakeBrowser.tabGroups, 'update').mockResolvedValue(undefined as never);
    await groupManagedTab(7, NOW, TZ);
    expect(group).toHaveBeenCalledWith({ tabIds: 7 });
    expect(update).toHaveBeenCalledWith(42, {
      title: 'GLF-14:05',
      color: 'purple',
      collapsed: false,
    });
  });

  it('never throws when tab groups are unavailable', async () => {
    vi.spyOn(fakeBrowser.tabs, 'group').mockRejectedValue(new Error('No tab with id'));
    await expect(groupManagedTab(7, NOW, TZ)).resolves.toBeUndefined();
  });
});

describe('closeManagedTab', () => {
  beforeEach(async () => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
    await Promise.all(db.tables.map((t) => t.clear()));
  });

  async function manage(tabId: number) {
    await updateState(NOW, TZ, (s) => ({ ...s, managedTabId: tabId, managedWindowId: 3 }));
  }

  function mockTab(url: string) {
    vi.spyOn(fakeBrowser.tabs, 'get').mockResolvedValue({ id: 7, url } as never);
    return vi.spyOn(fakeBrowser.tabs, 'remove').mockResolvedValue(undefined);
  }

  it('closes the managed Instagram tab and forgets it', async () => {
    await manage(7);
    const remove = mockTab('https://www.instagram.com/explore/');
    await closeManagedTab(TZ);
    expect(remove).toHaveBeenCalledWith(7);
    const state = await getState(NOW, TZ);
    expect(state.managedTabId).toBeNull();
    expect(state.managedWindowId).toBeNull();
  });

  it('leaves a tab that is no longer on Instagram open', async () => {
    await manage(7);
    const remove = mockTab('https://example.com/');
    await closeManagedTab(TZ);
    expect(remove).not.toHaveBeenCalled();
    expect((await getState(NOW, TZ)).managedTabId).toBeNull();
  });

  it('does nothing without a managed tab', async () => {
    const remove = mockTab('https://www.instagram.com/');
    await closeManagedTab(TZ);
    expect(remove).not.toHaveBeenCalled();
  });

  it('tolerates a tab that is already gone', async () => {
    await manage(7);
    vi.spyOn(fakeBrowser.tabs, 'get').mockRejectedValue(new Error('No tab with id: 7'));
    await expect(closeManagedTab(TZ)).resolves.toBeUndefined();
    expect((await getState(NOW, TZ)).managedTabId).toBeNull();
  });
});
