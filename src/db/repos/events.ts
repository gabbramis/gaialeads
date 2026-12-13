import { db } from '../index';
import type { EventLevel, EventRecord } from '../schema';

const MAX_EVENTS = 5000;
const MAX_PARSE_ERRORS = 1000;

export async function logEvent(
  level: EventLevel,
  code: string,
  message: string,
  data?: EventRecord['data'],
  ts = Date.now(),
): Promise<void> {
  const record: EventRecord = data
    ? { ts, level, code, message, data }
    : { ts, level, code, message };
  await db.events.add(record);
  const count = await db.events.count();
  if (count > MAX_EVENTS) {
    const excess = await db.events
      .orderBy('ts')
      .limit(count - MAX_EVENTS)
      .primaryKeys();
    await db.events.bulkDelete(excess);
  }
}

export async function pruneParseErrors(): Promise<void> {
  const count = await db.parseErrors.count();
  if (count > MAX_PARSE_ERRORS) {
    const excess = await db.parseErrors
      .orderBy('ts')
      .limit(count - MAX_PARSE_ERRORS)
      .primaryKeys();
    await db.parseErrors.bulkDelete(excess);
  }
}
