/**
 * Scenes run through the real pattern engine, read back as DMX.
 *
 * eval.test.ts stubs Strudel to pin the transaction. These cover what only
 * shows with the real one loaded: what a run that throws leaves on the rig,
 * which errors reach the operator, and Strudel's syntax where gobo has to help
 * it along.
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

type Core = typeof import('./index.js');
let core: Core;

const RIG = "const w = fixture(1, 'dim')\nconst x = fixture(2, 'dim')\n";

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  core = await import('./index.js');
  await core.initStrudel();
}, 30_000);

beforeEach(() => {
  core.clearDefs();
  core.resetCues();
  core.resetControls();
  core.setUsbUniverse(null);
  core.setBPM(120);
});

/** Run a scene and fail the test with its error if it does not run. */
function run(code: string): { warning?: string } {
  const r = core.evalCode(code);
  if (!r.success) throw new Error(r.error);
  return r;
}

/** The message of a scene that is expected not to run. */
function errorOf(code: string): string {
  const r = core.evalCode(code);
  expect(r.success, 'expected the scene to fail').toBe(false);
  return r.error ?? '';
}

/** Channel `ch` of universe 0 at cycle position `t`. */
function at(t: number, ch = 1): number {
  core.tick(t);
  return core.getUniverseBuffer(0)[ch - 1];
}

/** Channel 1 at several positions. */
const over = (ts: number[], ch = 1): number[] => ts.map((t) => at(t, ch));

describe('a run that throws leaves the playing scene in hand', () => {
  it('keeps the sliders of the scene that is still playing', () => {
    run(`${RIG}w.dim(slider('hi', 0, 100).mul(0.01))\nx.dim(slider.at(77, 0)(0.5))`);
    core.setControlValue('hi', 80);
    expect(at(0.1)).toBe(204);

    errorOf(`${RIG}slider('other')\nw.dmi(1)`);
    expect(core.getControls().map((c) => c.name)).toEqual(['hi', 'slider@77']);
    core.setControlValue('hi', 60);
    core.setControlValue('slider@77', 0.2);
    expect(at(0.1)).toBe(153);
    expect(at(0.1, 2)).toBe(51);
  });

  it('keeps its colour wheels and its inline pictures', () => {
    run(`const p = rgbStrip(1, 1)\np.color(pick('warm'))\nsine._scope()`);
    errorOf(`pick('other')\nsaw._scope()\nsaw._scope()\nboom()`);
    expect(core.getPickers().map((p) => p.name)).toEqual(['warm']);
    expect(core.getPatternVizEntries()).toHaveLength(1);
  });

  it('keeps its look buttons working', () => {
    const looks = 'verse: { w.dim(1) }\nchorus: { w.dim(0.5) }\n';
    run(`${RIG}${looks}cue(verse, chorus)`);
    errorOf(`${RIG}a: { w.dim(1) }\nb: { w.dim(0) }\ncue(a, b, '<a b>')\nboom()`);
    expect(core.getCues()).toEqual(['verse', 'chorus']);
    expect(core.isCueDrivenByPattern()).toBe(false);
    core.selectCue('chorus');
    expect(core.getSelectedCue()).toBe('chorus');
  });

  it('keeps the universe the USB box is sending', () => {
    core.setUsbUniverse(1);
    errorOf('usb(3)');
    expect(core.getUsbUniverse()).toBe(1);
  });
});

describe('looks on offer', () => {
  it('are none once a scene without cue() runs', () => {
    run(`${RIG}verse: { w.dim(1) }\nchorus: { w.dim(0.5) }\ncue(verse, chorus, '<verse chorus>')`);
    run(`${RIG}w.dim(1)`);
    expect(core.getCues()).toEqual([]);
    expect(core.isCueDrivenByPattern()).toBe(false);
  });
});

describe('a pattern that throws while it plays', () => {
  it('is reported against its channel', () => {
    run(`${RIG}w.dim('1 1'.fast('<1 a>'))\nx.dim(1)`);
    expect(at(0.1)).toBe(255);
    expect(core.getQueryFailures()).toEqual([]);
    expect(at(1.1)).toBe(0);
    expect(at(1.1, 2)).toBe(255);
    expect(core.getQueryFailures()).toMatchObject([{ universe: 0, channel: 1, message: 'Invalid argument' }]);
  });

  it('is reported from a bare signal too', () => {
    run("ch(1, sine.fmap(() => { throw new Error('boom') }))");
    at(0.1);
    expect(core.getQueryFailures()).toMatchObject([{ channel: 1, message: 'boom' }]);
  });

  it('is reported from a colour', () => {
    run("fixture(1, 'rgb').color('<red blue>'.fast('<1 a>'))");
    at(1.1);
    expect(core.getQueryFailures().map((f) => f.channel)).toEqual([1, 2, 3]);
  });
});

describe('a step that is not a level', () => {
  const failure = (pattern: string): string => {
    run(`${RIG}w.dim(${pattern})`);
    at(0.1);
    at(0.6);
    return core.getQueryFailures()[0]?.message ?? '';
  };

  it('is reported when it is a colour, a list or a word', () => {
    expect(failure("'0 1'.palette([red, blue])")).toContain('.color()');
    expect(failure("'1:0.5'")).toContain('1:0.5 in a pattern is a list');
    expect(failure("'1 x'.fadeOut(1)")).toContain('"x" in a pattern is not a level');
  });

  it('says nothing about a level that carries other fields', () => {
    expect(failure("'1 0'.room(0.5).gain(0.5)")).toBe('');
  });
});

describe('a look chosen by a pattern', () => {
  const head = "const s = fixture(1, 'dim-rgb')\n";
  const looks = (verse: string, chorus: string): string => `${head}verse: { ${verse} }\nchorus: { ${chorus} }\n`;
  /** The fixture's four channels with the look pressed, and with it selected. */
  const both = (code: string, name: 'verse' | 'chorus'): [number[], number[]] => {
    core.resetCues();
    run(`${code}cue(verse, chorus)`);
    core.selectCue(name);
    run(`${code}cue(verse, chorus)`);
    core.tick(0.1);
    const pressed = Array.from(core.getUniverseBuffer(0).slice(0, 4));
    run(`${code}cue(verse, chorus, '${name}')`);
    core.tick(0.1);
    return [pressed, Array.from(core.getUniverseBuffer(0).slice(0, 4))];
  };

  it('gets the brightness it has when pressed, whatever the other looks set', () => {
    const code = looks('s.color(blue); s.dim(0.5)', 's.color(red)');
    for (const name of ['verse', 'chorus'] as const) {
      const [pressed, selected] = both(code, name);
      expect(selected).toEqual(pressed);
    }
    expect(at(0.1)).toBe(255);
  });

  it('gets the colour it has when pressed, when it only sets the dimmer', () => {
    const code = looks('s.dim(0.5)', 's.color(red)');
    for (const name of ['verse', 'chorus'] as const) {
      const [pressed, selected] = both(code, name);
      expect(selected).toEqual(pressed);
    }
  });

  it('leaves a dimmer set above the looks where it is', () => {
    run(`${head}s.dim(0.2)\nverse: { s.color(blue) }\nchorus: { s.color(red) }\ncue(verse, chorus, '<verse chorus>')`);
    expect([at(0.1), at(1.1)]).toEqual([51, 51]);
  });
});

describe('looks and labels', () => {
  it('says so when nothing runs any of them', () => {
    expect(run(`${RIG}verse: { w.dim(1) }\nchorus: { w.dim(0) }`).warning)
      .toContain('verse and chorus are looks, and nothing runs them. Add cue(verse, chorus) at the end.');
    expect(run(`${RIG}verse: { w.dim(1) }\ncue(verse)`).warning).toBeUndefined();
  });

  it('mutes a line inside a look', () => {
    run(`${RIG}verse: {\n  _$: w.dim(1)\n  x.dim(1)\n}\ncue(verse)`);
    expect([at(0.1), at(0.1, 2)]).toEqual([0, 255]);
  });

  it('runs a look whose old version is muted beside it', () => {
    run(`${RIG}_verse: { w.dim(1) }\nverse: { w.dim(0.2) }\ncue(verse)`);
    expect(at(0.1)).toBe(51);
  });

  it('solos S$:, and says so', () => {
    const { warning } = run(`${RIG}S$: w.dim(1)\n$: x.dim(1)`);
    expect([at(0.1), at(0.1, 2)]).toEqual([255, 0]);
    expect(warning).toContain('solo: of the labelled lines, only line 3 runs.');
  });

  it('warns about a labelled pattern that reaches no light', () => {
    expect(run(`${RIG}$: '1 0'`).warning).toContain('line 3: a pattern on its own reaches no light');
  });

  it('puts a line on a scene that does not parse', () => {
    expect(errorOf(`${RIG}const w = 1`)).toMatch(/^line 3: w is already declared on line 1\./);
    expect(errorOf(`${RIG}const strobe = 1`)).toMatch(/^line 3: Identifier 'strobe' has already been declared\. "strobe" is already one of gobo's own/);
    expect(errorOf(`${RIG}verse: {\n  w.dim(1)\n\nchorus: {\n  w.dim(0)\n}\ncue(verse, chorus)`)).toMatch(/^line 3: the look verse opens/);
  });
});
