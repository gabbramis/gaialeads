import { browser } from 'wxt/browser';
import type { CommandResponse, UiCommand, UiRequest } from '@/messaging/protocol';

/** Sends a command to the background service worker, which owns sessions and scheduling. */
export async function sendCommand(command: UiCommand): Promise<CommandResponse> {
  try {
    const request: UiRequest = { channel: 'ui', command };
    const response = (await browser.runtime.sendMessage(request)) as CommandResponse | undefined;
    return response ?? { ok: false, error: 'Sin respuesta del proceso de fondo.' };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function openDashboard(hash = ''): void {
  void browser.tabs.create({ url: browser.runtime.getURL(`/options.html${hash}`) });
}
