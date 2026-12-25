/**
 * My rig: lights every scene has without patching them.
 *
 * What these pin is who wins. The rig is out of sight while a scene is on
 * screen, so it must never light anything, never take a channel a scene patches
 * for itself, and never shift the line an error is reported on.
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

type Core = typeof import('./index.js');
let core: Core;

beforeAll(async () => {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  core = await import('./index.js');
  await core.initStrudel();
}, 30_000);

beforeEach(() => {
  core.clearDefs();
  core.resetCues();
  core.resetControls();
  core.setBPM(120);
});

const RIG = [
  '// the room',
  "const wash = fixture(1, 'dim')",
  "const spot = fixture(2, 'dim')",
  'const both = group(wash, spot)',
].join('\n');

function run(code: string, rig = RIG): { warning?: string } {
  const r = core.evalCode(code, { rig });
  if (!r.success) throw new Error(r.error);
  return r;
}
function errorOf(code: string, rig = RIG): string {
  const r = core.evalCode(code, { rig });
  expect(r.success, 'expected the scene to fail').toBe(false);
  return r.error ?? '';
}
function at(ch: number, t = 0): number {
  core.tick(t);
  return core.getUniverseBuffer(0)[ch - 1];
}
const sims = (): string[] => core.getSimFixtures().map((s) => `${s.universe}:${s.startChannel}`);

describe('my rig', () => {
  it('gives a scene its lights', () => {
    run('wash.dim(1)\nboth.dim(0.5)');
    expect(at(1)).toBe(128);
    expect(at(2)).toBe(128);
    expect(sims()).toEqual(['0:1', '0:2']);
  });

  it('changes nothing when it is empty', () => {
    expect(errorOf('wash.dim(1)', '  \n')).toMatch(/^line 1: wash is not defined/);
  });

  it('keeps the scene lines as they are in the editor', () => {
    expect(errorOf('wash.dim(1)\n\nnope.dim(1)')).toMatch(/^line 3: nope is not defined/);
    expect(errorOf('wash.dim(1)\nconst = 3')).not.toMatch(/my rig/);
  });

  it('says when the mistake is in the rig, and on which of its lines', () => {
    expect(errorOf('wash.dim(1)', `${RIG}\nnope.dim(1)`)).toMatch(/^my rig, line 5: nope is not defined/);
    expect(errorOf('wash.dim(1)', 'const wash = fixture(1')).toMatch(/^my rig/);
    expect(errorOf('hit()', `${RIG}\nfunction hit() {\n  wash.nope(1)\n}`)).toMatch(/^my rig, line 6: /);
  });

  it('lets a scene have its own light by the same name', () => {
    run("const wash = fixture(10, 'dim')\nwash.dim(1)");
    expect(at(10)).toBe(255);
    expect(at(1)).toBe(0);
    expect(sims()).toEqual(['0:1', '0:2', '0:10']);
  });

  it('gives a scene the address it patches, without a word', () => {
    const { warning } = run("const other = fixture(1, 'rgb')\nother.red(1)");
    expect(warning).toBeFalsy();
    expect(at(1)).toBe(255);
    expect(sims()).toEqual(['0:1']);
    expect(core.getSimFixtures()[0].channelCount).toBe(3);
  });

  it('still refuses two lights on one channel inside the rig, and inside the scene', () => {
    expect(errorOf('', `${RIG}\nconst c = fixture(2, 'dim')`)).toMatch(/^my rig, line 5: .*overlaps/);
    expect(errorOf("const a = fixture(5, 'dim')\nconst b = fixture(5, 'dim')")).toMatch(/^line 2: .*overlaps/);
  });

  it('may not light anything', () => {
    expect(errorOf('spot.dim(1)', `${RIG}\nwash.dim(1)`)).toMatch(/^my rig says what the lights are/);
    expect(errorOf('spot.dim(1)', `${RIG}\nall(mul(0.5))`)).toMatch(/^my rig says what the lights are/);
  });

  it('may not hold a slider', () => {
    expect(errorOf('spot.dim(1)', `${RIG}\nconst level = slider(0.5)`)).toMatch(/slider/);
  });

  it('leaves the running scene alone when it fails', () => {
    run('wash.dim(1)');
    errorOf('wash.dim(0)', `${RIG}\nnope()`);
    expect(at(1)).toBe(255);
  });

  it('carries fixture definitions, helpers, new words and the tempo', () => {
    run("mine.dim(level)\nspot.dim('1'.half())", [
      "defineFixture('mine', { manufacturer: 'me', name: 'mine', type: 'dimmer', channelCount: 1, channels: [{ offset: 0, name: 'dim', type: 'intensity' }] })",
      "const mine = fixture(7, 'mine')",
      "const spot = fixture(2, 'dim')",
      'const level = 0.5',
      "register('half', function (pat) { return pat.mul(0.5) })",
      'setcpm(20)',
    ].join('\n'));
    expect(at(7)).toBe(128);
    expect(at(2)).toBe(128);
    expect(core.getBPM()).toBe(80);
  });

  it('chains on a rhythm named in the rig', () => {
    run('wash.dim(kick.fast(2))', `${RIG}\nconst kick = '1 0'`);
    expect(at(1, 0.1)).toBe(255);
    expect(at(1, 0.3)).toBe(0);
    expect(at(1, 0.6)).toBe(255);
  });

  it('lets a scene name its own tempo over it', () => {
    run('setcpm(30)\nwash.dim(1)', `setcpm(20)\n${RIG}`);
    expect(core.getBPM()).toBe(120);
  });

  it('runs looks written in the scene', () => {
    run('verse: { wash.dim(1) }\nchorus: { spot.dim(1) }\ncue(verse, chorus)');
    expect(at(1)).toBe(255);
    expect(at(2)).toBe(0);
  });

  it('is checked for spelling mistakes without being run', () => {
    expect(core.rigProblem(RIG)).toBeNull();
    expect(core.rigProblem(`${RIG}\nconst red = 1`)).toMatch(/^my rig/);
  });
});

describe('a light of the rig that gave way', () => {
  const HEAD = "const head = fixture(1, 'moving-head-basic')";

  it('does not stop a blackout from being dark', () => {
    run("const a = fixture(1, 'dim-rgb')\na.color(red)\na.dim(1)", HEAD);
    expect(at(1)).toBe(255);
    expect(core.getAimChannels(0)).toEqual([]);
    core.darkenUniverses();
    expect([...core.getUniverseBuffer(0)].every((v) => v === 0)).toBe(true);
  });

  it('still keeps the heads that are left where they point', () => {
    run("const a = fixture(1, 'dim-rgb')\na.dim(1)\nother.pan(0.5)", `${HEAD}\nconst other = fixture(40, 'moving-head-basic')`);
    expect(core.getAimChannels(0).length).toBeGreaterThan(0);
    expect(core.getAimChannels(0).every((c) => c >= 40)).toBe(true);
  });

  it('turns nothing on', () => {
    expect(run("const a = fixture(1, 'rgb')\na.green(1)", "const w = fixture(1, 'dim-rgb')").warning).toBeUndefined();
    expect([1, 2, 3, 4].map((ch) => at(ch))).toEqual([0, 255, 0, 0]);
    run("const a = fixture(1, 'dim-rgb')\na.color(red)\na.dim(1)", HEAD);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((ch) => at(ch))).toEqual([255, 255, 0, 0, 0, 0, 0, 0]);
  });

  it('does not darken the light that took its place', () => {
    run("const a = fixture(1, 'dim')\na.dim(1)\na.solo()", "const w = fixture(1, 'dim')");
    expect(at(1)).toBe(255);
  });

  it('cannot hide a slider in a function', () => {
    expect(errorOf('wash.dim(level())', `${RIG}\nfunction level() { return slider(0.5) }`)).toMatch(/^my rig has a slider/);
    run('wash.dim(1)', `${RIG}\n// slider(1)\nconst note = 'pick(1)'`);
  });
});
