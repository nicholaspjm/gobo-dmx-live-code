/**
 * From somebody else's fixture file to a gobo fixture.
 *
 * Each reader (from-ofl.ts, from-qxf.ts, from-gdtf.ts) turns its format into
 * the same plain list: the channels of a mode in DMX order, each with what its
 * maker calls it, what it does if that is known, and its named positions. This
 * file names those channels the way gobo's own fixtures do, so a scene can say
 * .dim(), .pan() and .color('red') whatever the maker printed in the manual,
 * and turns a run of identical colour cells into a pixel strip.
 */

import type { ChannelDef, ChannelSlot, FixtureDef } from '../fixtures.js';

/** One channel as a reader understood it. */
export interface RawChannel {
  /** What the maker calls it. */
  label: string;
  /** gobo's name for what it does, when the file says: red, dim, pan, gobo. */
  role?: string;
  /** The low byte of the channel with this role. */
  fine?: boolean;
  /** Named positions, for a channel that selects. */
  slots?: ChannelSlot[];
  /** The value that lets light through, when 0 shuts it. */
  open?: number;
  /** The dimmer over the whole light, where there are others beside it. */
  master?: boolean;
}

/** One mode of a light. null is a channel that does nothing. */
export interface RawMode {
  name: string;
  channels: Array<RawChannel | null>;
  /** Pixels in a row, for a light whose cells make a grid. */
  columns?: number;
}

export interface RawLight {
  name: string;
  manufacturer: string;
  /** Whether the maker sells it as a strobe. */
  strobe?: boolean;
  modes: RawMode[];
}

/** A finished mode. */
export interface LightMode {
  id: string;
  mode: string;
  def: FixtureDef;
}

const COLOURS = new Set([
  'red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'magenta', 'yellow',
  'indigo', 'mint', 'warmWhite', 'coldWhite',
]);
const TYPES: Readonly<Record<string, ChannelDef['type']>> = {
  dim: 'intensity', cellDim: 'intensity', value: 'intensity',
  pan: 'position', tilt: 'position',
  strobe: 'strobe', shutter: 'strobe',
};

/** Every method on a light, and what a light says about itself. A channel under
 *  one of these could not be called by name. `color` is left out: a wheel
 *  called that is reached through .color('red'). */
const TAKEN = new Set([
  'set', 'off', 'full', 'viz', 'mono', 'temp', 'solo', 'slots', 'channels', 'def',
  'universe', 'startChannel', 'channelCount', 'constructor',
]);

/** Words of a maker's label, as a name a scene can call. */
export function channelName(label: string): string {
  const words = label
    .replace(/\([^)]*\)/g, ' ')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w !== '');
  let name = '';
  for (const [i, word] of words.entries()) {
    const next = i === 0 ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1).toLowerCase();
    if (name !== '' && name.length + next.length > 24) break;
    name += next;
  }
  name = name.slice(0, 24);
  if (name === '') return 'channel';
  if (/^\d/.test(name)) name = `ch${name}`;
  return TAKEN.has(name) ? `${name}Channel` : name;
}

/** The longest slot name a fixture may have, less the room for a number. */
const MAX_SLOT = 28;

/** A maker's words for one position, short enough to type. */
export function slotName(text: string): string {
  let s = text
    .toLowerCase()
    .replace(/[<>«»→←↑↓]+|\.{2,}|-{2,}/g, ' ')
    .replace(/["“”'`]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '/')
    .trim();
  // A long one loses its asides first, and then its last words.
  if (s.length > MAX_SLOT) s = s.replace(/\s*\([^)]*\)/g, '').trim();
  if (s.length > MAX_SLOT) s = s.slice(0, MAX_SLOT + 1).replace(/\s+\S*$/, '').slice(0, MAX_SLOT);
  return s.replace(/^[\s,;:/-]+|[\s,;:/(-]+$/g, '');
}

/** Positions under names that are all different, or undefined when the channel
 *  is one long range and has none. */
export function slotsOf(ranges: ReadonlyArray<{ name: string; from: number; to: number }>): ChannelSlot[] | undefined {
  const out: ChannelSlot[] = [];
  const seen = new Set<string>();
  const key = (s: string): string => s.toLowerCase().replace(/[\s_-]/g, '');
  for (const range of ranges) {
    const base = slotName(range.name);
    if (base === '' || range.from > range.to || range.from < 0 || range.to > 255) continue;
    let name = base;
    for (let n = 2; seen.has(key(name)); n++) name = `${base} ${n}`;
    seen.add(key(name));
    out.push(range.from === range.to ? { name, value: range.from } : { name, from: range.from, to: range.to });
  }
  return out.length > 1 ? out : undefined;
}

/** The middle of a range, which is where a slot name lands. */
export function middle(range: { from: number; to: number }): number {
  return Math.round((range.from + range.to) / 2);
}

// ─── Cells into strips ───────────────────────────────────────────────────────

/** Cells in a row before they are worth calling pixels. Two or three are the
 *  sections of a par, and read better as red1, red2. */
const MIN_PIXELS = 4;

const CELLS: ReadonlyArray<{ layout: 'rgb' | 'rgbw' | 'mono'; roles: readonly string[] }> = [
  { layout: 'rgbw', roles: ['red', 'green', 'blue', 'white'] },
  { layout: 'rgb', roles: ['red', 'green', 'blue'] },
  { layout: 'mono', roles: ['white'] },
];

interface Cells { layout: 'rgb' | 'rgbw' | 'mono'; count: number; span: number }

/** The run of identical cells that starts at channel `at`, if there is one. */
function cellsAt(channels: ReadonlyArray<RawChannel | null>, at: number): Cells | null {
  for (const { layout, roles } of CELLS) {
    const holds = (from: number): boolean => roles.every((role, i) => {
      const c = channels[from + i];
      return c != null && c.role === role && !c.fine && c.slots === undefined;
    });
    let count = 0;
    while (holds(at + count * roles.length)) count++;
    if (count >= MIN_PIXELS) return { layout, count, span: count * roles.length };
  }
  return null;
}

// ─── Naming ──────────────────────────────────────────────────────────────────

/** A mode's channels under their gobo names, each with its offset. */
function nameChannels(mode: RawMode): ChannelDef[] {
  const raw = mode.channels;
  const has = (role: string): boolean => raw.some((c) => c !== null && c.role === role && !c.fine);
  const mixes = has('red') && has('green') && has('blue');
  const flags = has('cyan') && has('magenta') && has('yellow');
  const dimmers = raw.filter((c) => c !== null && c.role === 'dim' && !c.fine);
  const masters = dimmers.filter((c) => c?.master);
  const master = dimmers.length > 1 && masters.length === 1 ? masters[0] : null;

  interface Draft { offset: number; base: string; fine: boolean; def: Omit<ChannelDef, 'offset' | 'name'> }
  const drafts: Draft[] = [];
  for (let at = 0; at < raw.length; at++) {
    const cells = cellsAt(raw, at);
    if (cells !== null) {
      const def: Draft['def'] = { type: 'strip', pixelCount: cells.count, pixelLayout: cells.layout };
      if (mode.columns !== undefined && mode.columns > 1 && mode.columns < cells.count && cells.count % mode.columns === 0) {
        def.columns = mode.columns;
      }
      drafts.push({ offset: at, base: cells.layout === 'mono' ? 'cells' : 'pixels', fine: false, def });
      at += cells.span - 1;
      continue;
    }
    const c = raw[at];
    if (c === null) continue;
    let base = c.role ?? channelName(c.fine ? c.label.replace(/\bfine\b/gi, ' ') : c.label);
    if (base === 'dim' && master !== null && !(c === master) && !(c.fine && c.master)) base = 'cellDim';
    // .color('red') on a light that mixes means the mix, so a wheel or a list
    // of colours beside it goes by a name of its own.
    if (base === 'color' && (mixes || flags)) base = 'colorWheel';
    if (base === 'shutter' && !has('strobe')) base = 'strobe';

    const type = c.fine ? (TYPES[base] === 'position' ? 'position' : 'control')
      : COLOURS.has(base) ? 'color' : TYPES[base] ?? 'control';
    const def: Draft['def'] = { type };
    if (!c.fine && c.slots !== undefined && !COLOURS.has(base) && type !== 'intensity' && type !== 'position') def.slots = c.slots;
    if (!c.fine && c.open !== undefined) def.open = c.open;
    // A dimmer that is one of several shuts its own part of the light, and a
    // scene that gives the light a colour does not know it is there.
    if (!c.fine && base === 'cellDim') def.open = 255;
    if (!c.fine && base === 'dim' && dimmers.length > 1 && master === null && (mixes || flags)) def.open = 255;
    drafts.push({ offset: at, base, fine: c.fine === true, def });
  }

  // One of a kind keeps its plain name. More than one are numbered in order,
  // and a fine channel carries the number of the one it belongs to.
  const total = new Map<string, number>();
  for (const d of drafts) if (!d.fine) total.set(d.base, (total.get(d.base) ?? 0) + 1);
  const count = new Map<string, number>();
  const used = new Set<string>();
  return drafts.map(({ offset, base, fine, def }) => {
    const key = fine ? `${base}Fine` : base;
    const n = (count.get(key) ?? 0) + 1;
    count.set(key, n);
    const numbered = (total.get(base) ?? 0) > 1 || (fine && n > 1);
    let name = numbered ? `${key}${n}` : key;
    for (let more = 2; used.has(name.toLowerCase()); more++) name = `${key}${n}x${more}`;
    used.add(name.toLowerCase());
    return { offset, name, ...def };
  });
}

function kindOf(channels: readonly ChannelDef[], strobe: boolean): FixtureDef['type'] {
  const has = (name: string): boolean => channels.some((c) => c.name.replace(/\d+$/, '') === name);
  if (has('pan') || has('tilt')) return 'moving-head';
  if (strobe) return 'strobe';
  if (channels.every((c) => c.type === 'intensity' || c.name.endsWith('Fine'))) return 'dimmer';
  const strips = channels.filter((c) => c.type === 'strip');
  const mixes = (has('red') && has('green') && has('blue')) || strips.some((s) => s.pixelLayout !== 'mono');
  if (!mixes) return 'generic';
  if (has('white') || strips.some((s) => s.pixelLayout === 'rgbw')) return 'rgbw';
  return has('amber') ? 'rgba' : 'rgb';
}

/** Lowercase words joined by hyphens, which is all an id may hold. */
export function slug(s: string): string {
  return s
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\+/g, ' plus ').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** What every mode of a light starts its id with: maker, then model. */
export function lightSlug(manufacturer: string, name: string): string {
  const maker = slug(manufacturer);
  const model = slug(name);
  const whole = maker === '' || model === maker || model.startsWith(`${maker}-`) ? model : `${maker}-${model}`;
  return (whole.slice(0, 52).replace(/-+$/, '') || 'light');
}

/** Whether a mode's name says more than how many channels it has. */
function saysMore(mode: string, count: number): boolean {
  const rest = mode.toLowerCase().replace(/channels?|mode|\bch\b|dmx|kan[aä]le?/g, '').replace(/[^a-z0-9]/g, '').replace(/ch$/, '');
  return rest !== '' && rest !== String(count);
}

/** A mode whose channels have their gobo names. */
export interface NamedMode {
  name: string;
  channelCount: number;
  channels: ChannelDef[];
}

export interface NamedLight {
  name: string;
  manufacturer: string;
  strobe?: boolean;
  modes: NamedMode[];
}

export function nameLight(light: RawLight): NamedLight {
  return {
    name: light.name.replace(/\s+/g, ' ').trim(),
    manufacturer: light.manufacturer.replace(/\s+/g, ' ').trim(),
    strobe: light.strobe === true,
    modes: light.modes
      .map((mode) => ({ name: mode.name.trim(), channelCount: mode.channels.length, channels: nameChannels(mode) }))
      .filter((mode) => mode.channels.length > 0),
  };
}

/** Every mode of a named light as a gobo fixture. `taken` holds the ids in use. */
export function finishLight(light: NamedLight, taken: Set<string> = new Set()): LightMode[] {
  const base = lightSlug(light.manufacturer, light.name);
  return light.modes.map((mode) => {
    const { channelCount, channels } = mode;
    let id = `${base}-${channelCount}ch`;
    for (let n = 2; taken.has(id); n++) id = `${base}-${channelCount}ch-${n}`;
    taken.add(id);
    const extra = saysMore(mode.name, channelCount) ? `, ${mode.name}` : '';
    return {
      id,
      mode: mode.name,
      def: {
        name: `${light.name} (${channelCount}ch${extra})`.slice(0, 128),
        manufacturer: light.manufacturer.slice(0, 64) || 'Unknown',
        type: kindOf(channels, light.strobe === true),
        channelCount,
        channels,
      },
    };
  });
}

/** Every mode of a light somebody else described, as gobo fixtures. */
export function buildLight(light: RawLight): LightMode[] {
  return finishLight(nameLight(light));
}
