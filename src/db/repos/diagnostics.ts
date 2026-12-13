import type { CaptureOperation } from '@/core/types';
import { db } from '../index';
import type { OpStatsRecord } from '../schema';
import { pruneParseErrors } from './events';

function emptyStats(operation: CaptureOperation): OpStatsRecord {
  return {
    operation,
    lastCapturedAt: null,
    lastSuccessAt: null,
    successes: 0,
    parseFailures: 0,
    httpErrors: 0,
    lastMissingPaths: [],
    lastFailureAt: null,
  };
}

export type CaptureOutcome =
  | { kind: 'success'; missingPaths?: string[] }
  | { kind: 'parseFailure'; missingPaths: string[] }
  | { kind: 'httpError' };

/** Updates per-operation diagnostics. Stores missing field paths only, never payload content. */
export async function recordCaptureOutcome(
  operation: CaptureOperation,
  outcome: CaptureOutcome,
  now: number,
): Promise<void> {
  await db.transaction('rw', db.opStats, db.parseErrors, async () => {
    const s = (await db.opStats.get(operation)) ?? emptyStats(operation);
    s.lastCapturedAt = now;
    if (outcome.kind === 'success') {
      s.successes++;
      s.lastSuccessAt = now;
      // Soft misses: optional fields absent from an otherwise usable response.
      if (outcome.missingPaths?.length) s.lastMissingPaths = outcome.missingPaths.slice(0, 20);
    } else if (outcome.kind === 'parseFailure') {
      s.parseFailures++;
      s.lastFailureAt = now;
      s.lastMissingPaths = outcome.missingPaths.slice(0, 20);
      await db.parseErrors.add({ ts: now, operation, missingPaths: s.lastMissingPaths });
    } else {
      s.httpErrors++;
      s.lastFailureAt = now;
    }
    await db.opStats.put(s);
  });
  if (outcome.kind === 'parseFailure') await pruneParseErrors();
}
