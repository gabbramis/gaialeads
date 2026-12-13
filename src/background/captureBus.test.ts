import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Capture } from '@/messaging/protocol';
import { CaptureBus } from './captureBus';

function search(query: string, n = 1): Capture {
  return {
    operation: 'search',
    ok: true,
    status: 200,
    hints: { query },
    capturedAt: 0,
    data: {
      users: Array.from({ length: n }, (_, i) => ({
        pk: `${i + 1}`,
        username: `fake_user_${i + 1}`,
        fullName: 'Ficticio',
        isVerified: false,
        socialContext: null,
        position: i,
      })),
    },
  };
}

const isQuery = (q: string) => (c: Capture) => c.operation === 'search' && c.hints.query === q;

describe('CaptureBus', () => {
  afterEach(() => vi.useRealTimers());

  it('resolves a waiter when a matching capture arrives', async () => {
    const bus = new CaptureBus();
    const mark = bus.mark();
    const pending = bus.waitFor(isQuery('peluqueria'), 1_000, mark);
    bus.push(search('pelu'));
    bus.push(search('peluqueria', 3));
    const got = await pending;
    expect(got?.hints.query).toBe('peluqueria');
  });

  it('ignores captures pushed before the mark', async () => {
    vi.useFakeTimers();
    const bus = new CaptureBus();
    bus.push(search('peluqueria'));
    const pending = bus.waitFor(isQuery('peluqueria'), 500, bus.mark());
    vi.advanceTimersByTime(600);
    expect(await pending).toBeNull();
  });

  it('returns an already buffered capture after the mark', async () => {
    const bus = new CaptureBus();
    const mark = bus.mark();
    bus.push(search('barberia'));
    expect((await bus.waitFor(isQuery('barberia'), 10, mark))?.hints.query).toBe('barberia');
  });

  it('latest() picks the most recent match', () => {
    const bus = new CaptureBus();
    const mark = bus.mark();
    bus.push(search('a', 1));
    bus.push(search('a', 2));
    const latest = bus.latest(isQuery('a'), mark);
    expect(latest?.operation === 'search' && latest.data?.users.length).toBe(2);
  });

  it('reset() resolves pending waiters with null and empties the buffer', async () => {
    const bus = new CaptureBus();
    const pending = bus.waitFor(isQuery('x'), 10_000, bus.mark());
    bus.reset();
    expect(await pending).toBeNull();
    expect(bus.latest(() => true, 0)).toBeNull();
  });

  it('keeps a bounded buffer', () => {
    const bus = new CaptureBus();
    for (let i = 0; i < 120; i++) bus.push(search(`q${i}`));
    expect(bus.latest(isQuery('q0'), 0)).toBeNull();
    expect(bus.latest(isQuery('q119'), 0)).not.toBeNull();
  });
});
