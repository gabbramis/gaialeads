import { browser } from 'wxt/browser';
import type { RunStatus } from '@/core/status';

const BADGE: Record<RunStatus, { text: string; color: string }> = {
  running: { text: 'ON', color: '#16a34a' },
  idle: { text: '', color: '#737373' },
  paused: { text: 'II', color: '#d97706' },
  blocked: { text: '!', color: '#dc2626' },
};

export async function setBadge(status: RunStatus): Promise<void> {
  const b = BADGE[status];
  await browser.action.setBadgeText({ text: b.text });
  await browser.action.setBadgeBackgroundColor({ color: b.color });
}
