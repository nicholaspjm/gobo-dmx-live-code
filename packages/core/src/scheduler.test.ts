/** The clock: tempo to cycles, and what it survives. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

class FakeWorker {
  static last: FakeWorker;
  onmessage: (() => void) | null = null;
  constructor() { FakeWorker.last = this; }
  postMessage(): void {}
  terminate(): void {}
}
type Sched = typeof import('./scheduler.js');
let s: Sched;
let now = 0;
const tickAfter = (ms: number): void => { now += ms; FakeWorker.last.onmessage?.(); };

beforeEach(async () => {
  vi.resetModules();
  now = 1000;
  vi.stubGlobal('Worker', FakeWorker);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  s = await import('./scheduler.js');
});
afterEach(() => { s.stop(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the clock', () => {
  it('runs four beats to a cycle: 120 bpm is half a cycle a second', () => {
    s.setBPM(120); s.start();
    for (let i = 0; i < 50; i++) tickAfter(20);
    expect(s.getCyclePos()).toBeCloseTo(0.5, 6);
  });
  it('is right however uneven the ticks are', () => {
    s.setBPM(120); s.start();
    for (const ms of [3, 90, 17, 40, 50]) tickAfter(ms);
    expect(s.getCyclePos()).toBeCloseTo(0.1, 6);
  });
  it('does not jump after the machine sleeps', () => {
    s.setBPM(120); s.start();
    tickAfter(3_600_000);
    expect(s.getCyclePos()).toBeLessThanOrEqual(0.05);
  });
  it('ignores a tempo that is not a number', () => {
    s.setBPM(140); s.setBPM(NaN);
    expect(s.getBPM()).toBe(140);
  });
  it('keeps ticking the others when one callback throws', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: number[] = [];
    s.onTick(() => { throw new Error('boom'); });
    s.onTick((c) => { seen.push(c); });
    s.start(); tickAfter(16); tickAfter(16);
    expect(seen).toHaveLength(2);
    expect(err).toHaveBeenCalledTimes(1);
  });
  it('resync puts the count back and keeps the tempo', () => {
    s.setBPM(90); s.start(); tickAfter(50); s.resetPhase();
    expect(s.getCyclePos()).toBe(0);
    expect(s.getBPM()).toBe(90);
    expect(s.isRunning()).toBe(true);
  });
});
