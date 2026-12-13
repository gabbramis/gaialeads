import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { WATCHDOG_ALARM } from '@/background/runner';
import { handleUiCommand, NEXT_ALARM, runner, wake } from '@/background/planner';
import { forgetManagedTab, injectInto, managedTabId } from '@/background/tab';
import { logEvent } from '@/db/repos/events';
import {
  contentMessageSchema,
  uiRequestSchema,
  type CommandResponse,
  type ContentMessage,
} from '@/messaging/protocol';
import { loadSettings } from '@/settings/store';

function isExtensionPage(sender: { id?: string; url?: string }): boolean {
  return sender.id === browser.runtime.id && !!sender.url?.startsWith(browser.runtime.getURL('/'));
}

/** Accepts content messages only from the managed tab, and only while a session runs. */
async function handleContentMessage(
  message: ContentMessage,
  tabId: number | undefined,
): Promise<void> {
  if (tabId === undefined || tabId !== (await managedTabId()) || !runner.isRunning()) return;
  switch (message.type) {
    case 'capture':
      await runner.onCapture(message.capture);
      break;
    case 'blockSignal':
      await logEvent('error', 'block_signal', 'Señal de bloqueo en la página de Instagram.', {
        reason: message.reason,
      });
      runner.abort(message.reason);
      break;
    case 'contentReady':
      break;
  }
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    const ui = uiRequestSchema.safeParse(message);
    if (ui.success) {
      if (!isExtensionPage(sender)) return false;
      handleUiCommand(ui.data.command).then(sendResponse, (error: unknown) => {
        const response: CommandResponse = {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
        sendResponse(response);
      });
      return true;
    }
    const content = contentMessageSchema.safeParse(message);
    if (content.success) void handleContentMessage(content.data, sender.tab?.id);
    return false;
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === NEXT_ALARM || alarm.name === WATCHDOG_ALARM)
      void wake(`alarm:${alarm.name}`);
  });

  // Full navigations in the managed tab drop injected scripts: inject them again.
  browser.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status !== 'complete') return;
    void managedTabId().then((id) => {
      if (id === tabId) return injectInto(tabId).catch(() => undefined);
    });
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void managedTabId().then(async (id) => {
      if (id !== tabId) return;
      runner.abort('tab_unavailable');
      await forgetManagedTab((await loadSettings()).schedule.timezone);
    });
  });

  browser.runtime.onInstalled.addListener(() => void wake('installed'));
  browser.runtime.onStartup.addListener(() => void wake('startup'));
  void wake('worker_start');
});
