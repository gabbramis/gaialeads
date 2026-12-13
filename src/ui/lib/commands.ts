import { browser } from 'wxt/browser';
import { clearCollectedData } from '@/db/backup';
import { resetRamp, resumeEverything, setUserPaused } from '@/db/ops';
import { logEvent } from '@/db/repos/events';
import type { CommandResponse, UiCommand, UiRequest } from '@/messaging/protocol';

function hasExtensionRuntime(): boolean {
  try {
    return Boolean(browser?.runtime?.id);
  } catch {
    return false;
  }
}

/** Local fallback used when the UI runs as a plain page (demo screenshots, no background). */
async function runLocally(command: UiCommand): Promise<CommandResponse> {
  switch (command.type) {
    case 'pause':
      await setUserPaused(true);
      return { ok: true };
    case 'resume':
      await resumeEverything();
      return { ok: true };
    case 'resetRamp':
      await resetRamp();
      return { ok: true };
    case 'clearData':
      await clearCollectedData();
      await logEvent('info', 'data_cleared', 'Datos borrados por el usuario.');
      return { ok: true };
    case 'runNow':
    case 'stopSession':
      return {
        ok: false,
        error: 'Sin proceso de fondo: no se pueden ejecutar sesiones en esta vista.',
      };
    case 'settingsChanged':
      return { ok: true };
  }
}

export async function sendCommand(command: UiCommand): Promise<CommandResponse> {
  if (!hasExtensionRuntime()) return runLocally(command);
  try {
    const request: UiRequest = { channel: 'ui', command };
    const response = (await browser.runtime.sendMessage(request)) as CommandResponse | undefined;
    return response ?? { ok: false, error: 'Sin respuesta del proceso de fondo.' };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function openDashboard(hash = ''): void {
  if (hasExtensionRuntime()) {
    void browser.tabs.create({ url: browser.runtime.getURL(`/options.html${hash}`) });
  } else {
    window.open(`options.html${hash}`, '_blank');
  }
}
