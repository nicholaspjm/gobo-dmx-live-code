import { describe, it, expect } from 'vitest';

import { SendPacer } from './send-pacer.js';

/** Frames a second over a minute of ticks spaced by `gap`. */
function rate(hz: number, gap: (i: number) => number): number {
  const pacer = new SendPacer();
  let now = 5000;
  let sent = 0;
  const end = now + 60_000;
  for (let i = 0; now < end; i++) {
    if (pacer.ready(now, hz)) sent++;
    now += gap(i);
  }
  return sent / 60;
}

describe('the send rate', () => {
  for (const hz of [25, 30, 40, 44]) {
    it(`sends ${hz} frames a second on a 16 ms clock`, () => {
      expect(rate(hz, () => 16)).toBeCloseTo(hz, 0);
    });
    it(`sends ${hz} frames a second when the clock is uneven`, () => {
      expect(rate(hz, (i) => [13, 19, 16, 15, 17][i % 5])).toBeCloseTo(hz, 0);
    });
  }

  it('sends one frame after a stall, not the backlog', () => {
    const pacer = new SendPacer();
    pacer.ready(0, 40);
    const sent = [2000, 2001, 2002, 2010, 2024].map((t) => pacer.ready(t, 40));
    expect(sent).toEqual([true, false, false, false, false]);
    expect(pacer.ready(2025, 40)).toBe(true);
  });

  it('takes a new rate from the next frame', () => {
    const pacer = new SendPacer();
    pacer.ready(0, 25);
    expect(pacer.ready(40, 44)).toBe(true);
    expect(pacer.ready(60, 44)).toBe(false);
    expect(pacer.ready(63, 44)).toBe(true);
  });
});
