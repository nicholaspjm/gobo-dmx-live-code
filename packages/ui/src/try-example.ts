/**
 * Putting a docs example into the scene.
 *
 * An example is a line or two about a light called wash or strip, and pasted
 * into a scene without one it only says "wash is not defined". So the button
 * beside it adds a light for each name the scene lacks, at free addresses, and
 * then the example. It is all ordinary code, left for ctrl+enter to run.
 *
 * The planning only, with no DOM in it. docs.ts draws the button and main.ts
 * writes the text into the editor.
 */

import { findLights } from './declared-lights.js';
import { namesInUse, nextFreeAddress, pickNames } from './patch-builder.js';
import { stripNonCode } from './source-scan.js';

type ChannelsOf = (fixtureId: string) => number | undefined;

/** One light, or `count` of them in a group that goes by the name. */
interface Stand { id?: string; pixels?: number; make?: 'rgbStrip' | 'monoStrip'; columns?: number; count?: number; each?: string }

/** What stands in for each name the examples use. */
const STANDS: Record<string, Stand> = {
  wash: { id: 'dim-rgbw' }, washA: { id: 'dim-rgbw' }, washB: { id: 'dim-rgbw' }, washC: { id: 'dim-rgbw' },
  spot: { id: 'dim-rgbw' }, par: { id: 'dim-rgbw' }, myPar: { id: 'rgba' }, strb: { id: 'strobe' },
  bar: { id: 'pixel-bar-rgbw-8' }, head: { id: 'moving-head-basic' },
  head1: { id: 'moving-head-basic' }, head2: { id: 'moving-head-basic' },
  head3: { id: 'moving-head-basic' }, head4: { id: 'moving-head-basic' },
  strip: { make: 'rgbStrip', pixels: 10 }, grid: { make: 'rgbStrip', pixels: 48, columns: 12 },
  seg: { make: 'monoStrip', pixels: 8 }, cells: { make: 'monoStrip', pixels: 8 },
  pars: { id: 'dim-rgbw', count: 4, each: 'par' }, rig: { id: 'dim-rgbw', count: 3, each: 'light' },
  heads: { id: 'moving-head-basic', count: 3, each: 'head' },
};

/** Values the examples pass around by name. */
const VALUES: Record<string, string> = {
  warm: '[amber, orange, red]',
  sparse: "mini('1 0 1 0')",
  busy: "mini('1 0 1 1')",
};

/** Examples that need hardware, a fixture nobody has, or are shown as an error. */
const NEEDS_MORE = [
  /\b(?:usb|midi|pads?|artnet|sacn|osc|mock|td|hush|listFixtures)\s*\(/,
  /\bhead\.(?:color|gobo|prism|set|slots)\b/,          // a colour or gobo wheel
  /^\s*\{ (?:offset|name):/m,                          // one entry out of a definition
  /…/, /refused/, /'(?:house-par|my-wash|my-bar)'/,
];

const used = (code: string, name: string): boolean => new RegExp(`(?<![\\w$.])${name}(?![\\w$])`).test(code);

/** Whether an example can go into a scene as it stands and light something. */
export function canTry(example: string): boolean {
  if (NEEDS_MORE.some((re) => re.test(example))) return false;
  const code = stripNonCode(example).join('\n');
  return Object.keys(STANDS).some((name) => used(code, name)) || findLights(example).length > 0;
}

export type TryPlan =
  | { ok: true; patch: string; code: string }
  | { ok: false; error: string };

/** The lines that add `example` to `doc`, or why it cannot go in. */
export function planTry(example: string, doc: string, channelsOf: ChannelsOf): TryPlan {
  const taken = namesInUse(doc);
  const own = namesInUse(example);
  const clash = [...own].find((name) => taken.has(name));
  if (clash !== undefined) {
    return { ok: false, error: `the scene already has something called ${clash}, and this example makes its own` };
  }

  const code = stripNonCode(example).join('\n');
  const names = new Set([...taken, ...own]);
  const lines: string[] = [];
  let patched = doc;
  const add = (line: string): void => { lines.push(line); patched += `\n${line}`; };

  /** The first gap of `size` channels after the lights already patched. */
  const place = (size: number): { at: number; universe: number } => {
    for (let universe = 0; ; universe++) {
      const at = nextFreeAddress(patched, universe, channelsOf);
      if (at + size - 1 <= 512) return { at, universe };
    }
  };

  const addLight = (name: string, s: Stand): void => {
    names.add(name);
    if (s.make !== undefined) {
      const pixels = s.pixels ?? 1;
      const { at, universe } = place(pixels * (s.make === 'rgbStrip' ? 3 : 1));
      const uni = universe === 0 && s.columns === undefined ? '' : `, ${universe}`;
      const shape = s.columns === undefined ? '' : `, { columns: ${s.columns} }`;
      add(`const ${name} = ${s.make}(${at}, ${pixels}${uni}${shape})`);
      return;
    }
    const { at, universe } = place(channelsOf(s.id!) ?? 1);
    add(`const ${name} = fixture(${at}, '${s.id}'${universe === 0 ? '' : `, ${universe}`})`);
  };

  for (const [name, stand] of Object.entries(STANDS)) {
    if (names.has(name) || !used(code, name)) continue;
    if (stand.count !== undefined) {
      const { lights } = pickNames(stand.each!, stand.count, names);
      for (const light of lights) addLight(light, stand);
      names.add(name);
      add(`const ${name} = group(${lights.join(', ')})`);
    } else {
      // Most examples want a plain wash; a few are about the pixels in one.
      addLight(name, name === 'wash' && /\bwash\.pixels\b/.test(code) ? { id: 'atomic-strobe-154ch' } : stand);
    }
  }
  for (const [name, value] of Object.entries(VALUES)) {
    if (!names.has(name) && used(code, name)) add(`const ${name} = ${value}`);
  }

  // A light the example patches itself starts at channel 1 there, which is
  // somebody else's channel in a scene that has lights.
  const moved = example.split('\n').map((line) => {
    const light = findLights(line)[0];
    if (light === undefined || !/^\d+$/.test(light.args[0] ?? '')) return line;
    const universe = light.args[2] ?? '0';
    if (light.kind === 'group' || light.kind === 'screen' || !/^\d+$/.test(universe)) return line;
    const at = Math.max(Number(light.args[0]), nextFreeAddress(patched, Number(universe), channelsOf));
    const out = line.replace(/((?:fixture|rgbStrip|rgbwStrip|monoStrip)\s*\(\s*)\d+/, `$1${at}`);
    patched += `\n${out}`;
    return out;
  });
  return { ok: true, patch: lines.join('\n'), code: moved.join('\n') };
}
