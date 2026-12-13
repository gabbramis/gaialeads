// @vitest-environment happy-dom
// @vitest-environment-options {"url": "https://www.instagram.com/explore/"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageState, runDriverCommand, watchForBlocks } from './driver';

/** happy-dom does no layout: give every element a visible box. */
function fakeLayout() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 10,
    bottom: 10,
    width: 10,
    height: 10,
    toJSON: () => ({}),
  } as DOMRect);
}

function loggedInNav(onSearchClick?: () => void) {
  document.body.innerHTML = `
    <nav>
      <a href="/" role="link"><svg aria-label="Inicio"></svg></a>
      <a href="#" role="link" id="search-link"><svg aria-label="Buscar"></svg></a>
    </nav>`;
  document.getElementById('search-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    onSearchClick?.();
  });
}

function addSearchInput() {
  const input = document.createElement('input');
  input.setAttribute('aria-label', 'Entrada de búsqueda');
  input.placeholder = 'Buscar';
  document.body.appendChild(input);
  return input;
}

function input(): HTMLInputElement {
  const el = document.querySelector('input');
  if (!el) throw new Error('no input');
  return el;
}

beforeEach(() => {
  history.replaceState(null, '', '/explore/');
  document.body.innerHTML = '';
  fakeLayout();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('pageState', () => {
  it('detects a logged-in page from the navigation labels', () => {
    loggedInNav();
    expect(pageState()).toMatchObject({
      loggedIn: true,
      challenge: false,
      blockedDialog: false,
      searchInputVisible: false,
    });
  });

  it('reports logged out on the login URL and challenge on checkpoints', () => {
    history.replaceState(null, '', '/accounts/login/');
    expect(pageState().loggedIn).toBe(false);
    history.replaceState(null, '', '/challenge/123/');
    expect(pageState().challenge).toBe(true);
  });

  it('detects an "action blocked" dialog in Spanish', () => {
    loggedInNav();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="dialog"><h3>Acción bloqueada</h3><p>Vuelve a intentarlo más tarde.</p></div>',
    );
    expect(pageState().blockedDialog).toBe(true);
  });
});

describe('runDriverCommand', () => {
  it('probe always answers with the page state', async () => {
    history.replaceState(null, '', '/accounts/login/');
    expect(await runDriverCommand({ kind: 'probe' })).toMatchObject({
      ok: true,
      page: { loggedIn: false },
    });
  });

  it('refuses to act when logged out, challenged or blocked', async () => {
    history.replaceState(null, '', '/accounts/login/');
    expect(await runDriverCommand({ kind: 'openSearch' })).toEqual({
      ok: false,
      failure: 'not_logged_in',
    });
    history.replaceState(null, '', '/challenge/1/');
    expect(await runDriverCommand({ kind: 'back' })).toEqual({ ok: false, failure: 'challenge' });
    history.replaceState(null, '', '/explore/');
    loggedInNav();
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog">Action Blocked</div>');
    expect(await runDriverCommand({ kind: 'scroll', dy: 100 })).toEqual({
      ok: false,
      failure: 'blocked_dialog',
    });
  });

  it('openSearch clicks the nav icon and waits for the search box', async () => {
    loggedInNav(() => setTimeout(addSearchInput, 5));
    const r = await runDriverCommand({ kind: 'openSearch' });
    expect(r).toMatchObject({ ok: true, page: { searchInputVisible: true } });
  });

  it('openSearch reports a missing search icon', async () => {
    document.body.innerHTML = '<nav><svg aria-label="Inicio"></svg></nav>';
    expect(await runDriverCommand({ kind: 'openSearch' })).toEqual({
      ok: false,
      failure: 'search_button_not_found',
    });
  });

  it('openSearch reports when the box never appears', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    loggedInNav();
    const pending = runDriverCommand({ kind: 'openSearch' });
    await vi.advanceTimersByTimeAsync(7_000);
    expect(await pending).toEqual({ ok: false, failure: 'search_input_not_found' });
  });

  it('typeChar appends one character and fires input events like typing', async () => {
    loggedInNav();
    addSearchInput();
    const seen: string[] = [];
    input().addEventListener('input', (e) => seen.push((e as InputEvent).data ?? ''));
    for (const char of 'peluquería') await runDriverCommand({ kind: 'typeChar', char });
    expect(input().value).toBe('peluquería');
    expect(seen.join('')).toBe('peluquería');
    expect(document.activeElement).toBe(input());
  });

  it('clearSearch empties the box', async () => {
    loggedInNav();
    addSearchInput().value = 'algo';
    expect((await runDriverCommand({ kind: 'clearSearch' })).ok).toBe(true);
    expect(input().value).toBe('');
  });

  it('typeChar and clearSearch fail without a search box', async () => {
    loggedInNav();
    expect(await runDriverCommand({ kind: 'typeChar', char: 'a' })).toEqual({
      ok: false,
      failure: 'search_input_not_found',
    });
    expect(await runDriverCommand({ kind: 'clearSearch' })).toEqual({
      ok: false,
      failure: 'search_input_not_found',
    });
  });

  it('clickResult clicks the profile link matching the username (case-insensitive)', async () => {
    loggedInNav();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<a href="/otra_cuenta/">otra</a><a href="/Fixture_Pelu/" id="target">pelu</a>',
    );
    const clicked = vi.fn((e: Event) => e.preventDefault());
    document.getElementById('target')?.addEventListener('click', clicked);
    expect((await runDriverCommand({ kind: 'clickResult', username: 'fixture_pelu' })).ok).toBe(
      true,
    );
    expect(clicked).toHaveBeenCalledOnce();
  });

  it('clickResult reports a missing result', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    loggedInNav();
    const pending = runDriverCommand({ kind: 'clickResult', username: 'no_existe' });
    await vi.advanceTimersByTimeAsync(3_500);
    expect(await pending).toEqual({ ok: false, failure: 'result_not_found' });
  });

  it('expandChaining clicks the similar-accounts button', async () => {
    loggedInNav();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="button" id="similar"><svg aria-label="Cuentas similares"></svg></div>',
    );
    const clicked = vi.fn();
    document.getElementById('similar')?.addEventListener('click', clicked);
    expect((await runDriverCommand({ kind: 'expandChaining' })).ok).toBe(true);
    expect(clicked).toHaveBeenCalledOnce();
  });

  it('expandChaining reports a missing button', async () => {
    loggedInNav();
    expect(await runDriverCommand({ kind: 'expandChaining' })).toEqual({
      ok: false,
      failure: 'chaining_button_not_found',
    });
  });

  it('back goes back in history', async () => {
    loggedInNav();
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    expect((await runDriverCommand({ kind: 'back' })).ok).toBe(true);
    expect(back).toHaveBeenCalledOnce();
  });
});

describe('watchForBlocks', () => {
  it('reports a blocked dialog once per appearance', async () => {
    loggedInNav();
    const onBlock = vi.fn();
    const stop = watchForBlocks(onBlock);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="dialog" id="d">Try Again Later. We restrict certain activity.</div>',
    );
    await new Promise((r) => setTimeout(r, 10));
    document.body.insertAdjacentHTML('beforeend', '<span>more</span>');
    await new Promise((r) => setTimeout(r, 10));
    expect(onBlock).toHaveBeenCalledTimes(1);
    expect(onBlock).toHaveBeenCalledWith('action_blocked_dialog');
    stop();
  });

  it('reports a login redirect', async () => {
    const onBlock = vi.fn();
    const stop = watchForBlocks(onBlock);
    history.replaceState(null, '', '/accounts/login/');
    document.body.insertAdjacentHTML('beforeend', '<span>x</span>');
    await new Promise((r) => setTimeout(r, 10));
    expect(onBlock).toHaveBeenCalledWith('login_required');
    stop();
  });
});
