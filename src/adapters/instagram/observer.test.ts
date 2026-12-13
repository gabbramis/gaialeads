import { describe, expect, it, vi } from 'vitest';
import { fixtures } from '@/test/fixtures/instagram';
import type { Capture } from '@/messaging/protocol';
import { installObserver } from './observer';

/** Minimal fake XHR good enough to exercise the passthrough. */
class FakeXhr extends EventTarget {
  static sent: unknown[] = [];
  responseType = '';
  status = 0;
  responseText = '';
  response: unknown = null;
  open(_method: string, _url: string) {}
  send(body?: unknown) {
    FakeXhr.sent.push(body);
  }
  respond(status: number, text: string) {
    this.status = status;
    this.responseText = text;
    this.dispatchEvent(new Event('loadend'));
  }
}

function makeWindow(fetchImpl: typeof fetch) {
  return {
    XMLHttpRequest: FakeXhr as unknown as typeof XMLHttpRequest,
    fetch: fetchImpl,
    location: { href: 'https://www.instagram.com/explore/' },
  };
}

const searchBody = new URLSearchParams({
  fb_dtsg: 'FAKE',
  fb_api_req_friendly_name: 'PolarisSearchBoxRefetchableQuery',
  variables: JSON.stringify({ data: { query: 'spa' } }),
}).toString();

describe('installObserver', () => {
  it('passes requests through unchanged and posts whitelisted captures', () => {
    const posted: Capture[] = [];
    const win = makeWindow(vi.fn());
    expect(
      installObserver(
        win,
        (c) => posted.push(c),
        () => 42,
      ),
    ).toBe(true);
    expect(installObserver(win, () => undefined)).toBe(false);

    const xhr = new win.XMLHttpRequest() as unknown as FakeXhr;
    xhr.open('POST', '/api/graphql');
    xhr.send(searchBody);
    expect(FakeXhr.sent.at(-1)).toBe(searchBody);
    xhr.respond(200, `for (;;);${JSON.stringify(fixtures.search)}`);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      operation: 'search',
      ok: true,
      capturedAt: 42,
      hints: { query: 'spa' },
    });
  });

  it('ignores non-GraphQL URLs, aborted requests and unknown operations', () => {
    const posted: Capture[] = [];
    const win = makeWindow(vi.fn());
    installObserver(win, (c) => posted.push(c));
    const a = new win.XMLHttpRequest() as unknown as FakeXhr;
    a.open('GET', '/api/v1/feed/');
    a.send();
    a.respond(200, JSON.stringify(fixtures.search));
    const b = new win.XMLHttpRequest() as unknown as FakeXhr;
    b.open('POST', '/api/graphql');
    b.send(searchBody);
    b.respond(0, '');
    const c = new win.XMLHttpRequest() as unknown as FakeXhr;
    c.open('POST', '/api/graphql');
    c.send('fb_api_req_friendly_name=SomethingElse');
    c.respond(200, '{"data":{"other":1}}');
    expect(posted).toEqual([]);
  });

  it('returns the original fetch promise and reads a clone', async () => {
    const posted: Capture[] = [];
    const response = new Response(JSON.stringify(fixtures.profile), { status: 200 });
    const original = vi.fn(() => Promise.resolve(response));
    const win = makeWindow(original as unknown as typeof fetch);
    installObserver(win, (c) => posted.push(c));
    const init = {
      method: 'POST',
      body: 'fb_api_req_friendly_name=PolarisProfilePageContentQuery',
    };
    const res = await win.fetch('/api/graphql', init);
    expect(res).toBe(response);
    expect(original).toHaveBeenCalledWith('/api/graphql', init);
    expect(await res.text()).toContain('fixture_pelu_pocitos');
    await new Promise((r) => setTimeout(r, 0));
    expect(posted[0]).toMatchObject({ operation: 'profile', ok: true });
  });

  it('never throws into the page when parsing fails', () => {
    const win = makeWindow(vi.fn());
    installObserver(win, () => {
      throw new Error('boom');
    });
    const xhr = new win.XMLHttpRequest() as unknown as FakeXhr;
    xhr.open('POST', '/api/graphql');
    xhr.send(searchBody);
    expect(() => xhr.respond(200, JSON.stringify(fixtures.search))).not.toThrow();
  });
});
