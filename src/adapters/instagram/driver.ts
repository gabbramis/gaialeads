import type { DriverCommand, DriverResult, PageState } from '@/messaging/protocol';
import { blockReasonForUrl, looksLikeBlockedDialog } from './blockDetection';
import { SELECTORS } from './selectors';

/*
 * DOM driver. Runs in the content script (isolated world) of the managed tab only. Each command is
 * a small primitive; pacing (keystroke delays, dwell, pauses) is decided by the background so page
 * timer throttling in a hidden tab does not matter. Never injects UI.
 */

const WAIT_MS = 6_000;

function lower(s: string | null | undefined): string {
  return (s ?? '').trim().toLowerCase();
}

function isVisible(el: Element): boolean {
  const rect = (el as HTMLElement).getBoundingClientRect?.();
  return !!rect && rect.width > 0 && rect.height > 0;
}

function findByAriaLabel(labels: readonly string[], root: ParentNode = document): Element[] {
  const wanted = labels.map(lower);
  return [...root.querySelectorAll('[aria-label]')].filter((el) =>
    wanted.includes(lower(el.getAttribute('aria-label'))),
  );
}

function clickableAncestor(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>('a, button, [role="link"], [role="button"]');
}

function findSearchInput(): HTMLInputElement | null {
  const wanted = SELECTORS.searchInputLabels.map(lower);
  const inputs = [...document.querySelectorAll<HTMLInputElement>('input')];
  return (
    inputs.find(
      (i) =>
        isVisible(i) &&
        (wanted.includes(lower(i.getAttribute('aria-label'))) ||
          wanted.includes(lower(i.placeholder))),
    ) ?? null
  );
}

function blockedDialogPresent(): boolean {
  return [...document.querySelectorAll(SELECTORS.dialogSelector)].some((d) =>
    looksLikeBlockedDialog(d.textContent ?? ''),
  );
}

export function pageState(): PageState {
  const url = location.href;
  const reason = blockReasonForUrl(url);
  const navFound = findByAriaLabel(SELECTORS.loggedInNavLabels).length > 0;
  return {
    url,
    loggedIn: reason === 'login_required' ? false : navFound ? true : null,
    challenge: reason === 'challenge',
    blockedDialog: blockedDialogPresent(),
    searchInputVisible: findSearchInput() !== null,
  };
}

/** Resolves when `probe` returns a value, or null after the timeout. Uses DOM mutations, not polling. */
function waitFor<T>(probe: () => T | null, timeoutMs = WAIT_MS): Promise<T | null> {
  const first = probe();
  if (first !== null) return Promise.resolve(first);
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const v = probe();
      if (v !== null) {
        observer.disconnect();
        clearTimeout(timer);
        resolve(v);
      }
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      resolve(probe());
    }, timeoutMs);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  });
}

/** Sets a React-controlled input value the way user typing does (native setter + input event). */
function setInputValue(input: HTMLInputElement, value: string, data: string | null): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(
    new InputEvent('input', {
      bubbles: true,
      data,
      inputType: data ? 'insertText' : 'deleteContentBackward',
    }),
  );
}

function ok(): DriverResult {
  return { ok: true, page: pageState() };
}

function guard(): DriverResult | null {
  const s = pageState();
  if (s.challenge) return { ok: false, failure: 'challenge' };
  if (s.loggedIn === false) return { ok: false, failure: 'not_logged_in' };
  if (s.blockedDialog) return { ok: false, failure: 'blocked_dialog' };
  return null;
}

async function openSearch(): Promise<DriverResult> {
  if (findSearchInput()) return ok();
  const icon = findByAriaLabel(SELECTORS.searchNavLabels)
    .map(clickableAncestor)
    .find((el) => el && isVisible(el));
  if (!icon) return { ok: false, failure: 'search_button_not_found' };
  icon.click();
  const input = await waitFor(findSearchInput);
  return input ? ok() : { ok: false, failure: 'search_input_not_found' };
}

function clearSearch(): DriverResult {
  const input = findSearchInput();
  if (!input) return { ok: false, failure: 'search_input_not_found' };
  input.focus();
  if (input.value) setInputValue(input, '', null);
  return ok();
}

function typeChar(char: string): DriverResult {
  const input = findSearchInput();
  if (!input) return { ok: false, failure: 'search_input_not_found' };
  if (document.activeElement !== input) input.focus();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: char, bubbles: true }));
  setInputValue(input, input.value + char, char);
  input.dispatchEvent(new KeyboardEvent('keyup', { key: char, bubbles: true }));
  return ok();
}

function findProfileLink(username: string): HTMLAnchorElement | null {
  const target = `/${username.toLowerCase()}/`;
  return (
    [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find((a) => {
      try {
        return new URL(a.href, location.origin).pathname.toLowerCase() === target && isVisible(a);
      } catch {
        return false;
      }
    }) ?? null
  );
}

async function clickResult(username: string): Promise<DriverResult> {
  const link = await waitFor(() => findProfileLink(username), 3_000);
  if (!link) return { ok: false, failure: 'result_not_found' };
  link.click();
  return ok();
}

async function expandChaining(): Promise<DriverResult> {
  const button = findByAriaLabel(SELECTORS.similarAccountsLabels)
    .map((el) =>
      el.matches('button, [role="button"]') ? (el as HTMLElement) : clickableAncestor(el),
    )
    .find((el): el is HTMLElement => !!el && isVisible(el));
  if (!button) return { ok: false, failure: 'chaining_button_not_found' };
  button.click();
  return ok();
}

export async function runDriverCommand(command: DriverCommand): Promise<DriverResult> {
  try {
    if (command.kind === 'probe') return ok();
    const blocked = guard();
    if (blocked) return blocked;
    switch (command.kind) {
      case 'openSearch':
        return await openSearch();
      case 'clearSearch':
        return clearSearch();
      case 'typeChar':
        return typeChar(command.char);
      case 'clickResult':
        return await clickResult(command.username);
      case 'back':
        history.back();
        return ok();
      case 'scroll':
        window.scrollBy({ top: command.dy, behavior: 'smooth' });
        return ok();
      case 'expandChaining':
        return await expandChaining();
    }
  } catch (error) {
    return {
      ok: false,
      failure: 'exception',
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Watches for login/challenge navigations and "action blocked" dialogs. Calls `onBlock` once per
 * distinct occurrence.
 */
export function watchForBlocks(
  onBlock: (reason: 'login_required' | 'challenge' | 'action_blocked_dialog') => void,
): () => void {
  let lastUrl = '';
  let dialogReported = false;
  const check = () => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      const reason = blockReasonForUrl(lastUrl);
      if (reason) onBlock(reason);
    }
    const dialog = blockedDialogPresent();
    if (dialog && !dialogReported) onBlock('action_blocked_dialog');
    dialogReported = dialog;
  };
  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      check();
    });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  check();
  return () => observer.disconnect();
}
