/**
 * A scene costs the same hours into a set as it does at the start.
 *
 * The count of cycles only goes up while a scene runs, and patterns are asked
 * about that count every frame. At 120 BPM cycle 3333 is under two hours in.
 */

import { beforeAll, describe, expect, it } from 'vitest';

const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert };
g.document ??= inert;

type Core = typeof import('./index.js');
let core: Core;

beforeAll(async () => {
  core = await import('./index.js');
  await core.initStrudel();
}, 30_000);

/** The quickest of a few frames, which another program cannot make slower. */
function frameMs(cycle: number): number {
  let best = Infinity;
  for (let i = 0; i < 15; i++) {
    const at = cycle + 0.3 + i * 0.00831;
    const before = performance.now();
    core.tick(at);
    best = Math.min(best, performance.now() - before);
  }
  return best;
}

const SCENES = {
  'a wave along a strip': "const tape = rgbStrip(1, 150)\ntape.color([blue, magenta])\ntape.each(sine.slow(8).range(0.1, 0.9), 16)",
  'a chase with tails': "const tape = rgbStrip(1, 60)\ntape.color(cyan)\ntape.each('1 - - - - - - -'.fadeOut(1))",
  'a clipped rhythm': "const tape = rgbStrip(1, 60)\ntape.color(cyan)\ntape.each('1 1 1 - 1'.clip(0.4))",
};

describe('a long set', () => {
  it.each(Object.entries(SCENES))('%s takes no longer hours in', (_name, code) => {
    core.clearDefs();
    expect(core.evalCode(code).error).toBeUndefined();
    frameMs(1);
    const start = frameMs(2);
    for (const cycle of [500, 2000, 3333, 5000, 9999, 20000, 50000]) {
      expect(frameMs(cycle), `cycle ${cycle}, against ${start.toFixed(2)} ms at the start`).toBeLessThan(start * 8 + 1);
    }
  });

  it('plays the same steps hours in', () => {
    core.clearDefs();
    expect(core.evalCode("ch(1, '1 0.5 0.2'.fadeOut(1))\nch(2, '1 - 1'.clip(0.5))\nch(3, '<1 0.5>*3')\nch(4, sine)").error).toBeUndefined();
    const levels = (cycle: number): number[][] => Array.from({ length: 24 }, (_, i) => {
      core.tick(cycle + i / 24 + 0.001);
      return [...core.getUniverseBuffer(0).slice(0, 4)];
    });
    const start = levels(4);
    for (const cycle of [3334, 5000, 10000, 50000]) expect(levels(cycle)).toEqual(start);
  });
});

describe('starting a scene with a lot of pixels', () => {
  it('reads a chase once, not once for every pixel', () => {
    const strips = 'const l = []\nfor (let u = 0; u < 8; u++) l.push(rgbStrip(1, 170, u))\nconst rig = group(...l)\nrig.dim(1)\n';
    for (const chase of ["'1 - - - - - - -'.fadeOut(2)", "'<red blue>*2'.fadeOut(2)"]) {
      const t = performance.now();
      const r = core.evalCode(`${strips}rig.each(${chase}, 2)`);
      expect(r.error).toBeUndefined();
      expect(performance.now() - t, chase).toBeLessThan(400);
    }
  });
});

describe('a fade that many lights ask at once', () => {
  // The first lights to ask in a frame are answered one by one and the rest
  // from a shared reading. Set up forwards and then backwards, each light is
  // answered both ways.
  const levels = (pattern: string, order: number[], cycle: number): number[] => {
    core.clearDefs();
    const lines = order.map((i) => `ch(${i + 1}, p.late(${i} / 24))`);
    const r = core.evalCode(`const p = ${pattern}\n${lines.join('\n')}`);
    expect(r.error, pattern).toBeUndefined();
    return Array.from({ length: 16 }, (_, i) => {
      core.tick(cycle + i / 16 + 0.003);
      return [...core.getUniverseBuffer(0).slice(0, order.length)];
    }).flat();
  };
  const forwards = Array.from({ length: 64 }, (_, i) => i);
  const backwards = [...forwards].reverse();

  it.each([
    "'1 - - - - - - -'.fadeOut(2)",
    "'1 0.5 - <0.2 1>'.fadeIn(0.5).fadeOut(3)",
    "'1*4 - [0.7, 0.3]'.settle(0.5, 0.2)",
    "'1(3,8)'.adsr('0.1:0.2:0.4:0.6')",
    "'1 1 1 - 1'.clip(0.4).fadeOut(1)",
    "'1 - 1'.linger(0.25).fadeOut(1)",
    "'1 0.5'.mask('- 1 1').settle(0.5, 0.2)",
    "'1 - 0.5'.fadeOut('<0.5 2>')",
    "stack('1 -', '- 0.5').fadeOut(1)",
    'sine.fadeOut(1)',
    "stack(sine, '1 - -').fadeOut(1)",
  ])('%s is the same either way', (pattern) => {
    for (const cycle of [0, 7, 1000]) {
      expect(levels(pattern, backwards, cycle)).toEqual(levels(pattern, forwards, cycle));
    }
  });
});
