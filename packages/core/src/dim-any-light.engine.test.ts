/**
 * .dim() on a light with no dimmer channel, hue(), x as a step, and the colour
 * names a scene may take for itself.
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';

const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert };
g.document ??= inert;

let core: typeof import('./index.js');

beforeAll(async () => {
  for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => {});
  core = await import('./index.js');
  await core.initStrudel();
}, 30_000);

beforeEach(() => {
  core.clearDefs();
  core.resetCues();
  core.resetControls();
  core.setBPM(120);
});

function run(code: string): { warning?: string | null } {
  const r = core.evalCode(code);
  if (!r.success) throw new Error(r.error);
  return r;
}

const errorOf = (code: string): string => core.evalCode(code).error ?? '';

/** The first `n` channels at a cycle position, after running a scene. */
function frame(code: string, n: number, t = 0.1): number[] {
  run(code);
  core.tick(t);
  expect(core.getQueryFailures()).toEqual([]);
  return [...core.getUniverseBuffer(0).slice(0, n)];
}

describe('.dim() on a light with no dimmer', () => {
  it('scales the colour, whichever comes first', () => {
    for (const code of [
      "p.color(red)\np.dim(0.5)", "p.dim(0.5)\np.color(red)",
      "p.color(red).dim(0.5)", "p.dim(0.5).color(red)",
      "p.color('red').dim('0.5')", "p.dim('0.5').color('red')",
    ]) {
      expect(frame(`const p = fixture(1, 'rgb')\n${code}`, 3), code).toEqual([128, 0, 0]);
    }
  });

  it('does it on strips, groups and the pixels of a fixture', () => {
    expect(frame("rgbStrip(1, 2).dim(0.5).color(red)", 6)).toEqual([128, 0, 0, 128, 0, 0]);
    expect(frame("rgbwStrip(1, 1).dim(0.5).color(1, 0, 0, 1)", 4)).toEqual([128, 0, 0, 128]);
    expect(frame("monoStrip(1, 3).dim(0.5)", 3)).toEqual([128, 128, 128]);
    expect(frame("const r = group(fixture(1, 'rgb'), fixture(4, 'dim-rgb'), rgbStrip(8, 1))\nr.color(blue)\nr.dim(0.5)", 10))
      .toEqual([0, 0, 128, 128, 0, 0, 255, 0, 0, 128]);
  });

  it('dims the pixels of a fixture that also has a dimmer, and brings that up', () => {
    const def = `defineFixture('bar', { name: 'Bar', manufacturer: 'Test', type: 'generic', channelCount: 7, channels: [
      { offset: 0, name: 'dim', type: 'intensity' }, { offset: 1, name: 'pixels', type: 'strip', pixelCount: 2, pixelLayout: 'rgb' } ] })
      const b = fixture(1, 'bar')\n`;
    expect(frame(`${def}b.pixels.dim(0.5)`, 7)).toEqual([255, 128, 128, 128, 128, 128, 128]);
    expect(frame(`${def}b.color(red).dim(0.5)`, 4)).toEqual([128, 255, 0, 0]);
  });

  it('takes a pattern over a pattern', () => {
    const code = "const p = fixture(1, 'rgb')\np.dim('1 - 0.5 -').color('<red blue>')";
    expect(frame(code, 3, 0.1)).toEqual([255, 0, 0]);
    expect(frame(code, 3, 0.3)).toEqual([0, 0, 0]);
    expect(frame(code, 3, 0.6)).toEqual([128, 0, 0]);
    expect(frame(code, 3, 1.6)).toEqual([0, 0, 128]);
  });

  it('is white on a light nothing coloured, and says so', () => {
    expect(run("fixture(1, 'rgbw').dim(0.5)").warning).toContain('the scene never gives it a colour');
    core.tick(0.1);
    expect([...core.getUniverseBuffer(0).slice(0, 4)]).toEqual([128, 128, 128, 0]);
  });

  it('is full with no value and dark at zero', () => {
    expect(frame("fixture(1, 'rgb').color(red).dim()", 3)).toEqual([255, 0, 0]);
    expect(frame("fixture(1, 'rgb').dim(0).color(red)", 3)).toEqual([0, 0, 0]);
  });

  it('stays under a level from .each(), and a chase', () => {
    expect(frame("const s = rgbStrip(1, 2)\ns.color(red)\ns.each('0.5')\ns.dim(0.5)", 3)).toEqual([64, 0, 0]);
    run("const s = rgbStrip(1, 8)\ns.dim(0.5)\ns.chase(red)");
    core.tick(0.4);
    const reds = [...core.getUniverseBuffer(0).slice(0, 24)];
    expect(Math.max(...reds)).toBeGreaterThan(50);
    expect(Math.max(...reds)).toBeLessThanOrEqual(128);
  });

  it('is opened again by .full() and .mono(), as a dimmer channel is', () => {
    expect(frame("fixture(1, 'rgb').dim(0.2).full()", 3)).toEqual([255, 255, 255]);
    expect(frame("rgbStrip(1, 1).dim(0.2).mono(0.5)", 3)).toEqual([128, 128, 128]);
    expect(frame("fixture(1, 'rgb').mono(0.5).dim(0.5)", 3)).toEqual([64, 64, 64]);
  });

  it('is under the grand master too', () => {
    expect(frame("fixture(1, 'rgb').color(red).dim(0.5)\nall(mul(0.5))", 3)).toEqual([64, 0, 0]);
  });

  it('takes its last value and says it was set twice', () => {
    const r = run("const p = fixture(1, 'rgb')\np.color(red)\np.dim(0.2)\np.dim(0.5)");
    expect(r.warning ?? '').toMatch(/rgb/);
    expect(r.warning ?? '').not.toContain('100000');
    core.tick(0.1);
    expect(core.getUniverseBuffer(0)[0]).toBe(128);
  });

  it('belongs to its look', () => {
    const looks = "const p = fixture(1, 'rgb')\nverse: { p.color(red); p.dim(0.5) }\nchorus: { p.color(blue) }\n";
    run(`${looks}cue(verse, chorus)`);
    core.tick(0.1);
    core.selectCue('verse');
    run(`${looks}cue(verse, chorus)`);
    core.tick(0.1);
    expect([...core.getUniverseBuffer(0).slice(0, 3)]).toEqual([128, 0, 0]);
    core.selectCue('chorus');
    run(`${looks}cue(verse, chorus)`);
    core.tick(0.2);
    expect([...core.getUniverseBuffer(0).slice(0, 3)]).toEqual([0, 0, 255]);
    expect(frame(`${looks}cue(verse, chorus, '<verse chorus>')`, 3, 0.1)).toEqual([128, 0, 0]);
    expect(frame(`${looks}cue(verse, chorus, '<verse chorus>')`, 3, 1.1)).toEqual([0, 0, 255]);
  });

  it('is gone with a run that fails', () => {
    run("fixture(1, 'rgb').color(red)");
    expect(errorOf("const p = fixture(1, 'rgb')\np.dim(0.2)\np.nope(1)")).toContain('nope');
    core.tick(0.1);
    expect(core.getUniverseBuffer(0)[0]).toBe(255);
    run("fixture(1, 'rgb').color(red)");
    core.tick(0.1);
    expect(core.getUniverseBuffer(0)[0]).toBe(255);
  });

  it('puts nothing on a universe of its own', () => {
    run("rgbStrip(1, 4).color(red).dim(0.5)");
    core.tick(0.1);
    expect(core.getActiveUniverses?.() ?? [0]).toEqual([0]);
  });

  it('names a step that is not a level', () => {
    run("fixture(1, 'rgb').color(red).dim('1 on')");
    core.tick(0.6);
    expect(core.getQueryFailures()[0]?.message).toContain('"on" in a pattern is not a level');
    expect(errorOf('rgbStrip(1, 4).chase(red).dim(0.5)')).toContain('strip.dim(0.5).chase(red)');
  });

  it('dims a screen', () => {
    run('screen().dim(0.5).color(red)');
    core.tick(0.1);
    expect([...core.getUniverseBuffer(core.SCREEN_UNIVERSE).slice(0, 3)]).toEqual([128, 0, 0]);
  });

  it('works on a light that calls its dimmer something else', () => {
    const def = `defineFixture('odd', { name: 'Odd', manufacturer: 'Test', type: 'generic', channelCount: 4, channels: [
      { offset: 0, name: 'dimmer', type: 'intensity' }, { offset: 1, name: 'red', type: 'color' },
      { offset: 2, name: 'green', type: 'color' }, { offset: 3, name: 'blue', type: 'color' } ] })\n`;
    expect(frame(`${def}fixture(1, 'odd').color(red).dim(0.5)`, 4)).toEqual([128, 255, 0, 0]);
  });
});

describe('hue()', () => {
  it('is a place on the colour wheel', () => {
    const at = (n: string): number[] => frame(`fixture(1, 'rgb').color(hue(${n}))`, 3);
    expect(at('0')).toEqual([255, 0, 0]);
    expect(at('1/3')).toEqual([0, 255, 0]);
    expect(at('2/3')).toEqual([0, 0, 255]);
    expect(at('1')).toEqual([255, 0, 0]);
    expect(at('0.5')).toEqual([0, 255, 255]);
    expect(at("'0.5'")).toEqual([0, 255, 255]);
    expect(at('-1/3')).toEqual([0, 0, 255]);
  });

  it('goes round with a pattern, on every kind of light', () => {
    expect(frame("fixture(1, 'rgb').color(hue(saw))", 3, 0.5)).toEqual([0, 255, 255]);
    expect(frame("fixture(1, 'rgb').color(hue('0 0.5'))", 3, 0.6)).toEqual([0, 255, 255]);
    expect(frame("rgbStrip(1, 2).fill(hue(saw))", 6, 0.5)).toEqual([0, 255, 255, 0, 255, 255]);
    expect(frame("const s = rgbStrip(1, 2)\ns.each(hue(saw), 1)", 6, 0.25)[0]).toBeGreaterThan(0);
    expect(frame("group(fixture(1, 'rgb'), fixture(4, 'rgb')).color(hue(saw)).dim(0.5)", 6, 0.5)).toEqual([0, 128, 128, 0, 128, 128]);
    expect(frame("fixture(1, 'rgb').color(mix(hue(0), hue(2/3), 0.5))", 3)).toEqual([128, 0, 128]);
    expect(frame("fixture(1, 'rgb').color(hue(slider('h', 0.5)))", 3)).toEqual([0, 255, 255]);
  });

  it('says how it is used when it is handed something else', () => {
    expect(errorOf("fixture(1, 'rgb').color(hue(120))")).toContain('hue(120 / 360)');
    expect(errorOf("fixture(1, 'rgb').color(hue())")).toContain('hue(saw.slow(8))');
    expect(errorOf("fixture(1, 'rgb').color(hue(red))")).toContain('hue(saw.slow(8))');
    expect(errorOf("fixture(1, 'rgb').hue(0.5)")).toContain('.color(hue(saw.slow(8)))');
  });

  it('can be the name of something in a scene', () => {
    expect(frame("const hue = 0.5\nfixture(1, 'rgb').red(hue)", 1)).toEqual([128]);
  });
});

describe('x in a step pattern', () => {
  const over = (code: string): number[] => {
    run(code);
    return [0.1, 0.3, 0.6, 0.8].map((t) => { core.tick(t); return core.getUniverseBuffer(0)[0]; });
  };

  it('is on, wherever a level is taken', () => {
    const w = "const w = fixture(1, 'dim')\n";
    for (const line of [
      "w.dim('x - x -')", "w.dim(mini('x ~ x ~'))", "w.dim('X - X -')", "w.dim('[x -]*2')", "w.dim(m('x - x -'))", "ch(1, 'x - x -')",
      "group(w).each('x - x -', 0)", "w.dim(stack('x - x -'))", "w.dim(cat('x - x -'))", "w.dim('1'.struct('x - x -'))",
    ]) expect(over(w + line), line).toEqual([255, 0, 255, 0]);
    expect(over(`${w}w.dim('x - 0.5 -')`)).toEqual([255, 0, 128, 0]);
    expect(over(`${w}w.dim('x - x -'.mul(0.5))`)).toEqual([128, 0, 128, 0]);
    expect(over(`${w}w.dim('x - - -'.fadeOut(4))`)[1]).toBeGreaterThan(0);
    expect(over("fixture(1, 'rgb').color('x - x -')")).toEqual([255, 0, 255, 0]);
  });

  it('is still a name where there are others', () => {
    expect(over("fixture(1, 'dim').dim('<x y>'.pick({ x: '1 - 1 -', y: 0 }))")).toEqual([255, 0, 255, 0]);
    expect(over("const w = fixture(1, 'dim')\nx: { w.dim(1) }\ny: { w.dim(0.5) }\ncue(x, y, 'x y')")).toEqual([255, 255, 128, 128]);
  });
});

describe('more colour names', () => {
  it('are words in quotes and names without', () => {
    expect(frame("fixture(1, 'rgb').color('violet')", 3)).toEqual(frame("fixture(1, 'rgb').color(violet)", 3));
    expect(frame("fixture(1, 'rgb').color('<teal gold>')", 3, 1.1)).toEqual(frame("fixture(1, 'rgb').color(gold)", 3));
    expect(frame("rgbStrip(1, 2).fill(rose, sky)", 3)).toEqual([255, 0, 89]);
  });

  it('are free for a scene to use as names of its own', () => {
    expect(frame("const gold = fixture(1, 'dim')\nconst teal = 0.5\ngold.dim(teal)", 1)).toEqual([128]);
  });

  it('leave the short forms of the eleven as they were', () => {
    expect(frame("fixture(1, 'rgb').color('g')", 3)).toEqual([0, 255, 0]);
    expect(errorOf("fixture(1, 'rgb').color('go')")).toContain('is not a colour');
    expect(errorOf("fixture(1, 'rgb').color('puce')")).toContain('teal');
  });
});
