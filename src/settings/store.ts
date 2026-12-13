import { db } from '@/db';
import { parseSettingsLenient, settingsSchema, type Settings, type SettingsInput } from './schema';

export async function loadSettings(): Promise<Settings> {
  const record = await db.settings.get('current');
  return parseSettingsLenient(record?.value);
}

export type SaveSettingsResult = { ok: true; settings: Settings } | { ok: false; issues: string[] };

/** Validates and persists settings. Invalid input is rejected as a whole. */
export async function saveSettings(
  input: SettingsInput,
  now = Date.now(),
): Promise<SaveSettingsResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    };
  }
  await db.settings.put({ id: 'current', value: parsed.data, updatedAt: now });
  return { ok: true, settings: parsed.data };
}

export async function resetSettings(now = Date.now()): Promise<Settings> {
  const settings = settingsSchema.parse({});
  await db.settings.put({ id: 'current', value: settings, updatedAt: now });
  return settings;
}
