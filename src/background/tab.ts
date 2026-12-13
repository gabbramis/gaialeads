import { browser } from 'wxt/browser';
import { INSTAGRAM_EXPLORE_URL } from '@/adapters/instagram/selectors';
import { localParts } from '@/core/time';
import { db } from '@/db';
import { updateState } from '@/db/repos/state';
import {
  driverResultSchema,
  type DriverCommand,
  type DriverRequest,
  type DriverResult,
} from '@/messaging/protocol';

const INSTAGRAM_ORIGIN = 'https://www.instagram.com/';
const OBSERVER_FILE = '/observer.js';
const CONTENT_FILE = '/content-scripts/instagram.js';
const DRIVER_TIMEOUT_MS = 15_000;
const LOAD_TIMEOUT_MS = 30_000;
const GROUP_PREFIX = 'GLF-';
/** `chrome.tabGroups.TAB_GROUP_ID_NONE`. */
const NO_GROUP = -1;

export async function managedTabId(): Promise<number | null> {
  return (await db.state.get('current'))?.managedTabId ?? null;
}

/**
 * Injects the MAIN-world observer and the isolated content script into the managed tab only.
 * Both guard against double installation, so re-injecting after a navigation is safe.
 */
export async function injectInto(tabId: number): Promise<void> {
  await browser.scripting.executeScript({
    target: { tabId },
    files: [OBSERVER_FILE],
    world: 'MAIN',
    injectImmediately: true,
  });
  await browser.scripting.executeScript({
    target: { tabId },
    files: [CONTENT_FILE],
    injectImmediately: true,
  });
}

function waitForComplete(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, LOAD_TIMEOUT_MS);
    function done() {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(listener);
      resolve();
    }
    function listener(id: number, info: { status?: string }) {
      if (id === tabId && info.status === 'complete') done();
    }
    browser.tabs.onUpdated.addListener(listener);
    browser.tabs
      .get(tabId)
      .then((t) => {
        if (t.status === 'complete') done();
      })
      .catch(done);
  });
}

/**
 * Returns the managed Instagram tab, opening it (in the background) when missing. The owner's
 * other tabs are never touched.
 */
export async function ensureManagedTab(
  mode: 'tab' | 'window',
  timezone: string,
): Promise<number | null> {
  const existing = await managedTabId();
  if (existing !== null) {
    try {
      const tab = await browser.tabs.get(existing);
      if (tab.url?.startsWith(INSTAGRAM_ORIGIN)) {
        if ((tab.groupId ?? NO_GROUP) === NO_GROUP) {
          await groupManagedTab(existing, Date.now(), timezone);
        }
        await waitForComplete(existing);
        await injectInto(existing);
        return existing;
      }
    } catch {
      // Tab is gone: open a new one.
    }
  }
  let tabId: number | undefined;
  let windowId: number | undefined;
  if (mode === 'window') {
    const win = await browser.windows.create({ url: INSTAGRAM_EXPLORE_URL, focused: false });
    tabId = win?.tabs?.[0]?.id;
    windowId = win?.id;
  } else {
    const tab = await browser.tabs.create({ url: INSTAGRAM_EXPLORE_URL, active: false });
    tabId = tab.id;
    windowId = tab.windowId;
  }
  if (tabId === undefined) return null;
  const id = tabId;
  await updateState(Date.now(), timezone, (s) => ({
    ...s,
    managedTabId: id,
    managedWindowId: windowId ?? null,
  }));
  await groupManagedTab(id, Date.now(), timezone);
  await waitForComplete(id);
  await injectInto(id);
  return id;
}

/** Title of the tab group that holds the managed tab: `GLF-` plus the local start time. */
export function sessionGroupTitle(now: number, timezone: string): string {
  const { hour, minute } = localParts(now, timezone);
  return `${GROUP_PREFIX}${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Puts the managed tab in its own purple tab group so the owner can tell it apart. Best effort:
 * a failure here never stops the session.
 */
export async function groupManagedTab(tabId: number, now: number, timezone: string): Promise<void> {
  try {
    const groupId = await browser.tabs.group({ tabIds: tabId });
    await browser.tabGroups.update(groupId, {
      title: sessionGroupTitle(now, timezone),
      color: 'purple',
      collapsed: false,
    });
  } catch {
    // Tab groups unavailable (or the tab vanished): the session works without one.
  }
}

/**
 * Closes the managed tab at the end of a session (a dedicated window closes with its only tab)
 * and forgets it. Only a tab still on instagram.com is closed, so a stale id that now points to
 * another of the owner's tabs is never touched.
 */
export async function closeManagedTab(timezone: string): Promise<void> {
  const id = await managedTabId();
  if (id === null) return;
  // Forget first so the onRemoved listener does not treat this close as an interruption.
  await forgetManagedTab(timezone);
  try {
    const tab = await browser.tabs.get(id);
    if (tab.url?.startsWith(INSTAGRAM_ORIGIN)) await browser.tabs.remove(id);
  } catch {
    // Already closed.
  }
}

export async function forgetManagedTab(timezone: string): Promise<void> {
  await updateState(Date.now(), timezone, (s) => ({
    ...s,
    managedTabId: null,
    managedWindowId: null,
  }));
}

/** Sends one driver command to the content script and validates the reply. */
export async function sendDriverCommand(
  tabId: number,
  command: DriverCommand,
  timeoutMs = DRIVER_TIMEOUT_MS,
): Promise<DriverResult> {
  const request: DriverRequest = { type: 'driver', command };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });
    const raw: unknown = await Promise.race([browser.tabs.sendMessage(tabId, request), timeout]);
    if (raw === 'timeout') return { ok: false, failure: 'timeout' };
    const parsed = driverResultSchema.safeParse(raw);
    return parsed.success
      ? parsed.data
      : { ok: false, failure: 'exception', detail: 'invalid driver response' };
  } catch (error) {
    return {
      ok: false,
      failure: 'exception',
      detail: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}
