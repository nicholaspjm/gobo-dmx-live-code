import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

let locks: Array<{ released: boolean; release(): Promise<void> }>;
let show: (state: 'visible' | 'hidden') => void;
let keepAwake: (on: boolean) => void;
let request: ReturnType<typeof vi.fn>;
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.resetModules();
  locks = [];
  const heard: Array<() => void> = [];
  const doc = { visibilityState: 'visible', addEventListener: (_: string, fn: () => void) => { heard.push(fn); } };
  show = (state) => {
    doc.visibilityState = state;
    // What a browser does: hiding the tab takes the lock away.
    if (state === 'hidden') for (const l of locks) l.released = true;
    for (const fn of heard) fn();
  };
  request = vi.fn(async () => {
    const lock = { released: false, async release() { lock.released = true; } };
    locks.push(lock);
    return lock;
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { wakeLock: { request } });
  ({ keepAwake } = await import('./wake-lock.js'));
});
afterEach(() => { vi.unstubAllGlobals(); });

const held = (): number => locks.filter((l) => !l.released).length;

describe('keeping the screen on', () => {
  it('holds one lock while a scene runs and lets it go on stop', async () => {
    keepAwake(true); keepAwake(true); await settle(); keepAwake(true); await settle();
    expect([request.mock.calls.length, held()]).toEqual([1, 1]);
    keepAwake(false); await settle();
    expect(held()).toBe(0);
  });

  it('asks again when the tab comes back, but not once stopped', async () => {
    keepAwake(true); await settle();
    show('hidden'); await settle();
    expect(held()).toBe(0);
    show('visible'); await settle();
    expect(held()).toBe(1);
    keepAwake(false); await settle();
    show('hidden'); show('visible'); await settle();
    expect(held()).toBe(0);
  });

  it('does not keep a lock that arrives after stop', async () => {
    keepAwake(true); keepAwake(false); await settle();
    expect([locks.length, held()]).toEqual([1, 0]);
  });

  it('says nothing where the browser has no lock or refuses it', async () => {
    request.mockRejectedValue(new Error('NotAllowedError'));
    keepAwake(true); await settle(); keepAwake(false);
    vi.stubGlobal('navigator', {});
    keepAwake(true); await settle();
    expect(held()).toBe(0);
  });
});
