/** The clock: tempo to cycles, and what it survives. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

class FakeWorker {
  static last: FakeWorker;
  static urls: string[] = [];
  onmessage: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string) { FakeWorker.last = this; FakeWorker.urls.push(String(url)); }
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
  FakeWorker.urls = [];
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
  it('stays on the beat through a stall', () => {
    s.setBPM(120); s.start();
    for (let i = 0; i < 4; i++) { tickAfter(16); tickAfter(500); }
    expect(s.getCyclePos()).toBeCloseTo(4 * 0.516 / 2, 6);
  });
  it('evaluates the scene once after a stall, however many ticks queued up', () => {
    const seen: number[] = [];
    s.onTick((c) => { seen.push(c); });
    s.start(); tickAfter(500);
    for (let i = 0; i < 30; i++) tickAfter(0.1);
    expect(seen).toHaveLength(1);
    tickAfter(13);
    expect(seen).toHaveLength(2);
    expect(s.getCyclePos()).toBeCloseTo(0.516 / 2, 6);
  });
  it('fetches nothing to start, on the first run or any later one', () => {
    s.start(); s.stop(); s.start();
    expect(FakeWorker.urls).toHaveLength(2);
    for (const url of FakeWorker.urls) expect(url).toMatch(/^blob:/);
  });
  it('keeps time without the worker when the worker will not start', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const seen: number[] = [];
    s.onTick((c) => { seen.push(c); });
    s.start();
    FakeWorker.last.onerror?.();
    now += 16; vi.advanceTimersByTime(16);
    expect(seen).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
    s.stop();
    now += 160; vi.advanceTimersByTime(160);
    expect(seen).toHaveLength(1);
    expect(s.isRunning()).toBe(false);
    vi.useRealTimers();
  });
});

describe('the worker itself', () => {
  it('ticks between start and stop', async () => {
    vi.useFakeTimers();
    const { CLOCK_SOURCE } = await import('./clockWorker.js');
    const posted: unknown[] = [];
    const self = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: unknown) => posted.push(m) };
    new Function('self', CLOCK_SOURCE)(self);
    self.onmessage?.({ data: { type: 'start', intervalMs: 16 } });
    vi.advanceTimersByTime(48);
    self.onmessage?.({ data: { type: 'stop' } });
    vi.advanceTimersByTime(48);
    expect(posted).toEqual(['tick', 'tick', 'tick']);
    vi.useRealTimers();
  });
});
