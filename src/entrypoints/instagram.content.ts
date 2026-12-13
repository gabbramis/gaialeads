import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { runDriverCommand, watchForBlocks } from '@/adapters/instagram/driver';
import {
  driverRequestSchema,
  windowCaptureSchema,
  type ContentMessage,
} from '@/messaging/protocol';

const FLAG = '__gaiaLeadFinderContent';

/**
 * Isolated-world content script. Registered at runtime (never in the manifest) and injected by the
 * background only into the managed tab. Relays observer captures, runs driver commands and reports
 * block signals. It never renders anything into the page.
 */
export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  registration: 'runtime',
  main() {
    const g = globalThis as unknown as Record<string, boolean>;
    if (g[FLAG]) return;
    g[FLAG] = true;

    const send = (message: ContentMessage) => {
      browser.runtime.sendMessage(message).catch(() => undefined);
    };

    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const parsed = windowCaptureSchema.safeParse(event.data);
      if (parsed.success) send({ type: 'capture', capture: parsed.data.capture });
    });

    browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
      const parsed = driverRequestSchema.safeParse(message);
      if (!parsed.success) return false;
      void runDriverCommand(parsed.data.command).then(sendResponse);
      return true;
    });

    watchForBlocks((reason) => send({ type: 'blockSignal', reason, url: location.href }));
    send({ type: 'contentReady', url: location.href });
  },
});
