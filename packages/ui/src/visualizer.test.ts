/** The strip of 512 bars: it draws when something changed, and only then. */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COLORS } from './theme.js';

let frame: ((now: number) => void) | null = null;
let resized: () => void = () => {};
let restored: () => void = () => {};
let draws = 0;
let now = 0;
const bars: Array<[number, number]> = [];
const box = { width: 1024, height: 40 };

const canvas = {
  width: 0,
  height: 0,
  getBoundingClientRect: () => box,
  addEventListener: (type: string, f: () => void) => { if (type === 'contextrestored') restored = f; },
  getContext: () => ({
    fillStyle: '',
    fillText() {},
    fillRect(x: number, _y: number, w: number, h: number) {
      if (w === canvas.width) { draws += 1; bars.length = 0; } else bars.push([x, h]);
    },
  }),
};

vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => { frame = f; return 1; });
vi.stubGlobal('devicePixelRatio', 1);
vi.stubGlobal('ResizeObserver', class {
  constructor(f: () => void) { resized = f; }
  observe(): void {}
});

const strip = await import('./visualizer.js');

/** Run the loop for `n` frames and say how many of them drew. */
function drawnIn(n: number): number {
  const before = draws;
  for (let i = 0; i < n; i++) { now += 40; frame?.(now); }
  return draws - before;
}

beforeEach(() => {
  box.width = 1024;
  strip.initVisualizer(canvas as unknown as HTMLCanvasElement);
  strip.updateVisualizer([]);
  drawnIn(60);
});

describe('the channel strip', () => {
  it('draws once and then rests while nothing changes', () => {
    resized();
    expect(drawnIn(50)).toBe(1);
  });

  it('draws a level on its way, reaches it, and rests again', () => {
    strip.updateVisualizer([255]);
    expect(drawnIn(3)).toBe(3);
    drawnIn(60);
    expect(bars[0]).toEqual([0, 36]);
    expect(drawnIn(20)).toBe(0);
    strip.updateVisualizer([254]);
    expect(drawnIn(1)).toBe(1);
  });

  it('draws again after a resize, a new theme or a lost picture', () => {
    expect(drawnIn(5)).toBe(0);
    resized();
    expect(drawnIn(5)).toBe(1);
    const was = COLORS.accent;
    (COLORS as { accent: string }).accent = '#123456';
    expect(drawnIn(5)).toBe(1);
    (COLORS as { accent: string }).accent = was;
    expect(drawnIn(5)).toBe(1);
    restored();
    expect(drawnIn(5)).toBe(1);
  });

  it('does nothing while it is hidden, and is right when it comes back', () => {
    box.width = 0;
    resized();
    strip.updateVisualizer([255]);
    expect(drawnIn(5)).toBe(0);
    box.width = 1024;
    resized();
    expect(drawnIn(1)).toBe(1);
    expect(bars[0]).toEqual([0, 36]);
  });
});
