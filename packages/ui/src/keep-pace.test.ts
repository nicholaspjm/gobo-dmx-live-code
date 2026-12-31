import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

let open: number;
let show: (state: 'visible' | 'hidden') => void;
let keepPace: (on: boolean) => void;

beforeEach(async () => {
  vi.resetModules();
  open = 0;
  const heard: Array<() => void> = [];
  const doc = { visibilityState: 'visible', addEventListener: (_: string, fn: () => void) => { heard.push(fn); } };
  show = (state) => {
    doc.visibilityState = state;
    for (const fn of heard) fn();
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('AudioContext', class {
    constructor() { open++; }
    async resume(): Promise<void> { /* running */ }
    async close(): Promise<void> { open--; }
  });
  ({ keepPace } = await import('./keep-pace.js'));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('keeping the rate up in a hidden tab', () => {
  it('opens nothing while the page is in view', () => {
    keepPace(true);
    expect(open).toBe(0);
  });

  it('holds one output while hidden with lights to send to, and lets it go after', () => {
    keepPace(true);
    show('hidden'); show('hidden');
    expect(open).toBe(1);
    show('visible');
    expect(open).toBe(0);
  });

  it('opens nothing for a page that sends nowhere', () => {
    show('hidden');
    keepPace(false);
    expect(open).toBe(0);
  });

  it('lets go when the scene stops while hidden, and picks up when one starts', () => {
    keepPace(true); show('hidden'); keepPace(false);
    expect(open).toBe(0);
    keepPace(true);
    expect(open).toBe(1);
  });

  it('carries on where there is no audio', () => {
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('NotSupportedError'); } });
    keepPace(true);
    expect(() => { show('hidden'); show('visible'); show('hidden'); }).not.toThrow();
  });
});
