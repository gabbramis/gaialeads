import { manualResume } from '@/core/killSwitch';
import { dateKeyOf } from '@/core/time';
import { loadSettings, saveSettings } from '@/settings/store';
import { logEvent } from './repos/events';
import { updateState } from './repos/state';

/** State changes shared by the background command handlers and the demo-mode UI fallback. */

export async function setUserPaused(paused: boolean, now = Date.now()): Promise<void> {
  const settings = await loadSettings();
  await saveSettings({ ...settings, schedule: { ...settings.schedule, paused } }, now);
  await logEvent(
    'info',
    paused ? 'paused' : 'resumed',
    paused ? 'Pausado por el usuario.' : 'Reanudado por el usuario.',
  );
}

/** Resume: clears the user pause and any kill-switch pause or disable. */
export async function resumeEverything(now = Date.now()): Promise<void> {
  const settings = await loadSettings();
  await saveSettings({ ...settings, schedule: { ...settings.schedule, paused: false } }, now);
  await updateState(now, settings.schedule.timezone, (s) => ({
    ...s,
    killSwitch: manualResume(s.killSwitch),
  }));
  await logEvent('info', 'resumed', 'Reanudado por el usuario.');
}

export async function resetRamp(now = Date.now()): Promise<void> {
  const settings = await loadSettings();
  const tz = settings.schedule.timezone;
  await updateState(now, tz, (s) => ({ ...s, rampStart: dateKeyOf(now, tz) }));
  await logEvent('info', 'ramp_reset', 'Rampa reiniciada: hoy cuenta como día 1.');
}
