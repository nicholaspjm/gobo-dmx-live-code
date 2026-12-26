/**
 * Every example in the docs and the hover help, run through the real engine.
 *
 * People copy these. Each one is run on a rig that has a light for every name
 * the docs use, line by line, because most examples show alternatives for one
 * light and running them together would only show the last. A line has to run,
 * and a line that hands a rhythm to a light has to move it: two equal steps
 * side by side are one long step on a dimmer, so a rhythm that works in sound
 * can be a light that is simply on.
 */

import { readdirSync, readFileSync } from 'node:fs';

import { describe, it, expect, beforeAll, vi } from 'vitest';

import { DOCS } from './docs.js';
import { HELP_ENTRIES } from './help-data.js';
import { canTry, planTry } from './try-example.js';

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
let library: Array<{ id: string; def: Parameters<Core['defineFixture']>[1] }>;

beforeAll(async () => {
  core = await import('@gobo/core');
  await core.initStrudel();
  const dir = new URL('../../../fixtures/', import.meta.url);
  library = readdirSync(dir).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
}, 30_000);

const control = (offset: number, name: string, type = 'control') => ({ offset, name, type });
const FIXTURES: Record<string, object> = {
  'rig-wash': {
    type: 'generic', channelCount: 152, channels: [
      control(0, 'dim', 'intensity'), control(1, 'strobe', 'strobe'),
      control(2, 'red', 'color'), control(3, 'green', 'color'), control(4, 'blue', 'color'), control(5, 'white', 'color'),
      { offset: 6, name: 'pixels', type: 'strip', pixelCount: 48, pixelLayout: 'rgb', columns: 12 },
    ],
  },
  'rig-bar': {
    type: 'generic', channelCount: 38, channels: [
      control(0, 'direction'), control(1, 'speed'), control(4, 'dim', 'intensity'), control(5, 'strobe', 'strobe'),
      { offset: 6, name: 'pixels', type: 'strip', pixelCount: 8, pixelLayout: 'rgbw' },
    ],
  },
  'rig-head': {
    type: 'moving-head', channelCount: 8, channels: [
      control(0, 'pan', 'position'), control(1, 'tilt', 'position'), control(2, 'dim', 'intensity'),
      { ...control(3, 'color', 'color'), slots: [{ name: 'open', value: 0 }, { name: 'red', from: 10, to: 19 }, { name: 'blue', from: 20, to: 29 }, { name: 'green', from: 30, to: 39 }] },
      { ...control(4, 'gobo'), slots: [{ name: 'open', value: 0 }, { name: 'dots', value: 20 }, { name: 'star', value: 40 }] },
      { ...control(5, 'prism'), slots: [{ name: 'open', value: 0 }, { name: '3-facet', value: 40 }] },
      control(6, 'zoom'),
    ],
  },
  'my-wash': {
    type: 'generic', channelCount: 150, channels: [
      control(0, 'dim', 'intensity'), { offset: 2, name: 'pixels', type: 'strip', pixelCount: 48, pixelLayout: 'rgb', columns: 12 },
    ],
  },
};

const four = (at: number, id: string, step: number, n: number) =>
  `group(${Array.from({ length: n }, (_, i) => `fixture(${at + i * step}, '${id}', 3)`).join(', ')})`;

/** A light for every name the docs use, on a universe no example writes to. */
const RIG: Record<string, string> = {
  wash: "fixture(1, 'rig-wash', 4)",
  washA: "fixture(10, 'dim-rgbw', 3)", washB: "fixture(20, 'dim-rgbw', 3)", washC: "fixture(30, 'dim-rgbw', 3)",
  spot: "fixture(40, 'dim-rgbw', 3)", strb: "fixture(50, 'strobe', 3)",
  par: "fixture(60, 'rgb', 3)", myPar: "fixture(70, 'rgba', 3)",
  bar: "fixture(80, 'rig-bar', 3)", head: "fixture(120, 'rig-head', 3)",
  strip: 'rgbStrip(130, 10, 3)', grid: 'rgbStrip(170, 48, 3, { columns: 12 })',
  seg: 'monoStrip(320, 8, 3)', cells: 'monoStrip(330, 8, 3)',
  head1: "fixture(340, 'moving-head-basic', 3)", head2: "fixture(350, 'moving-head-basic', 3)",
  head3: "fixture(360, 'moving-head-basic', 3)", head4: "fixture(370, 'moving-head-basic', 3)",
  pars: four(380, 'dim-rgbw', 6, 4), heads: four(410, 'moving-head-basic', 10, 3), rig: four(440, 'dim-rgbw', 10, 3),
  warm: '[amber, orange, red]', sparse: "mini('1 0 1 0')", busy: "mini('1 0 1 1')",
};

/** Lines that are meant to be refused, or that need something a test lacks. */
const NOT_RUN: RegExp[] = [
  /\busb\(/, /\bmidi\(/, /\/\* … \*\//, /refused/,
  /^\{ (offset|name):/m,   // one channel entry, shown out of its definition
];

interface Unit { from: string; code: string }

function units(): Unit[] {
  const examples: Array<[string, string]> = [];
  for (const s of DOCS) for (const e of s.entries) if (e.example) examples.push([`${s.title} / ${e.name}`, e.example]);
  for (const e of HELP_ENTRIES) if (e.example) examples.push([`help: ${e.label}`, e.example]);
  const out: Unit[] = [];
  for (const [from, code] of examples) {
    const lines = code.split('\n');
    // A call or a block that spans lines is one piece of code.
    if (lines.length === 1 || /[{`[(,]\s*(\/\/.*)?$/m.test(code)) { out.push({ from, code }); continue; }
    const shared = lines.filter((l) => /^\s*(const|let|for|register|setBPM|defineFixture)\b/.test(l));
    for (const l of lines) {
      if (l.trim() === '' || /^\s*(\/\/|(const|let|for)\b)/.test(l)) continue;
      out.push({ from, code: [...shared.filter((s) => s !== l), l].join('\n') });
    }
  }
  return out.filter((u) => !NOT_RUN.some((re) => re.test(u.code)));
}

function run(code: string): { error?: string } {
  core.clearDefs();
  for (const f of library) core.defineFixture(f.id, f.def);
  for (const [id, def] of Object.entries(FIXTURES)) {
    core.defineFixture(id, { name: id, manufacturer: 'test', ...def } as Parameters<Core['defineFixture']>[1]);
  }
  const declared = new Set([...code.matchAll(/^\s*(?:const|let)\s+(\w+)/gm)].map((m) => m[1]));
  const rig = Object.entries(RIG).filter(([name]) => !declared.has(name)).map(([name, light]) => `const ${name} = ${light}`);
  const r = core.evalCode(`${rig.join('\n')}\n${code}`);
  return r.success ? {} : { error: r.error };
}

/** Whether any channel changes over nine bars, long enough for "every eighth". */
function moves(): boolean {
  let first: string | null = null;
  for (let t = 0.011; t < 9; t += 0.061) {
    core.tick(t);
    const now = [...core.getAllUniverses().values()].map((buf) => buf.join()).join('|');
    if (first === null) first = now;
    else if (now !== first) return true;
  }
  return false;
}

/** A setter handed a quoted rhythm: more than one step, or a repeat. */
const RHYTHM = /\.\w+\((?:mini\(|m\()?(['"`])[^'"`]*(?:[^\s'"`]\s+[^\s'"`]|\*|\()[^'"`]*\1/;

describe('add to scene', () => {
  const channelsOf = (id: string) => core.findFixtureDef(id)?.channelCount;
  const scene = "const wash = fixture(1, 'dim-rgbw')\nconst par1 = fixture(6, 'dim-rgbw')\nwash.red('1 0')\n";

  function added(example: string, doc: string): string | null {
    const plan = planTry(example, doc, channelsOf);
    return plan.ok ? `${doc}\n${plan.patch}\n${plan.code}\n` : null;
  }

  function runs(code: string): string | undefined {
    core.clearDefs();
    for (const f of library) core.defineFixture(f.id, f.def);
    return core.evalCode(code).error;
  }

  const tryable = DOCS.flatMap((s) => s.entries).filter((e) => e.example !== undefined && canTry(e.example));

  it('covers most of the examples that name a light', () => {
    expect(tryable.length).toBeGreaterThan(100);
  });

  it('every example with the button runs from an empty scene', () => {
    const broken = tryable
      .map((e) => ({ name: e.name, code: added(e.example!, '')!, error: runs(added(e.example!, '')!) }))
      .filter((e) => e.error);
    expect(broken.map((e) => `${e.name}\n${e.code}\n    ${e.error}`)).toEqual([]);
  });

  it('patches clear of the lights already in the scene, and keeps their names', () => {
    const code = added('pars.dim(1)', scene)!;
    expect(code).toContain("const par2 = fixture(11, 'dim-rgbw')");
    expect(code).toContain('const pars = group(par2, par3, par4, par5)');
    expect(code.match(/const par1 /g)).toHaveLength(1);
    expect(runs(code)).toBeUndefined();
  });

  it('moves a light the example patches itself', () => {
    expect(added("const lamp = fixture(1, 'rgb')\nlamp.red(1)", scene)).toContain("const lamp = fixture(11, 'rgb')");
  });

  it('says so when the example would declare a name twice', () => {
    expect(planTry("const wash = rgbStrip(1, 8)", scene, channelsOf)).toMatchObject({ ok: false });
  });
});

describe('the examples in the docs and the help', () => {
  it('all run, on a rig that has the lights they name', () => {
    const broken = units().map((u) => ({ ...u, ...run(u.code) })).filter((u) => u.error);
    expect(broken.map((u) => `${u.from}\n    ${u.code}\n    ${u.error}`)).toEqual([]);
  }, 30_000);

  it('a rhythm handed to a light changes the light', () => {
    const still = units().filter((u) => RHYTHM.test(u.code) && !run(u.code).error && !moves());
    expect(still.map((u) => `${u.from}\n    ${u.code}`)).toEqual([]);
  }, 30_000);
});
