import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { installObserver } from '@/adapters/instagram/observer';
import { OBSERVER_TAG, type WindowCaptureMessage } from '@/messaging/protocol';

/**
 * MAIN-world observer. Injected by the background only into the managed Instagram tab with
 * scripting.executeScript({ world: 'MAIN' }). Read-only passthrough; posts normalized captures.
 */
export default defineUnlistedScript(() => {
  installObserver(window, (capture) => {
    const message: WindowCaptureMessage = { __gaia: OBSERVER_TAG, capture };
    window.postMessage(message, window.location.origin);
  });
});
