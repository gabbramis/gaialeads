import type { Capture } from '@/messaging/protocol';
import { extractRequestHints, processResponse, type RequestHints } from './capture';
import { isGraphqlUrl } from './operations';

type PostCapture = (capture: Capture) => void;

interface ObserverWindow {
  XMLHttpRequest: typeof XMLHttpRequest;
  fetch: typeof fetch;
  location: { href: string };
}

const INSTALLED = Symbol.for('gaia-lead-finder.observer');

/**
 * Installs a READ-ONLY passthrough on XMLHttpRequest and fetch. Arguments and return values are
 * never changed; every hook is wrapped in try/catch so a bug here can never break the page.
 * Only responses of whitelisted operations reach `post`, already parsed and normalized.
 */
export function installObserver(
  win: ObserverWindow,
  post: PostCapture,
  now: () => number = Date.now,
): boolean {
  const flags = win as unknown as Record<symbol, boolean>;
  if (flags[INSTALLED]) return false;
  flags[INSTALLED] = true;

  const handle = (hints: RequestHints, status: number, body: unknown) => {
    try {
      // status 0 = aborted/navigated away: not a signal.
      if (status === 0) return;
      const capture = processResponse(hints, status, body, now());
      if (capture) post(capture);
    } catch {
      // never throw into the page
    }
  };

  // ---- XMLHttpRequest ----
  const proto = win.XMLHttpRequest.prototype;
  const originalOpen = proto.open;
  const originalSend = proto.send;
  const urls = new WeakMap<XMLHttpRequest, string>();

  proto.open = function open(this: XMLHttpRequest, ...args: unknown[]) {
    try {
      urls.set(this, String(args[1]));
    } catch {
      // ignore
    }
    return (originalOpen as (...a: unknown[]) => void).apply(this, args);
  } as typeof proto.open;

  proto.send = function send(
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    try {
      const url = urls.get(this);
      if (url && isGraphqlUrl(url, win.location.href)) {
        const hints = extractRequestHints(body);
        this.addEventListener('loadend', () => {
          try {
            const type = this.responseType;
            if (type === '' || type === 'text') handle(hints, this.status, this.responseText);
            else if (type === 'json') handle(hints, this.status, this.response as unknown);
          } catch {
            // ignore
          }
        });
      }
    } catch {
      // ignore
    }
    return originalSend.call(this, body);
  };

  // ---- fetch ----
  const originalFetch = win.fetch;
  win.fetch = function patchedFetch(this: unknown, ...args: Parameters<typeof fetch>) {
    const result = originalFetch.apply(this, args);
    try {
      const [input, init] = args;
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      if (method === 'POST' && isGraphqlUrl(url, win.location.href)) {
        const hints = extractRequestHints(init?.body);
        result
          .then((response) =>
            response
              .clone()
              .text()
              .then((text) => handle(hints, response.status, text)),
          )
          .catch(() => undefined);
      }
    } catch {
      // ignore
    }
    return result;
  } as typeof fetch;

  return true;
}
