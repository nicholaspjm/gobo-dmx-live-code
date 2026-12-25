/** Moving lights between a scene and my rig, as text. */
import { describe, it, expect } from 'vitest';

import { lightsOf, withRig } from './rig.js';

const RIG = [
  'artnet(\'192.168.1.50\')',
  'setcpm(31)',
  "defineFixture('mine', { name: 'mine' })",
  'const first = 20',
  "const wash = fixture(1, 'dim-rgb')   // stage left",
  "const spot = fixture(first, 'mine')",
  'const both = group(wash, spot)',
  "const spare = fixture(40, 'dim')",
].join('\n');

describe('taking the lights out of a scene', () => {
  const SCENE = [
    '// @title Friday',
    'sacn()',
    'const start = 30',
    'const level = 0.5',
    "const par = fixture(1, 'rgb')  // by the door",
    "const bar = rgbStrip(start, 8)",
    'const pars = group(par, bar)',
    'const fader = slider(0.5)',
    'pars.dim(level)',
    'verse: { par.red(1) }',
  ].join('\n');

  it('takes the patch, what it is worked out from and the output, and nothing that lights', () => {
    expect(lightsOf(SCENE)).toEqual([
      'sacn()', 'const start = 30', "const par = fixture(1, 'rgb')  // by the door",
      'const bar = rgbStrip(start, 8)', 'const pars = group(par, bar)',
    ]);
  });

  it('leaves out what the rig has', () => {
    expect(lightsOf(SCENE, "sacn()\nconst par = fixture(9, 'rgb')")).toEqual([
      'const start = 30', 'const bar = rgbStrip(start, 8)', 'const pars = group(par, bar)',
    ]);
  });

  it('takes a definition over several lines whole', () => {
    const def = "defineFixture('x', {\n  name: 'x',\n  channels: [],\n})";
    expect(lightsOf(`${def}\nconst a = fixture(1, 'x')\na.dim(1)`)).toEqual([def, "const a = fixture(1, 'x')"]);
  });
});

describe('sending a scene to somebody with another rig', () => {
  it('writes in the lights it uses, and what those need', () => {
    const { code, added } = withRig('// @title Friday\n\nboth.dim(1)', RIG);
    expect(code).toBe([
      '// @title Friday', '', '// my rig', 'setcpm(31)', "defineFixture('mine', { name: 'mine' })", 'const first = 20',
      "const wash = fixture(1, 'dim-rgb')   // stage left", "const spot = fixture(first, 'mine')",
      'const both = group(wash, spot)', '', 'both.dim(1)',
    ].join('\n'));
    expect(added).toBe(6);
  });

  it('finds a light used inside a look', () => {
    expect(withRig('verse: { spare.dim(1) }\ncue(verse)', RIG).code).toContain("const spare = fixture(40, 'dim')");
  });

  it('never sends the output, which is an address in this building', () => {
    expect(withRig('both.dim(1)\nspare.dim(1)', RIG).code).not.toContain('192.168');
  });

  it('leaves a scene with its own lights alone', () => {
    const scene = "const wash = fixture(1, 'rgb')\nwash.red(1)";
    expect(withRig(scene, RIG)).toEqual({ code: scene, added: 0 });
    expect(withRig('par.dim(1)', '').code).toBe('par.dim(1)');
  });

  it('keeps the tempo of a scene that has one', () => {
    expect(withRig('setcpm(20)\nspare.dim(1)', RIG).code).not.toContain('setcpm(31)');
  });

  it('takes a list of lights with whatever fills it', () => {
    const loop = 'for (let i = 0; i < 3; i++) {\n  pars.push(fixture(start + i, \'dim\'))\n}';
    const rig = `const start = 1\nconst pars = []\n${loop}\nconst line = group(pars)\nconst other = fixture(90, 'dim')`;
    expect(withRig('line.dim(1)', rig).code)
      .toBe(`// my rig\nconst start = 1\nconst pars = []\n${loop}\nconst line = group(pars)\n\nline.dim(1)`);
    expect(lightsOf(`${rig}\npars.push(1)\nline.dim(1)`)).toEqual(rig.split(/\n(?! |\})/));
  });

  it('finds lights that were unpacked into names', () => {
    const rig = "const [left, right = 1] = [fixture(1, 'dim'), fixture(2, 'dim')]\nconst { a, b: c } = { a: fixture(3, 'dim'), b: 1 }";
    expect(withRig('right.dim(1)', rig).code).toContain('const [left');
    expect(withRig('right.dim(1)', rig).code).not.toContain('const { a');
    expect(withRig('a.dim(1)\nc', rig).code).toContain('const { a');
    expect(withRig('b.dim(1)', rig).added).toBe(0);
  });

  it('knows a name of the scene\'s own from a light', () => {
    const rig = "const a = fixture(1, 'dim')";
    const own = (use: string): string => `const w = fixture(1, 'rgb')\n${use}`;
    for (const use of [
      '[w].forEach((a) => a.dim(1))', '[w].forEach(a => { a.dim(1) })', 'for (const a of [w]) a.red(1)',
      'function f({ a }) { return a }', "w.red('a')", 'w.a', 'w.x({ a: 1 })', '// a', 'try { w } catch (a) { a }', '{ const a = w\n a.red(1) }',
    ]) expect(withRig(own(use), rig).added, use).toBe(0);
    for (const use of ['[a].forEach((b) => b.dim(1))', 'w.x({ a })', 'look: { a.dim(1) }', '`${a}`', '[w].map((a) => 1)\na.dim(1)']) {
      expect(withRig(own(use), rig).added, use).toBe(1);
    }
  });

  it('says so when the two disagree about a name', () => {
    const scene = "const wash = fixture(1, 'rgb')\nboth.dim(1)";
    expect(withRig(scene, RIG)).toEqual({ code: scene, added: 0, clash: 'wash' });
  });
});
