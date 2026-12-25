import { describe, it, expect } from 'vitest';
import { createHeartbeat, MISSED_PINGS } from './heartbeat.js';

function client() {
  const c = { pings: 0, gone: false, ping: () => { c.pings++; }, terminate: () => { c.gone = true; } };
  return c;
}

describe('heartbeat', () => {
  it('cuts off a client that leaves its pings unanswered', () => {
    const silent = client();
    const heart = createHeartbeat(() => [silent]);
    for (let i = 0; i < MISSED_PINGS; i++) heart.beat();
    expect(silent).toMatchObject({ pings: MISSED_PINGS, gone: false });
    heart.beat();
    expect(silent).toMatchObject({ pings: MISSED_PINGS, gone: true });
  });

  it('keeps one that answers, however late in the interval', () => {
    const slow = client();
    const heart = createHeartbeat(() => [slow]);
    for (let i = 0; i < 20; i++) {
      heart.beat();
      if (i % MISSED_PINGS === 1) heart.alive(slow);
    }
    expect(slow.gone).toBe(false);
  });
});
