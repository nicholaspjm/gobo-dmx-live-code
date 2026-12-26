/**
 * Scenes run through the real pattern engine.
 *
 * Every other test stubs Strudel, which pins what gobo does with a pattern but
 * not that the pattern is the one Strudel builds. These run whole scenes the
 * way the editor does, with @strudel/core and @strudel/mini loaded, and read
 * the DMX that comes out: every bundled example, and each place Strudel's
 * music vocabulary was ported to light.
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';

// The bridge client reads `window` and the screen fixtures touch `document` as
// they load. Nothing here needs either to work, only to exist.
const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert };
g.document ??= inert;

type Core = typeof import('@gobo/core');
let core: Core;

beforeAll(async () => {
  core = await import('@gobo/core');
  await core.initStrudel();
}, 30_000);

beforeEach(() => {
  core.clearDefs();
  core.setBPM(120);
});

/** Run a scene and fail the test with its error if it does not run. */
function run(code: string): void {
  const r = core.evalCode(code);
  if (!r.success) throw new Error(r.error);
}

/** Channel `ch` of universe 0 at cycle position `t`. */
function at(t: number, ch = 1): number {
  core.tick(t);
  return core.getUniverseBuffer(0)[ch - 1];
}

describe('the bundled examples', () => {
  it('every one runs clean, lights something, and no pattern fails as it plays', async () => {
    const { EXAMPLES } = await import('./examples.js');
    // The app registers the public fixture library at startup; the showcase
    // patches from it.
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = new URL('../../../fixtures/', import.meta.url);
    const library = readdirSync(dir).filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { id: string; def: Parameters<typeof core.defineFixture>[1] });
    for (const ex of EXAMPLES) {
      core.clearDefs();
      for (const f of library) core.defineFixture(f.id, f.def);
      const r = core.evalCode(ex.code);
      expect(r.success, `${ex.id}: ${r.error ?? ''}`).toBe(true);
      let lit = 0;
      for (let t = 0; t < 4; t += 0.137) {
        core.tick(t);
        for (const buf of core.getAllUniverses().values()) lit += buf.filter((v) => v > 0).length;
      }
      expect(lit, ex.id).toBeGreaterThan(0);
      expect(core.getQueryFailures(), ex.id).toEqual([]);
    }
  });
});

/** Every channel that is not constant while the scene plays, sampled over `bars`. */
function moving(bars: number): number {
  const low = new Map<string, number>();
  const high = new Map<string, number>();
  for (let t = 0; t < bars; t += 1 / 16 + 0.001) {
    core.tick(t);
    for (const [u, buf] of core.getAllUniverses()) {
      buf.forEach((v, i) => {
        const key = `${u}/${i}`;
        low.set(key, Math.min(low.get(key) ?? 255, v));
        high.set(key, Math.max(high.get(key) ?? 0, v));
      });
    }
  }
  return [...high].filter(([key, v]) => v - low.get(key)! > 40).length;
}

/** What the scene puts out over two bars, for telling two runs apart. */
function picture(): string {
  const frames: string[] = [];
  for (let t = 0.03; t < 4; t += 0.19) {
    core.tick(t);
    for (const [u, buf] of core.getAllUniverses()) frames.push(`${u}:${buf.slice(0, 80).join()}`);
  }
  return frames.join('|');
}

describe('the short scenes', () => {
  const SHORT = ['rhythm', 'colours', 'fades', 'chase', 'strip', 'grid', 'heads', 'looks', 'page', 'light-show'];

  it.each(SHORT)('%s moves, warns about nothing, and has no arrow functions', async (id) => {
    const { getExample } = await import('./examples.js');
    const ex = getExample(id)!;
    const r = core.evalCode(ex.code);
    expect(r.error ?? null).toBeNull();
    expect(r.warning ?? null).toBeNull();
    expect(moving(4)).toBeGreaterThan(0);
    expect(ex.code).not.toContain('=>');
  });

  it.each(SHORT)('%s: each commented line runs in place of the one above it and changes the light', async (id) => {
    const { getExample } = await import('./examples.js');
    const lines = getExample(id)!.code.split('\n');
    run(lines.join('\n'));
    const before = picture();
    lines.forEach((line, i) => {
      const alternate = /^\/\/ ([\w$]+(\.\w+)?\(.*)$/.exec(line);
      if (!alternate) return;
      const call = alternate[1].slice(0, alternate[1].indexOf('('));
      let live = i - 1;
      while (live >= 0 && (lines[live].startsWith('// ') || lines[live].trim() === '')) live--;
      // Same light, so it replaces that line rather than fighting it.
      expect(lines[live].split(/[.(]/)[0], line).toBe(call.split('.')[0]);
      const swapped = [...lines];
      swapped[live] = alternate[1];
      core.clearDefs();
      const r = core.evalCode(swapped.join('\n'));
      expect(r.error ?? null, line).toBeNull();
      expect(r.warning ?? null, line).toBeNull();
      expect(picture(), line).not.toBe(before);
    });
  });
});

describe('the starter scenes', () => {
  /** Load one with the public fixtures in place, as the app has them. */
  async function starter(id: string): Promise<string> {
    const { getExample } = await import('./examples.js');
    const { readFileSync } = await import('node:fs');
    const code = getExample(id)!.code;
    for (const file of new Set([...code.matchAll(/fixture\(\d+, '([\w-]+)'/g)].map((m) => m[1]))) {
      const url = new URL(`../../../fixtures/${file}.json`, import.meta.url);
      let text: string;
      try { text = readFileSync(url, 'utf8'); } catch { continue; }   // a built-in type
      const { id: name, def } = JSON.parse(text) as { id: string; def: Parameters<typeof core.defineFixture>[1] };
      core.defineFixture(name, def);
    }
    return code;
  }

  const LOOKS: Record<string, number> = {
    'one-light': 4, pars: 4, 'two-heads': 4, blinders: 4, 'pixel-bars': 4, tape: 4,
  };

  it('are the ones listed as starters', async () => {
    const { EXAMPLES } = await import('./examples.js');
    expect(EXAMPLES.filter((e) => e.kind === 'starter').map((e) => e.id).sort())
      .toEqual([...Object.keys(LOOKS), 'small-rig'].sort());
  });

  it.each(Object.keys(LOOKS))('%s: every look runs clean and is different, and every light is used', async (id) => {
    const code = await starter(id);
    expect(code).not.toContain('=>');
    core.resetCues();
    const first = core.evalCode(code);
    expect(first.error ?? null).toBeNull();
    expect(first.warning ?? null).toBeNull();
    const looks = [...core.getCues()];
    expect(looks).toHaveLength(LOOKS[id]);
    // The line at the top says which keys, so it has to be right.
    if (looks.length > 0) expect(code.slice(0, 300)).toContain(`alt+${looks.length}`);
    const seen = new Set<string>();
    const lit = new Set<number>();
    for (const look of looks.length > 0 ? looks : [null]) {
      if (look !== null) core.selectCue(look);
      expect(core.evalCode(code).warning ?? null, look ?? id).toBeNull();
      let light = 0;
      for (let t = 0.03; t < 8; t += 0.31) {
        core.tick(t);
        for (const f of core.getSimFixtures()) {
          const from = f.startChannel - 1;
          const on = core.getUniverseBuffer(0).slice(from, from + f.channelCount).some((v) => v > 0);
          if (on) { lit.add(f.startChannel); light++; }
        }
      }
      expect(light, look ?? id).toBeGreaterThan(0);
      expect(core.getQueryFailures(), look ?? id).toEqual([]);
      seen.add(picture());
    }
    expect(seen.size).toBe(Math.max(1, looks.length));
    expect(lit.size).toBe(core.getSimFixtures().length);
  });
});

describe('the advanced scenes', () => {
  it('LED wall: one number adds a panel, and no two looks are the same', async () => {
    const { getExample } = await import('./examples.js');
    const code = getExample('led-wall')!.code;
    core.resetCues();
    expect(core.evalCode(code).warning ?? null).toBeNull();
    expect(core.getSimFixtures()).toHaveLength(3);
    const seen = new Set<string>();
    for (const look of core.getCues()) {
      core.selectCue(look);
      run(code);
      const frames: string[] = [];
      for (const t of [0.1, 0.4, 1.6]) {
        core.tick(t);
        frames.push([0, 1, 2].map((u) => core.getUniverseBuffer(u).slice(0, 432).join()).join('|'));
      }
      expect(core.getQueryFailures(), look).toEqual([]);
      seen.add(frames.join('/'));
    }
    expect(seen.size).toBe(5);
    core.selectCue('wave');
    run(code.replace('PANELS = 3', 'PANELS = 5'));
    expect(core.getSimFixtures()).toHaveLength(5);
    core.tick(0.5);
    expect(core.getUniverseBuffer(4).some((v) => v > 0)).toBe(true);
  });

  it('build and drop: seven bars, one dark, eight of drop, and round again', async () => {
    const { getExample } = await import('./examples.js');
    const { readFileSync } = await import('node:fs');
    for (const id of ['par-rgbw-7ch', 'moving-head-wash-14ch', 'strobe-4ch']) {
      const file = JSON.parse(readFileSync(new URL(`../../../fixtures/${id}.json`, import.meta.url), 'utf8')) as { def: Parameters<typeof core.defineFixture>[1] };
      core.defineFixture(id, file.def);
    }
    const r = core.evalCode(getExample('build-and-drop')!.code);
    expect([r.error ?? null, r.warning ?? null]).toEqual([null, null]);
    expect(core.getSimFixtures()).toHaveLength(22);
    const looks = Array.from({ length: 17 }, (_, bar) => core.getPlayingLook(bar + 0.1));
    expect(looks).toEqual([...Array(7).fill('build'), 'gap', ...Array(8).fill('drop'), 'build']);
    /** How many times the first par comes on in one bar. */
    const flashes = (bar: number): number => {
      let count = 0;
      let was = 0;
      for (let k = 0; k < 64; k++) {
        const now = at(bar + (k + 0.5) / 64);
        if (now > 0 && was === 0) count++;
        was = now;
      }
      return count;
    };
    expect([flashes(1), flashes(4), flashes(6), flashes(7)]).toEqual([4, 8, 16, 0]);
    expect(core.getQueryFailures()).toEqual([]);
  });
});

describe('Strudel written as Strudel writes it', () => {
  it('a chain can start on a quoted pattern', () => {
    run("const w = fixture(1, 'dim')\nw.dim(\"1 0\".fast(2))");
    expect(at(0.1)).toBe(255);
    expect(at(0.3)).toBe(0);
    expect(at(0.6)).toBe(255);
  });

  it('a quoted pattern works where Strudel takes one: .fast(\'<1 2>\'), stack()', () => {
    run("const w = fixture(1, 'dim')\nw.dim(mini('1 0').fast('<1 2>'))");
    expect(at(0.3)).toBe(255);
    expect(at(1.3)).toBe(0);
    run("const w = fixture(1, 'dim')\nw.dim(stack('1 0', '0 0.5'))");
    expect(at(0.1)).toBe(255);
  });

  it("leaves a string's own methods alone", () => {
    run("const w = fixture(1, 'dim')\nconst parts = 'a b'.split(' ')\nw.dim(parts.length / 2)");
    expect(at(0.1)).toBe(255);
  });

  it('takes a signal bare or called, and they are the same', () => {
    run("const a = fixture(1, 'dim')\nconst b = fixture(2, 'dim')\na.dim(sine.slow(4))\nb.dim(sine().slow(4))");
    for (const t of [0.1, 0.9, 2.3]) expect(at(t, 1)).toBe(at(t, 2));
  });

  it('reads a quoted string as mini-notation', () => {
    run("const w = fixture(1, 'dim')\nw.dim('1 - 1 -')");
    expect([at(0.1), at(0.3), at(0.6), at(0.8)]).toEqual([255, 0, 255, 0]);
  });

  it('takes a change as a value: .every(n, fast(2))', () => {
    run("const w = fixture(1, 'dim')\nw.dim(mini('1 0').every(2, fast(2)))");
    // Bar 0 is the one every(2) changes: four steps, not two.
    expect([at(0.1), at(0.3), at(0.6), at(0.8)]).toEqual([255, 0, 255, 0]);
    expect([at(1.1), at(1.3), at(1.6), at(1.8)]).toEqual([255, 255, 0, 0]);
  });
});

describe('sound, ported to light', () => {
  it('fadeOut leaves a tail after each step, in beats', () => {
    run("const w = fixture(1, 'dim')\nw.dim(mini('1 - - -').fadeOut(1))");
    expect(at(0.1)).toBe(255);
    expect(at(0.375)).toBe(128);   // half a beat into a one-beat tail
    expect(at(0.6)).toBe(0);
  });

  it("Strudel's release does the same in seconds", () => {
    run("const w = fixture(1, 'dim')\nw.dim(mini('1 - - -').release(0.5))");  // a beat at 120 BPM
    expect(at(0.375)).toBe(128);
  });

  it('settle turns every step into a flash', () => {
    run("const w = fixture(1, 'dim')\nw.dim(mini('1 1 1 1').settle(0.5))");
    expect(at(0.0)).toBe(255);
    expect(at(0.0625)).toBe(128);
    expect(at(0.2)).toBe(0);
  });

  it('across puts a step at a position along a group', () => {
    run("const a = fixture(1, 'dim')\nconst b = fixture(2, 'dim')\nconst c = fixture(3, 'dim')\ngroup(a, b, c).dim(mini('1').across(0.5))");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([0, 255, 0]);
  });

  it('jux runs the pattern on the left half and the changed copy on the right', () => {
    run("const ls = [1, 2, 3, 4].map((c) => fixture(c, 'dim'))\ngroup(...ls).dim(mini('1 - - -').jux(rev))");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 4))).toEqual([255, 255, 0, 0]);
    core.tick(0.8);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 4))).toEqual([0, 0, 255, 255]);
  });

  it('palette turns numbers into the colours of a palette', () => {
    run("const w = fixture(1, 'rgb')\nw.color(mini('0 1').palette([red, blue]))");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([255, 0, 0]);
    core.tick(0.6);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([0, 0, 255]);
  });

  it('velocity is a level', () => {
    run("const w = fixture(1, 'dim')\nw.dim(mini('1').velocity(0.5))");
    expect(at(0.1)).toBe(128);
  });
});

describe('the tempo of a scene', () => {
  const scene = (bpm: number, rest = ''): void => { run(`setBPM(${bpm})\nconst w = fixture(1, 'dim')\nw.dim(1)${rest}`); };

  it('is taken when the number in the code changes, so a tapped one outlives the next edit', () => {
    core.forgetSceneTempo();
    scene(128);
    expect(core.getBPM()).toBe(128);
    core.setBPM(99);             // tapped
    scene(128, '\nw.dim(0.5)');
    expect(core.getBPM()).toBe(99);
    scene(130);
    expect(core.getBPM()).toBe(130);
  });

  it('is new again for another scene, and untouched by a run that failed', () => {
    scene(124);
    core.setBPM(99);
    expect(core.evalCode('setBPM(140)\nnotAThing()').success).toBe(false);
    expect(core.getBPM()).toBe(99);
    core.forgetSceneTempo();
    scene(124);
    expect(core.getBPM()).toBe(124);
    core.setBPM(120);
    core.forgetSceneTempo();
  });
});

describe('all() is the grand master', () => {
  it('scales the dimmer of a fixture that has one, and leaves its colour alone', () => {
    run("const w = fixture(1, 'dim-rgb')\nw.color(red)\nw.dim(1)\nall(mul(0.5))");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 4))).toEqual([128, 255, 0, 0]);
  });

  it('scales the colour of a fixture without one', () => {
    run("const w = fixture(1, 'rgb')\nw.color(red)\nall(mul(0.5))");
    expect(at(0.1)).toBe(128);
  });

  it.each([
    ["'1'.across(0)", [128, 0]],
    ["'1'.across(0).fadeOut(1)", [128, 0]],
    ["'1 0'.jux(rev)", [128, 0]],
    ["'0.5'.fan(1)", [0, 128]],
    ["'1'.gain(0.5)", [64, 64]],
    ["'1'.velocity(0.5)", [64, 64]],
    ["'1 0'.echo(2, 0.5, 0.5)", [128, 128]],
  ])('scales %s', (pattern, levels) => {
    run(`const g = group(fixture(1, 'dim'), fixture(2, 'dim'))\ng.dim(${pattern})\nall(mul(0.5))`);
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 2))).toEqual(levels);
  });

  it('puts every one of them out at 0', () => {
    run("const g = group(fixture(1, 'dim'), fixture(2, 'dim-rgb'), rgbStrip(10, 4))\ng.color(red)\ng.dim('1*4'.across(rand).fadeOut(2))\nall(mul(0))");
    for (let t = 0; t < 2; t += 0.07) {
      core.tick(t);
      const buf = core.getUniverseBuffer(0);
      expect([buf[0], buf[1], ...buf.slice(9, 21)].every((v) => v === 0)).toBe(true);
    }
  });

  it('never moves a head', () => {
    run("const h = fixture(1, 'moving-head-basic')\nh.pan(1)\nh.dim(1)\nall(mul(0))");
    core.tick(0.1);
    const buf = core.getUniverseBuffer(0);
    expect(buf[0]).toBe(255);   // pan, untouched
    expect(buf[2]).toBe(0);     // the master dimmer, mastered to nothing
  });

  it('halves a raw DMX value rather than clamping it to full', () => {
    run('ch(10, 200)\nall(mul(0.5))');
    expect(at(0.1, 10)).toBe(100);
  });

  it('takes a fader', () => {
    run("const w = fixture(1, 'dim')\nw.dim(1)\nall(mul(slider('master', 0, 1, { start: 0.25 })))");
    expect(at(0.1)).toBe(64);
  });
});

describe('sliders', () => {
  it("take Strudel's form, slider(value, min, max), and are named in order", () => {
    run("const w = fixture(1, 'dim')\nw.dim(slider(0.5))");
    expect(at(0.1)).toBe(128);
    expect(core.getControls().map((c) => c.name)).toEqual(['slider 1']);
  });

  it('move when the number written in the code changes, and a failed run moves nothing', () => {
    run("const w = fixture(1, 'dim')\nw.dim(slider(0.5))");
    expect(at(0.1)).toBe(128);
    expect(core.evalCode("const w = fixture(1, 'dim')\nw.dim(slider(0.9))\nnotAThing()").success).toBe(false);
    expect(at(0.1)).toBe(128);
    run("const w = fixture(1, 'dim')\nw.dim(slider(0.9))");
    expect(at(0.1)).toBe(230);
  });

  it('are patterns, so they chain and can be handed to a method', () => {
    run("const w = fixture(1, 'dim')\nconst x = fixture(2, 'dim')\nw.dim(slider('lvl', 0, 1, { start: 0.5 }).range(0.5, 1))\nx.dim(mini('1 0').fast(slider('rate', 1, 4, { start: 2 })))");
    expect(at(0.1, 1)).toBe(191);
    expect([at(0.1, 2), at(0.3, 2), at(0.6, 2), at(0.8, 2)]).toEqual([255, 0, 255, 0]);
  });
});

describe('looks and mutes', () => {
  it('a scene that picks its own look says which one it is on', () => {
    const rig = "const w = fixture(1, 'dim')\nverse: {\n  w.dim(0.2)\n}\nchorus: {\n  w.dim(1)\n}\n";
    run(`${rig}cue(verse, chorus, '<verse chorus>')`);
    expect([0.5, 1.5, 2.5].map((t) => core.getPlayingLook(t))).toEqual(['verse', 'chorus', 'verse']);
    // A run that fails leaves the one before it playing.
    expect(core.evalCode(`${rig}cue(verse, chorus)\nnotAThing()`).success).toBe(false);
    expect(core.getPlayingLook(1.5)).toBe('chorus');
    run(`${rig}cue(verse, chorus)`);
    expect(core.getPlayingLook(1.5)).toBeNull();
  });

  it('a named block is a look, and cue() switches on a pattern of their names', () => {
    run("const w = fixture(1, 'dim')\nverse: {\n  w.dim(0.2)\n}\nchorus: {\n  w.dim(1)\n}\ncue(verse, chorus, mini('<verse chorus>'))");
    expect(at(0.5)).toBe(51);
    expect(at(1.5)).toBe(255);
  });

  it('an underscore mutes a line', () => {
    run("const w = fixture(1, 'dim')\nconst x = fixture(2, 'dim')\n_$: w.dim(1)\nx.dim(1)");
    expect(at(0.1, 1)).toBe(0);
    expect(at(0.1, 2)).toBe(255);
  });

  it('cue() above its looks says to move it below them', () => {
    const r = core.evalCode("const w = fixture(1, 'dim')\ncue(verse)\nverse: {\n  w.dim(1)\n}");
    expect(r.error).toMatch(/^line 2: /);
    expect(r.error).toContain('move this line below the verse: { … } block');
  });

  it('a regular expression in a look does not end it early', () => {
    run("const w = fixture(1, 'dim')\nverse: {\n  const ok = /[{]/.test('{')\n  w.dim(ok ? 1 : 0)\n}\ncue(verse)");
    expect(at(0.1)).toBe(255);
  });

  it('break leaves a look early', () => {
    run("const w = fixture(1, 'dim')\nverse: {\n  w.dim(0.2)\n  break verse\n  w.dim(1)\n}\ncue(verse)");
    expect(at(0.1)).toBe(51);
  });

  it('a muted declaration still parses', () => {
    run("const w = fixture(1, 'dim')\n_$: const level = 1\nw.dim(0.2)");
    expect(at(0.1)).toBe(51);
  });

  it('an error inside a look names its line on screen', () => {
    const r = core.evalCode("const w = fixture(1, 'rgb')\nverse: {\n  w.colr(blue)\n}\ncue(verse)\nverse()");
    expect(r.error).toMatch(/^line 3: /);
  });
});

describe('a level over a colour', () => {
  it('runs a chase in the colour already set, on a strip', () => {
    run("const s = rgbStrip(1, 2)\ns.color(red)\ns.each(mini('1 0'), 0)");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 6))).toEqual([255, 0, 0, 255, 0, 0]);
    core.tick(0.6);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 6))).toEqual([0, 0, 0, 0, 0, 0]);
    expect(core.evalCode("const s = rgbStrip(1, 2)\ns.color(red)\ns.each(mini('1 0'), 0)").warning ?? '').not.toContain('set more than once');
  });

  it('does the same on a par with no dimmer, through a group', () => {
    run("const a = fixture(1, 'rgb')\nconst b = fixture(4, 'rgb')\nconst g = group(a, b)\ng.color(amber)\ng.each(0.5)");
    core.tick(0.1);
    expect(core.getUniverseBuffer(0)[0]).toBe(128);
    expect(core.getUniverseBuffer(0)[2]).toBeLessThan(20);   // amber stays amber, just dimmer
  });

  it('a second level replaces the first, over the same colour', () => {
    run("const s = rgbStrip(1, 1)\ns.color(red)\ns.each(0.5)\ns.each(0.5)");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([128, 0, 0]);
  });

  it('a second level replaces a plain one too', () => {
    run("const s = rgbStrip(1, 1)\ns.each(0.25)\ns.each(0.5)");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([128, 128, 128]);
  });

  it('is .dim() on a strip too', () => {
    run("const s = rgbStrip(1, 1)\ns.color(red)\ns.dim(0.5)");
    core.tick(0.5);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([128, 0, 0]);
  });

  it('is white when no colour was set', () => {
    run("const s = rgbStrip(1, 1)\ns.each(0.5)");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([128, 128, 128]);
  });
});

describe('colour through the lighting ports', () => {
  const rgb = (addr: number): number[] => Array.from(core.getUniverseBuffer(0).slice(addr - 1, addr + 2));

  it('a colour step fades out with a tail', () => {
    run("const p = fixture(1, 'rgb')\np.color('red - - -'.fadeOut(2))");
    core.tick(0.1);
    expect(rgb(1)).toEqual([255, 0, 0]);
    core.tick(0.5);
    const [r, g, b] = rgb(1);
    expect(r).toBeGreaterThan(0);
    expect(r).toBeLessThan(255);
    expect(g + b).toBe(0);
  });

  it('jux puts each half of a colour pattern on its own side of a group', () => {
    run("const a = fixture(1, 'rgb')\nconst b = fixture(4, 'rgb')\nconst g = group(a, b)\ng.color(seq(red, blue).jux(rev))");
    core.tick(0.1);
    expect(rgb(1)).toEqual([255, 0, 0]);
    expect(rgb(4)).toEqual([0, 0, 255]);
  });

  it('across places a quoted colour on one light of a group', () => {
    run("const a = fixture(1, 'rgb')\nconst b = fixture(4, 'rgb')\nconst g = group(a, b)\ng.color('red'.across(0))");
    core.tick(0.1);
    expect(rgb(1)).toEqual([255, 0, 0]);
    expect(rgb(4)).toEqual([0, 0, 0]);
  });
});

describe('what the whole-project review found', () => {
  const warnOf = (code: string): string => {
    const r = core.evalCode(code);
    if (!r.success) throw new Error(r.error);
    return r.warning ?? '';
  };
  const errorOf = (code: string): string => core.evalCode(code).error ?? '';

  it("Strudel's curried changes and gobo's lighting ones go where a change goes", () => {
    run("const w = fixture(1, 'dim')\nw.dim('1 - - -'.every(1, fadeOut(2)))");
    expect(at(0.1)).toBe(255);
    expect(at(0.4)).toBeGreaterThan(0);
    run("const w = fixture(1, 'dim')\nw.dim('1'.every(1, struct('x ~')))");
    expect(at(0.1)).toBe(255);
    expect(at(0.6)).toBe(0);
    run("const w = fixture(1, 'dim')\nw.dim('1 - - -')\nall(fadeOut(2))");
    expect(at(0.4)).toBeGreaterThan(0);
  });

  it('a change chained after a setter says to put it inside', () => {
    expect(errorOf("const w = fixture(1, 'dim')\nw.dim('1 0').fast(2)")).toContain("goes inside a setter, on the pattern: wash.dim('1 0'.fast(…))");
    // Patched and set in one go, or reached through a name that is not declared as a light.
    expect(errorOf("fixture(1, 'dim').dim('1 0').fast(2)")).toContain('goes inside a setter');
    expect(errorOf("const w = fixture(1, 'dim')\nfor (const l of [w]) l.dim('1 0').fast(2)")).toContain('goes inside a setter');
  });

  it('arrange and polymeter take quoted patterns', () => {
    run("const w = fixture(1, 'dim')\nw.dim(arrange([1, '1 0'], [1, '0.5']))");
    expect(at(0.1)).toBe(255);
    expect(at(1.1)).toBe(128);
    run("const w = fixture(1, 'dim')\nw.dim(polymeter('1 0.5', '0.2 0.2 0.2'))");
    expect(at(0.1)).toBeGreaterThan(0);
  });

  it("'1'.sub(0.3) subtracts, and true is on", () => {
    run("const w = fixture(1, 'dim')\nw.dim('1'.sub(0.5))");
    expect(at(0.1)).toBe(128);
    run("const w = fixture(1, 'dim')\nw.dim(pure(true))");
    expect(at(0.1)).toBe(255);
  });

  it('.scale() points at .palette()', () => {
    expect(errorOf("const w = fixture(1, 'rgb')\nw.color('0 1'.scale('C:major'))")).toContain('.palette(');
  });

  it('a one-line label says a look is a block', () => {
    expect(errorOf("const w = fixture(1, 'dim')\nverse: w.dim(1)\ncue(verse)")).toContain('a look is a block, verse: { … }');
  });

  it('cue() given a pattern of looks says how to write it', () => {
    expect(errorOf("const w = fixture(1, 'dim')\nverse: {\n  w.dim(1)\n}\nchorus: {\n  w.dim(0)\n}\ncue(cat(verse, chorus))")).toContain("cue(verse, chorus, '<verse chorus>')");
  });

  it('a cue pattern naming a look that is not there is said, a muted one is not', () => {
    const looks = "const w = fixture(1, 'dim')\nverse: {\n  w.dim(1)\n}\n_bridge: {\n  w.dim(0.5)\n}\n";
    expect(warnOf(looks + "cue(verse, bridge, '<verse bridge>')")).toBe('');
    expect(warnOf(looks + "cue(verse, bridge, '<verse chrous>')")).toContain('"chrous" is not one of the looks');
  });

  it('a hex colour reads as a web page writes it', () => {
    run("const p = fixture(1, 'rgb')\np.color('#ff8800')");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([255, 136, 0]);
  });

  it('a continuous signal under a fade is read at the moment asked', () => {
    run("const w = fixture(1, 'dim')\nw.dim(sine.fadeOut(2))");
    expect(at(0.25)).toBeGreaterThan(250);
    expect(at(0.75)).toBeLessThan(5);
  });

  it('a colour step fades through each() too', () => {
    run("const s = rgbStrip(1, 2)\ns.each('red -'.fadeOut(2))");
    core.tick(0.6);
    const [r, g] = core.getUniverseBuffer(0).slice(0, 2);
    expect(r).toBeGreaterThan(0);
    expect(g).toBe(0);
  });

  it('a level after the looks still scales the colour set before them', () => {
    run("const s = rgbStrip(1, 1)\nconst w = fixture(10, 'dim')\ns.color(red)\ns.each(0.5)\na: {\n  w.dim(1)\n}\nb: {\n  w.dim(0)\n}\ncue(a, b, '<a b>')\ns.each(0.2)");
    core.tick(0.1);
    expect(core.getUniverseBuffer(0)[0]).toBe(51);
  });

  it('a wheel slot whose name has a space finds its slot through the editor rewrite', () => {
    core.defineFixture('wheel-sp', { name: 'W', manufacturer: 'Test', type: 'generic', channelCount: 2, channels: [
      { offset: 0, name: 'dim', type: 'intensity' },
      { offset: 1, name: 'color', type: 'color', slots: [{ name: 'open', value: 0 }, { name: 'light blue', value: 60 }] },
    ] });
    run("const h = fixture(1, 'wheel-sp')\nh.color(m('light blue', 0))");
    expect(at(0.1, 2)).toBe(60);
  });

  it('a quoted number handed to a setter keeps its raw value through the editor', () => {
    run("const w = fixture(1, 'dim')\nw.dim('128')");
    expect(at(0.1)).toBe(128);
  });

  it('an unnamed slider in a helper used twice makes two handles', () => {
    run("const a = fixture(1, 'dim')\nconst b = fixture(2, 'dim')\nfor (const l of [a, b]) l.dim(slider.at(40, 0)(0.5))");
    expect(core.getControls().map((c: { name: string }) => c.name)).toEqual(['slider@40', 'slider@40#2']);
  });
});

describe('step length, Strudel clip and legato', () => {
  it('.clip() lights each step for part of its length', () => {
    run("const w = fixture(1, 'dim')\nw.dim('1 1'.clip(0.25))");
    expect(at(0.05)).toBe(255);
    expect(at(0.2)).toBe(0);
    expect(at(0.55)).toBe(255);
    expect(at(0.8)).toBe(0);
  });

  it('a fade out after it starts where the flash ends', () => {
    run("const w = fixture(1, 'dim')\nw.dim('1'.clip(0.25).fadeOut(2))");
    expect(at(0.1)).toBe(255);
    const tail = at(0.5);
    expect(tail).toBeGreaterThan(0);
    expect(tail).toBeLessThan(255);
  });

  it('.legato() reads the same way', () => {
    run("const w = fixture(1, 'dim')\nw.dim('1'.legato(0.5))");
    expect(at(0.25)).toBe(255);
    expect(at(0.75)).toBe(0);
  });
});

describe('a pattern handed to no light', () => {
  it('is said, naming the line, since in Strudel it would play', () => {
    const r = core.evalCode("const w = fixture(1, 'dim')\n'1 0'.fast(2)");
    expect(r.success).toBe(true);
    expect(r.warning).toContain('line 2: a pattern on its own reaches no light');
  });
});

describe("Strudel's .color() on a pattern", () => {
  it('colours each step at its level', () => {
    run("const p = fixture(1, 'rgb')\np.color('1 0.5'.color('red blue'))");
    core.tick(0.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([255, 0, 0]);
    core.tick(0.6);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 3))).toEqual([0, 0, 128]);
  });
});

describe('a fade whose length is a pattern', () => {
  it("reads each step's own length, as Strudel's .release('<0.1 0.5>') does", () => {
    run("const w = fixture(1, 'dim')\nw.dim('1 -'.fadeOut('<0 2>'))");
    expect(at(0.75)).toBe(0);
    const tail = at(1.75);
    expect(tail).toBeGreaterThan(100);
    expect(tail).toBeLessThan(160);
  });

  it('a plain number still works, quoted or not', () => {
    run("const w = fixture(1, 'dim')\nw.dim('1 -'.fadeOut('2'))");
    expect(at(0.75)).toBeGreaterThan(100);
  });
});

describe('Strudel habits with nothing to act on', () => {
  it('a sound control is accepted and said to change nothing on a light', () => {
    const r = core.evalCode("const w = fixture(1, 'dim')\nw.dim('1 0'.lpf(800).s('bd'))");
    expect(r.success).toBe(true);
    expect(r.warning).toContain('.lpf(), .s() shape sound in Strudel and change nothing on a light');
    expect(at(0.1)).toBe(255);
  });

  it('.log() writes each step to the log once and passes the pattern through', () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m: unknown) => { logs.push(String(m)); });
    try {
      run("const w = fixture(1, 'dim')\nconst a = fixture(2, 'dim')\nconst p = '1 0.5'.log()\nw.dim(p)\na.dim(p)");
      at(0.1); at(0.1); at(0.2); at(0.6);
    } finally {
      spy.mockRestore();
    }
    expect(logs.filter((l) => l.startsWith('[gobo] '))).toEqual(['[gobo] 1', '[gobo] 0.5']);
  });

  it('await says a scene loads lights, not samples, and names the line', () => {
    const r = core.evalCode("const w = fixture(1, 'dim')\nawait samples('github:tidalcycles/dirt-samples')");
    expect(r.error).toMatch(/^line 2: await is not needed/);
  });

  it('a missing pattern method names what was written, not the rewrite', () => {
    const r = core.evalCode("const w = fixture(1, 'dim')\nw.dim(m('1 0', 30).pianoroll())");
    expect(r.error).toContain('a pattern has no .pianoroll()');
    expect(r.error).not.toContain('m(...)');
  });

  it('a spread written as a quoted number is that number', () => {
    run("const a = fixture(1, 'dim')\nconst b = fixture(2, 'dim')\nconst g = group(a, b)\ng.each(sine, '0.5')");
    core.tick(0);
    const [x, y] = core.getUniverseBuffer(0).slice(0, 2);
    expect(x).not.toBe(y);
  });
});

describe('a fan', () => {
  it('spreads a group of heads out around a centre', () => {
    run("const a = fixture(1, 'moving-head-basic')\nconst b = fixture(9, 'moving-head-basic')\nconst c = fixture(17, 'moving-head-basic')\ngroup(a, b, c).pan(mini('0.5').fan(0.4))");
    core.tick(0.1);
    const buf = core.getUniverseBuffer(0);
    expect([buf[0], buf[8], buf[16]]).toEqual([77, 128, 179]);
  });
});

describe('a colour chase', () => {
  it('each() of a pattern of colours puts them on the lights a step apart', () => {
    run("const a = fixture(1, 'rgb')\nconst b = fixture(4, 'rgb')\ngroup(a, b).each('<red blue>')");
    core.tick(1.1);   // the first light is on to blue, the second half a bar behind it
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 6))).toEqual([0, 0, 255, 255, 0, 0]);
  });

  it('rolls a palette along a strip', () => {
    run("const s = rgbStrip(1, 2)\ns.each(mini('<0 1>').palette([red, green]))");
    core.tick(1.1);
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 6))).toEqual([0, 255, 0, 255, 0, 0]);
  });
});

describe('what the review found', () => {
  it('each(sine) spreads, as each(sine.slow(1)) does', () => {
    const rig = "const ls = [1, 2, 3, 4].map((c) => fixture(c, 'dim'))\nconst rig = group(...ls)\n";
    run(`${rig}rig.each(sine)`);
    core.tick(0.3);
    const bare = Array.from(core.getUniverseBuffer(0).slice(0, 4));
    core.clearDefs();
    run(`${rig}rig.each(sine.slow(1))`);
    core.tick(0.3);
    expect(bare).toEqual(Array.from(core.getUniverseBuffer(0).slice(0, 4)));
    expect(new Set(bare).size).toBeGreaterThan(1);
  });

  it('a bare signal in a cued look lights, and a quoted selector chooses', () => {
    run("const w = fixture(1, 'dim')\nverse: {\n  w.dim(square)\n}\nchorus: {\n  w.dim(1)\n}\ncue(verse, chorus, '<verse chorus>')");
    expect(at(0.1)).toBe(0);     // the verse's square, low in the first half of the bar
    expect(at(0.6)).toBe(255);   // and high in the second
    expect(at(1.1)).toBe(255);   // the chorus, bar 1
  });

  it('muting a look that cue() names leaves it out rather than breaking the scene', () => {
    run("const w = fixture(1, 'dim')\nverse: {\n  w.dim(0.2)\n}\n_chorus: {\n  w.dim(1)\n}\ncue(verse, chorus)");
    expect(at(0.1)).toBe(51);
  });

  it('a fade keeps where across() put each step', () => {
    run("const ls = [1, 2, 3, 4].map((c) => fixture(c, 'dim'))\ngroup(...ls).dim(mini('1*4').across(mini('0 0.33 0.66 1')).fadeOut(0.5))");
    const row = (t: number): number[] => { core.tick(t); return Array.from(core.getUniverseBuffer(0).slice(0, 4)); };
    // Half a beat of tail is an eighth of a bar, so by 0.1 the last step of
    // the bar before has a fifth of its tail left.
    expect(row(0.1)).toEqual([255, 0, 0, 51]);
    expect(row(0.3125).map((v) => Math.round(v / 51))).toEqual([3, 5, 0, 0]);   // the first light going out as the second is up
    expect(row(0.8)[3]).toBe(255);
    expect(row(0.8)[0]).toBe(0);
  });

  it('a fade after jux() gives each half its own tail', () => {
    run("const ls = [1, 2, 3, 4].map((c) => fixture(c, 'dim'))\ngroup(...ls).dim('1 - 1 -'.jux(rev).fadeOut(1))");
    core.tick(0.375);   // the right half is on, the left half halfway out
    expect(Array.from(core.getUniverseBuffer(0).slice(0, 4))).toEqual([128, 128, 255, 255]);
  });

  describe('a strip is a row of lights to .across(), .jux() and .fan()', () => {
    const reds = (t: number, count = 4, stride = 3): number[] => {
      core.tick(t);
      return Array.from({ length: count }, (_, i) => core.getUniverseBuffer(0)[i * stride]);
    };

    it('.dim() places a step on the colour the strip has', () => {
      run("const s = rgbStrip(1, 4)\ns.color(red)\ns.dim('1 1'.across('0 1'))");
      expect(reds(0.1)).toEqual([255, 0, 0, 0]);
      expect(reds(0.6)).toEqual([0, 0, 0, 255]);
    });

    it('.dim() still puts one level on all of it when nothing is placed', () => {
      run("const s = rgbStrip(1, 4)\ns.color(red)\ns.dim('1 0.4')");
      expect(reds(0.1)).toEqual([255, 255, 255, 255]);
      expect(reds(0.6)).toEqual([102, 102, 102, 102]);
    });

    it('.jux() splits it in half, on every kind of strip', () => {
      for (const [strip, stride] of [['rgbStrip', 3], ['rgbwStrip', 4], ['monoStrip', 1]] as const) {
        core.clearDefs();
        run(`const s = ${strip}(1, 4)\n${stride === 1 ? 's.fill(1)' : 's.color(red)'}\ns.dim('1 0'.jux(rev))`);
        expect(reds(0.1, 4, stride), strip).toEqual([255, 255, 0, 0]);
        expect(reds(0.6, 4, stride), strip).toEqual([0, 0, 255, 255]);
      }
    });

    it('a colour, a component and .fan() are placed too', () => {
      run("const s = rgbStrip(1, 4)\ns.color('red'.across(1))");
      expect(reds(0.1)).toEqual([0, 0, 0, 255]);
      run("const s = rgbStrip(1, 4)\ns.red('1'.across(0))");
      expect(reds(0.1)).toEqual([255, 0, 0, 0]);
      run("const s = rgbStrip(1, 3)\ns.color(red)\ns.dim('0.5'.fan(1))");
      expect(reds(0.1, 3)).toEqual([0, 128, 255]);
    });

    it('follows the picture on a strip wired back and forth', () => {
      run("const s = rgbStrip(1, 4, 0, { columns: 2, serpentine: true })\ns.color(red)\ns.dim('1'.across(1))");
      expect(reds(0.1)).toEqual([0, 0, 1, 0].map((v) => v * 255));
    });
  });

  it('a quoted raw DMX number keeps its meaning', () => {
    run("ch(1, '128')");
    expect(at(0.1)).toBe(128);
  });
});

describe('each() with a pattern', () => {
  /** Which light is lit in each step of a bar cut into as many steps as lights. */
  const order = (count: number, stride: number): number[] =>
    Array.from({ length: count }, (_, k) => {
      core.tick((k + 0.5) / count);
      return Array.from({ length: count }, (_u, i) => core.getUniverseBuffer(0)[i * stride]).indexOf(255);
    });

  it('runs a chase from the first light to the last, and backwards for a negative spread', () => {
    const rig = "const rig = group(fixture(1, 'dim'), fixture(2, 'dim'), fixture(3, 'dim'), fixture(4, 'dim'))\n";
    run(`${rig}rig.each('1 - - -')`);
    expect(order(4, 1)).toEqual([0, 1, 2, 3]);
    run(`${rig}rig.each('1 - - -', -1)`);
    expect(order(4, 1)).toEqual([0, 3, 2, 1]);
    run("rgbStrip(1, 4).each('1 - - -')");
    expect(order(4, 3)).toEqual([0, 1, 2, 3]);
  });

  it('eachXY() sweeps left to right, and down', () => {
    run("rgbStrip(1, 4, 0, { columns: 4 }).eachXY('1 - - -')");
    expect(order(4, 3)).toEqual([0, 1, 2, 3]);
    run("rgbStrip(1, 4, 0, { columns: 1 }).eachXY('1 - - -', 0, 1)");
    expect(order(4, 3)).toEqual([0, 1, 2, 3]);
  });

  it('is the function form with the same phase spread', () => {
    const rig = "const a = fixture(1, 'dim')\nconst b = fixture(2, 'dim')\nconst c = fixture(3, 'dim')\nconst d = fixture(4, 'dim')\nconst rig = group(a, b, c, d)\n";
    run(`${rig}rig.each(sine.slow(2), 2)`);
    const byPattern = [0.3, 1.1].map((t) => { core.tick(t); return Array.from(core.getUniverseBuffer(0).slice(0, 4)); });
    core.clearDefs();
    run(`${rig}rig.each((p) => sine.late(p).slow(2))`);
    const byFunction = [0.3, 1.1].map((t) => { core.tick(t); return Array.from(core.getUniverseBuffer(0).slice(0, 4)); });
    expect(byPattern).toEqual(byFunction);
  });
});
