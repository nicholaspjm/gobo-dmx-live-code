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
    expect(core.getQueryFailures()).toMatchObject([{ universe: 0, channel: 1, message: 'something in this pattern is not a number, so that step is dark.' }]);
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
    expect(failure("'1 on'.fadeOut(1)")).toContain('"on" in a pattern is not a level');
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

describe('text held in a name', () => {
  it('chains like the quoted pattern it is', () => {
    run(`${RIG}const kick = '1 - - -'\nw.dim(kick.fast(2))\nconst beats = ['1 0', '0 1']\nx.dim(beats[1].fast(2))`);
    expect(over([0.05, 0.2, 0.55])).toEqual([255, 0, 255]);
    expect(over([0.05, 0.3], 2)).toEqual([0, 255]);
  });

  it('chains from a template and across a comment', () => {
    run(`${RIG}const on = 1\nw.dim(\`\${on} 0\`.fast(2))\nx.dim('0 1' // off beat\n  .fast(2))`);
    expect(over([0.1, 0.3, 0.6])).toEqual([255, 0, 255]);
    expect(over([0.1, 0.3], 2)).toEqual([0, 255]);
  });

  it('lets a name that has moved on to a pattern through', () => {
    run(`${RIG}let p = '1 0'\np = square.slow(2)\nw.dim(p.fast(2))`);
    expect(over([0.1, 0.6])).toEqual([0, 255]);
  });

  it("chains Strudel's combining forms", () => {
    run(`${RIG}w.dim('0.2 0.4'.add.squeeze('0 .2'))`);
    expect(over([0.1, 0.3, 0.6])).toEqual([51, 102, 102]);
  });
});

describe('register()', () => {
  it('takes arguments before the pattern, as Strudel does, patterned ones too', () => {
    run(`${RIG}register('dip', (amt, pat) => pat.mul(amt))\nw.dim('1'.dip(0.4))\nx.dim('1'.dip('<1 0.2>'))`);
    expect(at(0.1)).toBe(102);
    expect(over([0.1, 1.1], 2)).toEqual([255, 51]);
  });

  it('takes several names for one function', () => {
    run(`${RIG}register(['aa', 'bb'], (amt, pat) => pat.mul(amt))\nw.dim('1'.bb(0.4))`);
    expect(at(0.1)).toBe(102);
    run(`${RIG}register(['cc', 'dd'], mul(0.4))\nw.dim('1'.dd())`);
    expect(at(0.1)).toBe(102);
  });

  it('gives a change to use inside .every(), with or without arguments', () => {
    run(`${RIG}register('dip', (amt, pat) => pat.mul(amt))\nregister('hit', mul(0.2))\n`
      + "w.dim('1'.every(2, dip(0.4)))\nx.dim('1'.every(2, hit))");
    expect(over([0.1, 1.1])).toEqual([102, 255]);
    expect(over([0.1, 1.1], 2)).toEqual([51, 255]);
  });

  it('leaves its name free for the scene to declare', () => {
    run(`${RIG}const dip = register('dip', (amt, pat) => pat.mul(amt))\nw.dim('1'.every(1, dip(0.4)))`);
    expect(at(0.1)).toBe(102);
  });
});

describe("Strudel's changes inside .every()", () => {
  it('need no function', () => {
    for (const change of [
      'off(0.25, mul(0.5))', 'echo(3, 0.125, 0.5)', 'zoom(0, 0.5)', "mask('1 0')", "when('<0 1>', rev)", 'div(2)',
      'seg(4)', 'set(0.5)', 'pow(3)', 'layer(rev, fast(2))', 'within(0, 0.5, fast(2))',
    ]) {
      run(`${RIG}w.dim('1 0.5'.every(1, ${change}))`);
      over([0.1, 0.4, 0.6, 0.9]);
      expect(core.getQueryFailures(), change).toEqual([]);
    }
    run(`${RIG}w.dim('1 0.5'.every(1, div(2)))`);
    expect(over([0.1, 0.6])).toEqual([128, 64]);
  });

  it('are still free for a scene to declare', () => {
    run(`${RIG}const off = 0.2\nmask: { w.dim(off) }\nconst time = 1\ncue(mask)\nx.dim(time)`);
    expect([at(0.1), at(0.1, 2)]).toEqual([51, 255]);
  });

  it('do not move the line an error names', () => {
    expect(errorOf(`${RIG}\nw.dim(nope)`)).toMatch(/^line 4: nope is not defined/);
  });
});

describe('a stray closing brace', () => {
  it('is an error, not the end of the scene', () => {
    expect(errorOf(`${RIG}w.dim(1)\n}\nx.dim(1)\n{`)).toBe('line 4: this } closes nothing. Take it out.');
  });
});

describe('text that is not a pattern', () => {
  it('is described by what is wrong with it', () => {
    expect(errorOf(`${RIG}w.dim('1 [0')`)).toBe("line 3: .dim(): the pattern '1 [0' has a [ that is never closed");
    expect(errorOf(`${RIG}w.dim('<1 0'.fast(2))`)).toBe("line 3: the pattern '<1 0' has a < that is never closed");
    expect(errorOf(`${RIG}w.dim(sine.fast('1 0]'))`)).toContain("the pattern '1 0]' has a ] with no [ before it");
    expect(errorOf(`${RIG}w.dim(mini(''))`)).toContain('this one is empty');
    expect(errorOf(`${RIG}w.dim('1 = 0'.fast(2))`)).toContain("the pattern '1 = 0' has a = where a step");
    expect(errorOf(`${RIG}w.dim('1*'.fast(2))`)).toContain("the pattern '1*' stops short");
  });
});

describe('functions that count steps', () => {
  it('stepcat and timeCat count the steps of quoted patterns', () => {
    const fifths = [0.1, 0.3, 0.5, 0.7, 0.9];
    for (const name of ['stepcat', 'timecat', 's_cat']) {
      run(`${RIG}w.dim(${name}('1 0', '1 0.4 0'))`);
      expect(over(fifths), name).toEqual([255, 0, 255, 102, 0]);
    }
    run(`${RIG}w.dim(timeCat([3, '1 0'], [1, '0.4']))`);
    expect(over([0.1, 0.5, 0.9])).toEqual([255, 0, 102]);
  });

  it('squeeze takes quoted patterns, and bare pick says how to choose', () => {
    run(`${RIG}w.dim(squeeze('0 1', ['1 0', '0.4']))`);
    expect(over([0.1, 0.3, 0.7])).toEqual([255, 0, 102]);
    expect(errorOf(`${RIG}w.dim(pick('<0 1>', ['1 0', '0 1']))`)).toContain("'<0 1>'.pick(['1 0', '0 1'])");
  });
});

describe('tempo calls', () => {
  it("take Strudel's other spellings", () => {
    run('setCpm(30)');
    expect(core.getBPM()).toBe(120);
    run('setCps(0.4)');
    expect(core.getBPM()).toBe(96);
    run('setbpm(100)');
    expect(core.getBPM()).toBe(100);
  });

  it('refuse a pattern rather than ignoring it', () => {
    expect(errorOf("setcpm('<30 60>')")).toContain('setcpm() takes one number, as in setcpm(30)');
    expect(errorOf('setBPM(sine)')).toContain('setBPM() takes one number, as in setBPM(124)');
    expect(core.getBPM()).toBe(120);
  });
});

describe('a faded pattern', () => {
  it('still answers to what works on each step', () => {
    run(`${RIG}w.dim('1 - - -'.fadeOut(1).ply(2))\nx.dim('1 - - -'.ply(2).fadeOut(1))`);
    const ts = [0.05, 0.15, 0.3, 0.4, 0.6];
    expect(over(ts)[0]).toBe(255);
    expect(over(ts)).toEqual(over(ts, 2));
    run(`${RIG}w.dim('1'.fadeOut(1).clip(0.5))\nx.dim('1'.clip(0.5).fadeOut(1))`);
    expect(over(ts)).toEqual(over(ts, 2));
    run(`${RIG}w.dim('1 - - -'.fadeOut(1).every(1, ply(2)))\nx.dim('1 - - -'.ply(2).fadeOut(1))`);
    expect(over(ts)).toEqual(over(ts, 2));
  });

  it("is made by adsr as a change, and by Strudel's short names", () => {
    run(`${RIG}w.dim('1'.every(1, adsr('0:0.5:0.2:0')))\nx.dim('1'.dec(0.5).sus(0.2))`);
    expect(at(0.9)).toBe(51);
    expect(over([0.05, 0.1, 0.9])).toEqual(over([0.05, 0.1, 0.9], 2));
    run(`${RIG}w.dim(adsr(0, 0, 0.4, 0))`);
    expect(at(0.5)).toBe(102);
  });
});

describe('a name that is nearly right', () => {
  it('is matched with what a light answers to before what a pattern does', () => {
    expect(errorOf(`${RIG}w.dmi(1)`)).toContain('Did you mean w.dim(…)?');
    expect(errorOf(`${RIG}w.din(1)`)).toContain('Did you mean w.dim(…)?');
    expect(errorOf("const p = fixture(1, 'rgb')\np.rd(1)")).toContain('Did you mean p.red(…)?');
  });

  it('is never matched with a method for sound', () => {
    expect(errorOf(`${RIG}w.dim(sine.clp(0.5))`)).toContain('Did you mean sine.clip(…)?');
    expect(errorOf(`${RIG}w.dim(sine.shift(1))`)).not.toContain('fshift');
  });

  it('is matched with the names the scene declares', () => {
    expect(errorOf('const wash = fixture(1, \'rgb\')\nwahs.red(1)')).toContain('Did you mean wash?');
  });

  it('sends a pattern method back to a pattern', () => {
    expect(errorOf(`${RIG}w.fast(2)`)).toContain("wash.dim('1 0'.fast(…))");
    expect(errorOf(`${RIG}const f = (p) => p.fast(2)\nw.dim(f('1 0'))`)).toContain('write mini(p).fast(…)');
  });
});

describe('a method for sound', () => {
  it('is said to do nothing, whichever of the several hundred it is', () => {
    expect(run(`${RIG}w.dim('1 0'.drive(1))`).warning).toContain('.drive() shapes sound in Strudel');
    expect(run(`${RIG}w.dim('1 0'.fadeOutTime(2))`).warning).toContain('.fadeOut(beats)');
  });

  it('is not said of what a light uses', () => {
    for (const used of ['gain(0.5)', 'velocity(0.5)', 'clip(0.5)', 'attack(0.1)', 'echo(3, 0.125, 0.5)', 'hurry(2)', 'stut(3, 0.5, 0.125)']) {
      expect(run(`${RIG}w.dim('1 0'.${used})`).warning, used).toBeUndefined();
    }
  });
});

describe('a register() in a run that fails', () => {
  const scene = (body: string, rest = ''): string =>
    `register('zzdip', p => ${body})\nch(1, mini('1').sometimesBy(1, x => x.zzdip()))\n${rest}`;

  it('leaves the playing scene with the body it had', () => {
    run(scene('p.mul(0.5)'));
    core.tick(0.1);
    expect(core.getUniverseBuffer(0)[0]).toBe(128);
    expect(core.evalCode(scene('p.mul(0)', 'nope()')).success).toBe(false);
    core.tick(0.2);
    expect(core.getUniverseBuffer(0)[0]).toBe(128);
    run(scene('p.mul(0)'));
    core.tick(0.3);
    expect(core.getUniverseBuffer(0)[0]).toBe(0);
  });

  it('does the same for one that takes an argument', () => {
    const cut = (by: string, rest = ''): string =>
      `register('zzcut', (n, p) => p.mul(n).mul(${by}))\nch(1, mini('1').sometimesBy(1, x => x.zzcut(0.5)))\n${rest}`;
    run(cut('1'));
    core.evalCode(cut('0', 'nope()'));
    core.tick(0.2);
    expect(core.getUniverseBuffer(0)[0]).toBe(128);
  });
});

describe('looks a pattern chooses, over what is set around them', () => {
  const at = (t: number, channels: number): number[] => {
    core.tick(t);
    return [...core.getUniverseBuffer(0)].slice(0, channels);
  };

  it('reads what the scene set where a look has nothing to say, as its button does', () => {
    const scene = "const w = fixture(1, 'dim-rgbw')\nw.dim(0.5)\n"
      + 'function verse() { w.dim(1); w.color(red) }\nfunction chorus() { w.color(blue) }\n';
    const warning = run(`${scene}cue({ verse, chorus }, mini('<verse chorus>'))`).warning;
    const verse = at(0.1, 5);
    const chorus = at(1.1, 5);
    expect(warning).toBeUndefined();
    run(`${scene}cue({ verse, chorus })`);
    core.selectCue('chorus');
    run(`${scene}cue({ verse, chorus })`);
    expect(at(1.1, 5)).toEqual(chorus);
    expect(chorus[0]).toBe(128);
    expect(verse[0]).toBe(255);
  });

  it('scales the colour set around them', () => {
    run("const s = rgbStrip(1, 1)\ns.color(red)\nfunction a() { s.each(() => 0.5) }\nfunction b() { s.color(blue) }\n"
      + "cue({ a, b }, mini('<a b>'))");
    expect(at(0.1, 3)).toEqual([128, 0, 0]);
    expect(at(1.1, 3)).toEqual([0, 0, 255]);
  });

  it('goes dark for the look that says hush(), and only for that one', () => {
    run("const s = rgbStrip(1, 1)\ns.color(green)\nch(9, 1)\nfunction verse() { ch(8, 1) }\nfunction out() { hush() }\n"
      + "cue({ verse, out }, mini('<verse out>'))");
    expect(at(0.1, 9)).toEqual([0, 255, 0, 0, 0, 0, 0, 255, 255]);
    expect(at(1.1, 9)).toEqual(new Array(9).fill(0));
  });

  it('lights what a look writes after its hush()', () => {
    run("const w = fixture(1, 'dim-rgbw')\nw.dim(0.2)\nfunction a() { hush(); w.color(red) }\nfunction b() { w.color(blue) }\n"
      + "cue({ a, b }, mini('<a b>'))");
    expect(at(0.1, 2)).toEqual([255, 255]);
    expect(at(1.1, 1)).toEqual([51]);
  });

  it('keeps a choice of looks inside a look', () => {
    run('function a() { ch(1, 1) }\nfunction b() { ch(2, 1) }\n'
      + "function verse() { cue({ a, b }, mini('<a b>')); ch(3, 1) }\nfunction chorus() { ch(4, 1) }\n"
      + "cue({ verse, chorus }, mini('<verse verse chorus>'))");
    expect(at(0.1, 4)).toEqual([255, 0, 255, 0]);
    expect(at(1.1, 4)).toEqual([0, 255, 255, 0]);
    expect(at(2.1, 4)).toEqual([0, 0, 0, 255]);
  });
});

describe('hush() and what comes after it', () => {
  it('leaves a grand master off the pan, and forgets the colour under a level', () => {
    core.defineFixture('zz-head', {
      name: 'head', manufacturer: 'test', type: 'moving-head', channelCount: 2,
      channels: [{ offset: 0, name: 'pan', type: 'position' }, { offset: 1, name: 'dim', type: 'intensity' }],
    });
    run("const h = fixture(1, 'zz-head')\nconst s = rgbStrip(11, 1)\ns.color(red)\nhush()\n"
      + 'h.pan(0.5)\nh.dim(1)\ns.each(() => 1)\nall(mul(0.5))');
    core.tick(0.1);
    expect([...core.getUniverseBuffer(0)].slice(0, 2)).toEqual([128, 128]);
    expect([...core.getUniverseBuffer(0)].slice(10, 13)).toEqual([128, 128, 128]);
  });
});

describe('live values', () => {
  it('holds a slider to a range that was narrowed under it', () => {
    run("ch(1, slider('zzlv'))");
    core.setControlValue('zzlv', 1);
    run("ch(1, slider('zzlv', 0, 0.2))");
    core.tick(0.1);
    expect(core.getUniverseBuffer(0)[0]).toBe(51);
  });

  it('refuses an all() that gives nothing back', () => {
    const r = core.evalCode('ch(1, 1)\nall(p => { p.mul(0.5) })');
    expect(r.success).toBe(false);
    expect(r.error).toContain('all(mul(0.5))');
  });
});

describe('a MIDI knob inside a pattern', () => {
  it('works in arithmetic and in a list, like a slider', async () => {
    const input: { type: string; onmidimessage: ((e: { data: Uint8Array }) => void) | null } = { type: 'input', onmidimessage: null };
    const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { requestMIDIAccess: async () => ({ inputs: new Map([['a', input]]), onstatechange: null }) },
    });
    const midi = await import('./midi-in.js');
    try {
      await midi.enableMidi();
      input.onmidimessage?.({ data: new Uint8Array([0xb0, 7, 127]) });
      run('ch(1, midi(7).mul(0.5))\nch(2, stack(midi(7), 0))\nch(3, sine.mul(0).add(midi(7)))');
      core.tick(0.1);
      expect([...core.getUniverseBuffer(0)].slice(0, 3)).toEqual([128, 255, 255]);
    } finally {
      midi.resetMidi();
      if (had) Object.defineProperty(globalThis, 'navigator', had);
      else delete (globalThis as Record<string, unknown>).navigator;
    }
  });
});

describe('MIDI pads in a scene', () => {
  it('light a channel, choose a look and choose from a list', async () => {
    const input: { id: string; onmidimessage: ((e: { data: number[] }) => void) | null } = { id: 'a', onmidimessage: null };
    const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { requestMIDIAccess: async () => ({ inputs: new Map([['a', input]]), onstatechange: null }) },
    });
    const midi = await import('./midi-in.js');
    const levels = (): number[] => { core.tick(0.1); return [...core.getUniverseBuffer(0)].slice(0, 3); };
    try {
      await midi.enableMidi();
      run(`low: { ch(2, 0.2) }
high: { ch(2, 1) }
ch(1, pad(36).mul(0.5))
cue(low, high, pads(40, 41))
ch(3, pads(40, 41).pick([0, 1]))`);
      expect(levels()).toEqual([0, 51, 0]);
      input.onmidimessage?.({ data: [0x99, 36, 127] });
      input.onmidimessage?.({ data: [0x99, 41, 127] });
      expect(levels()).toEqual([128, 255, 255]);
      input.onmidimessage?.({ data: [0x89, 36, 0] });
      expect(levels()).toEqual([0, 255, 255]);
    } finally {
      midi.resetMidi();
      if (had) Object.defineProperty(globalThis, 'navigator', had);
      else delete (globalThis as Record<string, unknown>).navigator;
    }
  });

  it('leave their names for a scene that wants them', () => {
    run("const pad = fixture(1, 'dim')\npad.dim(1)");
    core.tick(0.1);
    expect(core.getUniverseBuffer(0)[0]).toBe(255);
  });
});

describe('smooth()', () => {
  const rgb = (t: number): number[] => { core.tick(t); return [...core.getUniverseBuffer(0)].slice(0, 3); };

  it('crosses from one colour to the next, quoted or as values', () => {
    for (const colours of ["smooth('red blue')", "'red blue'.smooth()", 'cat(red, blue).fast(2).smooth()']) {
      run(`const w = fixture(1, 'rgb')\nw.color(${colours})`);
      expect(rgb(0.001)[0], colours).toBeGreaterThan(250);
      const [r, g, b] = rgb(0.25);
      expect(Math.abs(r - 128) + g + Math.abs(b - 128), colours).toBeLessThan(6);
      expect(rgb(0.501)[2], colours).toBeGreaterThan(250);
    }
  });

  it('glides a head, and leaves the name free for a scene to use', () => {
    run("const h = fixture(1, 'moving-head-basic')\nh.pan(smooth('0 1'))");
    core.tick(0.25);
    expect([...core.getUniverseBuffer(0)].some((v) => Math.abs(v - 128) <= 2)).toBe(true);
    run('const smooth = 0.5\nconst open = 1\nch(1, smooth)\nch(2, open)');
    expect(rgb(0.1).slice(0, 2)).toEqual([128, 255]);
  });
});

describe('flux()', () => {
  it('swaps the halves of a group every bar', () => {
    run("const g = group(fixture(1, 'dim'), fixture(2, 'dim'))\ng.dim('1'.flux(mul(0.2)))");
    const pair = (t: number): number[] => { core.tick(t); return [...core.getUniverseBuffer(0)].slice(0, 2); };
    expect(pair(0.1)).toEqual([255, 51]);
    expect(pair(1.1)).toEqual([51, 255]);
    expect(pair(2.1)).toEqual([255, 51]);
  });
});

describe('a stack with a part that fails', () => {
  it('is reported, not quietly missing a part', () => {
    run("ch(1, stack(sine, sine.fmap(() => { throw new Error('boom') })))");
    core.tick(0.1);
    expect(core.getQueryFailures()[0]?.message).toContain('boom');
  });
});

describe("Strudel's inputs", () => {
  it('are answered with what gobo reads', () => {
    expect(errorOf("const cc = midin('nano')\nch(1, cc(0))")).toContain('midi(number)');
    expect(errorOf("const cc = await midin('nano')\nch(1, cc(0))")).toContain('line 1: a MIDI fader is midi(number)');
    expect(errorOf('const p = gamepad(0)')).toContain('does not read a gamepad');
    expect(errorOf("await initHydra()\nch(1, 1)")).toContain('Hydra');
  });
});

describe('settings chain', () => {
  const LIGHTS: Array<[string, string, string]> = [
    ['a fixture', "fixture(1, 'dim-rgb')", ".color('red').dim('1 0')"],
    ['an rgb strip', 'rgbStrip(1, 4)', ".color('red').each('1 0')"],
    ['an rgbw strip', 'rgbwStrip(1, 4)', ".color('red').white(0.5)"],
    ['a mono strip', 'monoStrip(1, 4)', '.fill(0.5).pixel(0, 1)'],
    ['a group', "group(fixture(1, 'dim-rgb'), fixture(5, 'rgb'))", ".color('red').each('1 0')"],
    ['the pixels of a fixture', 'group(rgbStrip(1, 2), rgbStrip(7, 2))', '.color(red).red(0.5)'],
  ];
  const frame = (): number[] => {
    core.tick(0.1);
    return [...core.getUniverseBuffer(0).slice(0, 24)];
  };

  it.each(LIGHTS)('on %s, the same as one to a line', (_what, make, chain) => {
    run(`const w = ${make}\nw${chain.replace(/\)\./g, ')\nw.')}`);
    const apart = frame();
    expect(Math.max(...apart)).toBeGreaterThan(0);
    run(`const w = ${make}\nw${chain}`);
    expect(frame()).toEqual(apart);
    run(`const w = ${make}${chain}`);
    expect(frame()).toEqual(apart);
  });

  it('through off, full, solo and viz, and across lines', () => {
    run("const w = fixture(1, 'dim-rgb')\nw.viz('meter')\n  .full()\n  .color(red)\n  .solo()\n  .dim(0.5)");
    expect(at(0.1)).toBe(128);
    expect(at(0.1, 2)).toBe(255);
    expect(at(0.1, 3)).toBe(0);
  });

  it('keeps the light when it is named after a chain', () => {
    run("const w = fixture(1, 'dim-rgb').color('red')\nconst rig = group(w)\nrig.dim(1)");
    expect(at(0.1)).toBe(255);
    expect(at(0.1, 2)).toBe(255);
  });

  it('leaves a method with an answer of its own alone', () => {
    run("const s = rgbStrip(1, 4)\ns.chase(red).fast(2).viz('strip')");
    expect(core.getVizEntries().length).toBe(1);
    run("const w = fixture(1, 'dim-rgb')\nif (!Array.isArray(w.channels())) throw new Error('channels')");
  });
});

describe('what people type for a colour', () => {
  const W = "const w = fixture(1, 'dim-rgb')\n";

  it('takes hex colours as the steps of a pattern', () => {
    run(`${W}w.color('<#f00 #00ff00>').dim(1)`);
    expect([at(0.1, 2), at(0.1, 3), at(1.1, 2), at(1.1, 3)]).toEqual([255, 0, 0, 255]);
  });

  it('finds a misspelt colour that waits for a later bar', () => {
    expect(errorOf(`${W}w.color(mini('<red blue tomatto>'))`)).toContain('"tomatto" is not a colour');
    expect(errorOf("const s = rgbStrip(1, 4)\ns.each('<red blue tomatto>')")).toContain('"tomatto" is not a colour');
  });

  it('answers the words that are not colours here', () => {
    expect(errorOf(`${W}w.color('red black')`)).toContain('A rest is dark');
    expect(errorOf(`${W}w.color('warm')`)).toContain('.temp(2700)');
    expect(errorOf(`${W}w.color('rgb(255, 0, 0)')`)).toContain('.color(1, 0.4, 0)');
    expect(errorOf(`${W}w.color(rgb(1, 0, 0))`)).toContain('the address comes first');
    expect(errorOf(`${W}w.color('red').hue(0.5)`)).toContain('w.color(hue(saw.slow(8)))');
  });
});

describe('a colour in quotes', () => {
  const frame = (code: string): number[] => {
    run(code);
    core.tick(0.1);
    return [...core.getUniverseBuffer(0).slice(0, 32)];
  };

  // The editor marks most quoted patterns before a run, and not all of them,
  // so the engine has to read every one as written.
  it.each(['rgbStrip(1, 8, 0, { columns: 4 })', 'rgbwStrip(1, 8, 0, { columns: 4 })'])('paints on %s what the bare name does', (make) => {
    for (const call of ['color(C)', 'fill(C)', 'pixel(1, C)', 'pixelXY(1, 1, C)', 'row(1, C)', 'column(1, C)', 'each(C)', 'eachXY(C)', 'chase(C)']) {
      const bare = frame(`const s = ${make}\ns.${call.replace('C', 'red')}`);
      expect(Math.max(...bare), call).toBeGreaterThan(0);
      for (const spelt of ["'red'", "'#ff0000'", "mini('red')"]) {
        expect(frame(`const s = ${make}\ns.${call.replace('C', spelt)}`), `${call} ${spelt}`).toEqual(bare);
      }
    }
  });

  it('leaves a level in quotes a level, and names a word that is neither', () => {
    expect(frame("const s = rgbStrip(1, 2)\ns.pixel(0, '1 0')").slice(0, 6)).toEqual([255, 255, 255, 0, 0, 0]);
    expect(errorOf("const s = rgbStrip(1, 2)\ns.pixel(0, 'redd')")).toContain('"redd" is not a colour');
  });
});

describe('what people type for everything else', () => {
  const W = "const w = fixture(1, 'dim-rgb')\n";

  it('is answered with what gobo has', () => {
    expect(errorOf(`${W}w.gain(0.5)`)).toContain('.dim()');
    expect(errorOf(`${W}w.on()`)).toContain('.full()');
    expect(errorOf(`${W}w.dim('1 0')._scope()`)).toContain("wash.dim('1 0'.scope())");
    expect(errorOf('bpm(120)')).toContain('setBPM(120)');
    expect(errorOf("import x from 'y'")).toBe('line 1: a scene imports nothing: everything in the docs is already here, so take this line out.');
    expect(errorOf("fixture(1, 'dimrgb')")).toContain('Did you mean "dim-rgb"?');
    expect(errorOf("ch(1, '1 0').slow(2)")).toContain("ch(1, '1 0'.slow(…))");
    expect(errorOf('const s = rgbStrip(1, 4)\ns[0].color(red)')).toContain('strip.pixel(0, red)');
  });

  it('a named slider takes its options without a range', () => {
    run(`${W}w.color(red).dim(slider('mood', { start: 0.4 }))`);
    expect(at(0.1)).toBe(102);
  });
});

describe('what a first scene gets wrong', () => {
  const cases: Array<[string, RegExp]> = [
    ['fixture(1, rgb)', /goes in quotes, as in fixture\(1, 'rgb'\)/],
    ['fixture(1, dim-rgb)', /goes in quotes/],
    ["fixture('rgb')", /needs the address set on the light first, as in fixture\(1, "rgb"\)/],
    ["fixture('1', 'dim-rgb')", /a number with no quotes, as in fixture\(1, "dim-rgb"\)/],
    ["fixture(1, 'dim-rbg')", /Did you mean "dim-rgb"/],
    ["fixture(1, 'slimpar')", /Search the fixtures tab/],
    ["wash.dim(1)", /make it first: const wash = fixture\(1, 'rgb'\)/],
    ["wash = fixture(1, 'rgb')", /with const: const wash =/],
    ["const wash = fixture(1, 'rgb')\nwash,color(red)", /after a full stop: wash\.color\(…\)/],
    ["const wash = fixture(1, 'rgb')\nwash.blink(1)", /on and off is a pattern: wash\.dim/],
    ["const wash = fixture(1, 'rgb')\nwash.dim(pulse(wash))", /needs a number or a pattern/],
    ['blackout()', /hush\(\)/],
    ['artnet(1)', /artnet\(\) takes an address in quotes/],
    ['td(9980)', /td\(\) takes an address in quotes, as in td\('localhost'\)/],
    ["sacn('192.168.0.50')", /takes a universe number/],
    ["const wash = fixture(1, 'rgb')\nwash.color(red, 0, 0)", /got a colour\. A colour goes on its own, as in \.color\(red\)/],
    ['wash.color(#ff0000)', /^line 1: a hex colour goes in quotes/],
    ['const pars = []\npars[9].color(red)', /^line 2: \.color\(\) has no light in front of it/],
    ["const wash = fixture(1, 'dim-rgb')\nwash.color(red)('1 0')", /^line 2: wash\.color\(\.\.\.\) is not a function\. Two pairs of brackets in a row need a full stop and a name between them/],
    ["const wash = fixture(1, 'dim-rgb')\nwash('1 0')", /^line 2: wash is not a function\. wash is a light, so say what to set on it: wash\.dim\(1\)\./],
    ["const wash = fixture(1, 'dim-rgb')\nwash.color(red(1))", /^line 2: red is not a function\. red is a colour and takes no brackets: wash\.color\(red\)\./],
    ['const x = 3\nch(1, x(1))', /^line 2: x is not a function\. x is a value and takes no brackets: write x on its own\./],
    ["ch(1, '1 0'(2))", /^line 1: a pattern takes no brackets of its own\. Put a full stop and a name before them, as in '1 0'\.fast\(2\)\./],
    ["ch(1, '1 0'.every(0, fast(2)))", /^line 1: a count here is not a whole number from 1 up, such as the 4 in \.every\(4, …\)/],
    ["ch(1, '1 0'.chunk(0.5, fast(2)))", /^line 1: a count here is not a whole number/],
    ["const wash = fixture(1, 'dim')\nwash.dim('1(0.5,8)')", /in "1\(0\.5,8\)", a count here is not a whole number from 1 up/],
    ['const par = null\npar.color(red)', /^line 2: \.color\(\) has no light in front of it/],
  ];
  it.each(cases)('%s', (code, message) => { expect(errorOf(code)).toMatch(message); });
});

describe('a step that is not a number, inside a pattern that does sums', () => {
  it('is named as what was typed', () => {
    run(`${RIG}w.dim('1 p1'.mul(0.5))`);
    at(0.6);
    expect(core.getQueryFailures()[0]?.message).toBe('"p1" in a pattern is not a number, so that step is dark.');
  });

  it('a count that is a pattern says what is wrong with the step that is 0', () => {
    run(`${RIG}w.dim('1 0'.every('<0 4>', fast(2)))`);
    at(0.1);
    expect(core.getQueryFailures()[0]?.message).toMatch(/^a count here is not a whole number from 1 up/);
  });
});

describe('signals that count in fractions', () => {
  it('open rises over its bars and stays, and close does the opposite', () => {
    run(`${RIG}w.dim(open.slow(4))\nx.dim(close.slow(4))`);
    expect(over([0, 1, 2, 3, 4.5])).toEqual([0, 64, 128, 191, 255]);
    expect(over([0, 1, 2, 3, 4.5], 2)).toEqual([255, 191, 128, 64, 0]);
  });
});
