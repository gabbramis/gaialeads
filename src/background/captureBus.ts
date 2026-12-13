import type { Capture } from '@/messaging/protocol';

type Filter = (capture: Capture) => boolean;

interface Entry {
  seq: number;
  capture: Capture;
}

interface Waiter {
  since: number;
  filter: Filter;
  resolve: (capture: Capture | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

const BUFFER_SIZE = 50;

/**
 * In-memory buffer of normalized captures from the managed tab, so the runner can wait for "the
 * response to what I just did". Only normalized captures pass through here, never raw payloads.
 */
export class CaptureBus {
  private seq = 0;
  private buffer: Entry[] = [];
  private waiters = new Set<Waiter>();

  /** Sequence marker: later waits only consider captures pushed after this call. */
  mark(): number {
    return this.seq;
  }

  push(capture: Capture): void {
    this.seq++;
    this.buffer.push({ seq: this.seq, capture });
    if (this.buffer.length > BUFFER_SIZE) this.buffer.shift();
    for (const w of [...this.waiters]) {
      if (w.filter(capture)) this.settle(w, capture);
    }
  }

  /** Latest buffered capture after `since` that matches. */
  latest(filter: Filter, since: number): Capture | null {
    for (let i = this.buffer.length - 1; i >= 0; i--) {
      const e = this.buffer[i];
      if (e && e.seq > since && filter(e.capture)) return e.capture;
    }
    return null;
  }

  /** Resolves with the first matching capture after `since` (already buffered or future), or null. */
  waitFor(filter: Filter, timeoutMs: number, since: number): Promise<Capture | null> {
    const existing = this.latest(filter, since);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve) => {
      const waiter: Waiter = {
        since,
        filter,
        resolve,
        timer: setTimeout(() => this.settle(waiter, null), timeoutMs),
      };
      this.waiters.add(waiter);
    });
  }

  /** Drops the buffer and resolves every pending wait with null. */
  reset(): void {
    this.buffer = [];
    for (const w of [...this.waiters]) this.settle(w, null);
  }

  private settle(w: Waiter, capture: Capture | null): void {
    if (!this.waiters.delete(w)) return;
    clearTimeout(w.timer);
    w.resolve(capture);
  }
}
