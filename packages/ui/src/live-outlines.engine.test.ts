/**
 * Which characters the editor outlines while a scene plays.
 *
 * Run through the real pattern engine, because the outline is the meeting of
 * two halves: the offsets mini-locations.ts writes into the source, and the
 * ranges Strudel hands back on the steps that are lit.
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';

import { tagLocations } from './mini-locations.js';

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
  core.setLocationCollection(true);
}, 30_000);

beforeEach(() => {
  core.clearDefs();
  core.setBPM(120);
});

const TIMES = [0.05, 0.3, 0.55, 0.8, 1.05, 1.3, 1.55, 1.8];

/** Every channel level over two bars, as one comparable string. */
function levels(code: string): string {
  const r = core.evalCode(code);
  if (!r.success) throw new Error(r.error);
  return TIMES.map((t) => { core.tick(t); return Array.from(core.getUniverseBuffer(0)).join(); }).join('|');
}

/** The text of every range outlined over those times, and where each one is. */
function outlined(source: string, times: number[] = TIMES): Array<{ from: number; text: string }> {
  const r = core.evalCode(tagLocations(source).code);
  if (!r.success) throw new Error(r.error);
  const seen = new Map<string, { from: number; text: string }>();
  for (const t of times) {
    core.tick(t);
    const now = core.getActiveLocations();
    for (let i = 0; i < now.length; i += 2) {
      seen.set(`${now[i]}:${now[i + 1]}`, { from: now[i], text: source.slice(now[i], now[i + 1]) });
    }
  }
  return [...seen.values()];
}

/** Lights every line below can use. The comment is where a stray outline shows. */
const HEAD = "// my set\nconst w = fixture(1, 'dim')\nconst p = fixture(10, 'rgb')\nconst bar = rgbStrip(20, 4)\n";

const PATTERNS: Array<[string, string]> = [
  ['ch()', "ch(5, '1 0')"],
  ['uni()', "uni(0, 5, '1 0')"],
  ['rgb()', "rgb(5, '1 0', 0, '0 1')"],
  ['dim()', "dim(5, '1 0')"],
  ['stack()', "w.dim(stack('1 0', '0 1'))"],
  ['cat()', "w.dim(cat('1 0', '0 1'))"],
  ['seq()', "w.dim(seq('1 0', '0 1'))"],
  ['arrange()', "w.dim(arrange([1, '1 0'], [1, '0 1']))"],
  ['xfade()', "w.dim(xfade('1 0', 0.5, '0 1'))"],
  ['polymeter()', "w.dim(polymeter('1 0', '0 1 1'))"],
  ['.mul()', "w.dim(sine.mul('1 0'))"],
  ['.add()', "w.dim(sine.mul(0.5).add('0.5 0'))"],
  ['.fast()', "w.dim(sine.fast('<1 2>'))"],
  ['.slow()', "w.dim(sine.slow('<1 2>'))"],
  ['.late()', "w.dim(sine.late('<0 0.5>'))"],
  ['.range()', "w.dim(sine.range('<0 0.5>', 1))"],
  ['.segment()', "w.dim(sine.segment('<4 8>'))"],
  ['.struct()', "w.dim(sine.struct('1 0 1'))"],
  ['.pick()', "w.dim('<0 1>'.pick(['1 0', '0 1']))"],
  ['.pick() by name', "w.dim('<a b>'.pick({ a: '1 0', b: '0 1' }))"],
  ['.fill()', "bar.fill('<red blue>')"],
  ['.color()', "p.color('<red blue>')"],
  ['mini() with backticks', 'w.dim(mini(`1 0`))'],
  ['backticks on two lines', 'w.dim(`1 0\n  0 1`)'],
];

describe('the outlined step', () => {
  it.each(PATTERNS)('%s: is inside its quotes, and the light is unchanged', (_name, line) => {
    const source = HEAD + line;
    const plain = levels(source);
    expect(levels(tagLocations(source).code)).toBe(plain);
    const marks = outlined(source);
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) {
      expect(m.from, m.text).toBeGreaterThan(HEAD.length);
      expect(m.text).toMatch(/^[\w.]+$/);
    }
  });

  it('goes out with the rig', () => {
    expect(outlined(`${HEAD}w.dim('1 1')`)).not.toEqual([]);
    expect(core.getActiveLocations().length).toBeGreaterThan(0);
    core.clearDefs();
    expect(core.getActiveLocations()).toEqual([]);
  });

  it('is nowhere for a string that could not be placed', () => {
    // Declared away from the call, so nothing says where it sits. Counting
    // from the top of the file would outline the opening comment.
    const source = `${HEAD}const beat = '1 0'\nw.dim(beat)\nw.dim(stack(beat, beat))\nw.dim(mini('1', beat))`;
    expect(outlined(source)).toEqual([]);
  });

  it('never changes what a line in the reference puts out', async () => {
    const { HELP_ENTRIES } = await import('./help-data.js');
    const lights = [
      "const wash = fixture(1, 'rgbw')", "const spot = fixture(10, 'dim')", 'const bar = rgbStrip(20, 8)',
      "const strip = rgbwStrip(60, 8)", "const par = fixture(100, 'rgb')", 'const rig = group(wash, par)',
      "const w = fixture(110, 'dim')",
    ].join('\n');
    let ran = 0;
    for (const e of HELP_ENTRIES) {
      const source = `${lights}\n${e.example}`;
      let plain: string;
      // Some examples patch lights of their own, or need hardware.
      try { plain = levels(source); } catch { continue; }
      ran++;
      expect(levels(tagLocations(source).code), e.label).toBe(plain);
    }
    expect(ran).toBeGreaterThan(80);
  });

  it('is inside a string in every bundled example', async () => {
    const { EXAMPLES } = await import('./examples.js');
    const { readdirSync, readFileSync } = await import('node:fs');
    const { stripNonCode } = await import('./source-scan.js');
    const dir = new URL('../../../fixtures/', import.meta.url);
    const library = readdirSync(dir).filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { id: string; def: Parameters<typeof core.defineFixture>[1] });
    for (const ex of EXAMPLES) {
      core.clearDefs();
      for (const f of library) core.defineFixture(f.id, f.def);
      const code = stripNonCode(ex.code).join('\n');
      // Blanked in the stripped copy, and not a comment: inside quotes.
      const quoted = (at: number): boolean => {
        const before = code.slice(0, at);
        return ["'", '"', '`'].some((q) => (before.split(q).length - 1) % 2 === 1);
      };
      const bars = Array.from({ length: 160 }, (_, i) => i * 0.1 + 0.01);
      for (const m of outlined(ex.code, bars)) {
        expect(quoted(m.from), `${ex.id}: "${m.text}" at ${m.from}`).toBe(true);
      }
    }
  });
});
