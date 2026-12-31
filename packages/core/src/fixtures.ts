/**
 * Fixture system for gobo.
 *
 * Fixtures map named channels (red, pan, dim, etc.) to DMX addresses.
 * Users load a fixture at a start channel and get back an object with
 * named setters that call through to uni() / ch().
 *
 * Example:
 *   const par = fixture(1, 'rgb')
 *   par.red(sine())
 *   par.green(0)
 *   par.blue(cosine.slow(2))
 *
 *   const head = fixture(10, 'moving-head-basic')
 *   head.pan(0.5)
 *   head.tilt(square().slow(8))
 *   head.dim(0.8)
 */

import {
  uni,
  channelValue,
  channelValues,
  levelOf,
  isChannelDriven,
  type PatternOrValue,
  claimChannels,
  markAimChannel,
  markMasterTarget,
  hasMissingDimmer,
  levelOnColour,
  patchAt,
  setMissingDimmer,
  withoutOverwriteNotice,
  spreadToFine,
  clearPatchClaims,
  type PatternLike,
} from './dmx.js';
import { validateFixture } from './fixture-validator.js';
import { stringPattern } from './string-patterns.js';
import { nearestName } from './nearest-name.js';
import {
  readTemperature,
  readColor,
  readColorStops,
  readColorRun,
  sampleStops,
  phaseFor,
  isColor,
  isPalette,
  toColorValue,
  colorPattern,
  colorFromToken,
  checkOptions,
  type Color,
  type ColorComponent,
} from './colors.js';
import { wheelSlotFor } from './wheel.js';

// ─── Fixture definition types ─────────────────────────────────────────────────

export interface ChannelDef {
  /** 0-based byte offset from the fixture's start channel */
  offset: number;
  /** User-facing name: 'red', 'dim', 'pan', 'tilt', etc. */
  name: string;
  /**
   * Semantic type hint. Most types map 1:1 to a single DMX channel; 'strip'
   * is special: it claims `pixelCount * channelsPerPixel` channels starting
   * at `offset` and exposes a nested StripInstance on the fixture under this name.
   */
  type: 'intensity' | 'color' | 'position' | 'strobe' | 'control' | 'generic' | 'strip';
  /** Human-readable description */
  description?: string;
  /** For type='strip': number of pixels. */
  pixelCount?: number;
  /**
   * For type='strip': channel layout per pixel. 'rgb' (3 chs/pixel, default)
   * or 'rgbw' (4 chs/pixel). 'rgbw' exposes a nested RgbwStripInstance with
   * .fill(r,g,b,w), .pixel(i,r,g,b,w), and a .white(v) setter.
   *
   * 'mono' is one channel per pixel: a row of single-colour cells, which is
   * how a segmented white strobe strip or a bar of plain dimmers is wired.
   * It exposes the same geometry as the others, with one level per cell.
   */
  pixelLayout?: 'rgb' | 'rgbw' | 'mono';
  /**
   * For type='strip': how many pixels make up one row. Omit for a plain line
   * of pixels, which is the same thing with a single row.
   */
  columns?: number;
  /**
   * For type='strip': the wiring snakes back on itself, so odd rows run
   * right-to-left. Common on pixel bars and matrices, and impossible to guess
   * from the channel count, so the fixture has to say.
   */
  serpentine?: boolean;
  /**
   * For type='strip': which physical corner DMX pixel 0 sits in. See
   * {@link StripGeometry.origin}. Default 'top-left'.
   */
  origin?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  /**
   * Named positions on a channel that selects rather than dims: a colour
   * wheel, a gobo wheel, a prism, a control channel with modes. Declaring
   * them lets a scene say `head.color('red')` instead of looking a raw DMX
   * number out of the manual.
   *
   * A channel with slots is a selector, so it is never treated as something
   * that emits light: .off() and .full() leave it where it is, the same way
   * they leave pan and tilt alone.
   */
  slots?: ChannelSlot[];
  /**
   * The DMX value (0-255) that lets light through, on a channel that shuts the
   * light at 0: the shutter of a moving head, say. A run that lights the
   * fixture and never sets this channel gets this value on it, the same way it
   * gets a dimmer it never set. See "Implied brightness".
   */
  open?: number;
}

/**
 * One named position on a selector channel.
 *
 * Manuals give these as ranges, so a range is what this takes. `value` is the
 * shorthand for a slot that is exactly one DMX step.
 */
export interface ChannelSlot {
  name: string;
  /** Single DMX value (0-255). Use instead of from/to. */
  value?: number;
  /** Inclusive start of the DMX range (0-255). */
  from?: number;
  /** Inclusive end of the DMX range (0-255). */
  to?: number;
}

export interface FixtureDef {
  name: string;
  manufacturer: string;
  type: 'dimmer' | 'rgb' | 'rgba' | 'rgbw' | 'moving-head' | 'strobe' | 'generic';
  /** Total channel count */
  channelCount: number;
  channels: ChannelDef[];
}

// ─── Which channels emit light ───────────────────────────────────────────────
//
// .off() and .full() need to know what to drive. An emitter this misses is
// silently skipped: a warm/cold blinder's .full() sends nothing and its .off()
// leaves the bulbs lit, which is the worst failure a blackout can have.
//
// Two ways in, because fixture defs in the wild use both conventions:
//
//   type: 'intensity'   anything declared as a raw emitter, whatever its name.
//                       Covers warm1 / coldWhite / uv / bulbA without a list.
//   a known colour name for defs that type their colour channels 'color' or
//                       leave them 'generic'.
//
// A channel carrying `slots` is excluded from both: it selects rather than
// emits, so a colour wheel stays put through a blackout the way pan and tilt
// do.

/**
 * Colour roles recognised by name, including subtractive and tunable-white
 * fixtures. A name missing here is a light that will not respond to .off().
 */
const EMITTER_NAMES = new Set([
  'red', 'green', 'blue', 'white', 'amber', 'dim', 'dimmer', 'intensity',
  'uv', 'ultraviolet', 'blacklight', 'violet', 'lime', 'cyan', 'magenta', 'yellow', 'indigo', 'mint',
  'warm', 'cold', 'cool', 'warmwhite', 'coldwhite', 'coolwhite', 'ww', 'cw',
]);

/**
 * Does this channel put light out, as opposed to steering or shaping it?
 *
 * A trailing number is dropped before the name check so the bulbs of a blinder
 * (warm1, cold1, warm2, cold2) match the same roles as a single-cell fixture.
 */
export function isEmitterChannel(ch: ChannelDef): boolean {
  if (isSelector(ch)) return false;
  if (ch.type === 'strip') return true;
  if (ch.type === 'intensity') return true;
  if (EMITTER_NAMES.has(bareName(ch.name))) return true;
  // Whatever .color() will paint, .off() has to be able to darken, so both
  // read a name through mixRole(). If they differ, a fixture spelled r/g/b
  // lights under .color() and then survives a blackout.
  return mixRole(ch) !== null;
}

/**
 * A channel name reduced to the role it spells.
 *
 * Case, separators and a trailing number are all noise: `Red_1` and `red` are
 * the same emitter on a blinder, and a definition that capitalises its channels
 * is not a different fixture.
 */
function bareName(name: string): string {
  return name.toLowerCase().replace(/[\s_-]/g, '').replace(/\d+$/, '');
}

/** The three components a mix is made of, plus the white it may opt into. */
type MixRole = 'red' | 'green' | 'blue' | 'white';

/**
 * The short spellings of a mix role.
 *
 * Kept apart from the long words because they are ambiguous in a way the words
 * are not: `g` is as likely to be a gobo wheel as it is green. An initial
 * counts as a colour only when its channel is declared `type: 'color'`.
 */
const MIX_ROLE_INITIALS: Readonly<Record<string, MixRole>> = Object.freeze({
  r: 'red', g: 'green', b: 'blue', w: 'white',
});

/**
 * Which component of a mix this channel drives, or null if it drives none.
 *
 * `.color()`, `.off()` and `.full()` all read a name through bareName(), so a
 * fixture whose channels are Red_1, Green_1 and Blue_1 answers every one of
 * them. Comparing against the literal 'red' instead would light it under
 * `.full()` and throw under `.color()`.
 *
 * A strip is excluded because its colour is per-pixel and reached through the
 * strip object, not through a scalar write.
 */
function mixRole(ch: ChannelDef): MixRole | null {
  if (ch.type === 'strip' || isSelector(ch)) return null;
  const bare = bareName(ch.name);
  if (bare === 'red' || bare === 'green' || bare === 'blue' || bare === 'white') return bare;
  // An initial only counts when the definition declared the channel a colour,
  // per MIX_ROLE_INITIALS. Read as an own property: a plain index would reach
  // the prototype, so a channel named `constructor` or `toString` would get a
  // function where a role belongs.
  if (ch.type === 'color' && Object.hasOwn(MIX_ROLE_INITIALS, bare)) {
    return MIX_ROLE_INITIALS[bare];
  }
  return null;
}

// ─── Colour made by taking light away ────────────────────────────────────────

/** Each flag of a CMY head, and the component of the beam it takes out. */
const FLAG_ROLES: Readonly<Record<string, 'red' | 'green' | 'blue'>> = Object.freeze({
  cyan: 'red', magenta: 'green', yellow: 'blue',
});

/**
 * The flags of a CMY head by channel name, empty for every other fixture.
 *
 * A discharge head has one white lamp and slides cyan, magenta and yellow
 * glass into the beam, so full on all three is black and 0 is white. Only a
 * fixture with all three and no red, green or blue is read this way: an LED
 * fixture can have a cyan or a yellow emitter, and that one adds light.
 */
function flagsOf(def: FixtureDef): Map<string, 'red' | 'green' | 'blue'> {
  const flags = new Map<string, 'red' | 'green' | 'blue'>();
  for (const c of def.channels) {
    if (c.type === 'strip' || isSelector(c)) continue;
    const role = mixRole(c);
    if (role !== null && role !== 'white') return new Map();
    const bare = bareName(c.name);
    if (Object.hasOwn(FLAG_ROLES, bare)) flags.set(c.name, FLAG_ROLES[bare]);
  }
  return new Set(flags.values()).size === 3 ? flags : new Map();
}

/** How far in a flag goes for one component of a colour: all the way for none
 *  of it, and out of the beam for all of it. */
function flagFor(component: PatternOrValue): PatternOrValue {
  if (typeof component === 'number') {
    return 1 - Math.min(1, Math.max(0, component > 1 ? component / 255 : component));
  }
  return {
    queryArc(begin: number, end: number) {
      const haps = component.queryArc(begin, end);
      let level = 0;
      for (const h of haps) level = Math.max(level, levelOf(h.value) ?? 0);
      const value = 1 - Math.min(1, level);
      // Nothing in the pattern is none of this component, so the flag is in.
      // A word is passed on for the tick to report.
      return haps.length === 0
        ? [{ value }]
        : haps.map((h) => (typeof h.value === 'string' ? h : { ...h, value }));
    },
  };
}

// ─── Which channel is the brightness ─────────────────────────────────────────

/**
 * Names that mean brightness, read through bareName().
 *
 * A fixture whose master is called `intensity` or `dimmer` has to answer
 * group.dim() and group.off() the way one called `dim` does.
 */
const DIM_NAMES = new Set(['dim', 'dimmer', 'intensity']);

/** Names that mean one dimmer over everything, zone dimmers included. */
const MASTER_NAMES = new Set(['master', 'masterdim', 'masterdimmer', 'masterintensity']);

/** Whether a channel is a wheel or a mode list rather than a level. */
function isSelector(ch: ChannelDef): boolean {
  return ch.slots !== undefined && ch.slots.length > 0;
}

/** Whether a channel's name says which lamp or LED it drives: red, uv, warm. */
function isColourNamed(ch: ChannelDef): boolean {
  const bare = bareName(ch.name);
  return (EMITTER_NAMES.has(bare) && !DIM_NAMES.has(bare)) || mixRole(ch) !== null;
}

/** Whether a fixture mixes red, green and blue, in channels or in pixels. */
function mixesColour(def: FixtureDef): boolean {
  return def.channels.some((c) => {
    if (c.type === 'strip') return c.pixelLayout !== 'mono';
    const role = mixRole(c);
    return role !== null && role !== 'white';
  });
}

/**
 * The dimmer over a whole fixture, or undefined when it has none.
 *
 * By name first: `dim`, then a master, then the only channel spelled dimmer or
 * intensity. Failing a name, a lone channel typed 'intensity' is taken as the
 * master, unless its name says it is one of several lamps: 'intensity' is also
 * how a definition marks an emitter, so the uv of an rgb + uv par is a fourth
 * colour and not a dimmer. Several unnamed ones are the bulbs of a blinder or
 * the outputs of a dimmer pack, and none of them is over the others.
 */
function masterChannelOf(def: FixtureDef): ChannelDef | undefined {
  const scalars = def.channels.filter((c) => c.type !== 'strip');
  const literal = scalars.find((c) => c.name === 'dim');
  if (literal !== undefined) return literal;

  const levels = scalars.filter((c) => c.type === 'intensity');
  const masters = levels.filter((c) => MASTER_NAMES.has(bareName(c.name)));
  if (masters.length === 1) return masters[0];

  const named = scalars.filter((c) =>
    DIM_NAMES.has(bareName(c.name)) && (c.type === 'intensity' || !isSelector(c)));
  if (named.length === 1) return named[0];

  if (levels.length !== 1) return undefined;
  const lone = levels[0];
  if (!isColourNamed(lone)) return lone;
  return def.channels.some((c) => c !== lone && isEmitterChannel(c)) ? undefined : lone;
}

/**
 * The scalar channels a level goes to when a fixture is run on brightness.
 *
 * The master where there is one. Without one, the lamps of a fixture that has
 * nothing but lamps, and none at all on a fixture that mixes colour, whose
 * brightness is in the mix.
 */
function dimChannelsOf(def: FixtureDef): string[] {
  const levels = def.channels.filter((c) => c.type !== 'strip' && !isSelector(c)
    && (c.type === 'intensity' || DIM_NAMES.has(bareName(c.name))));
  const master = masterChannelOf(def);
  const names = (list: ChannelDef[]): string[] => list.map((c) => c.name);
  if (master !== undefined) {
    // Zones that each have a dimmer of their own move together.
    const named = levels.filter((c) => DIM_NAMES.has(bareName(c.name)));
    return names(named.includes(master) ? named : levels.filter((c) => c === master));
  }
  const flags = flagsOf(def);
  return names(mixesColour(def) ? levels.filter((c) => !isColourNamed(c)) : levels.filter((c) => !flags.has(c.name)));
}

/** A strip as the colour paths use it: something that fills every pixel. */
interface FillableStrip {
  fill(...vs: PatternOrValue[]): void;
}

/**
 * The colour-carrying strips of a fixture, in declaration order.
 *
 * A mono strip is one level per cell with no colour to mix, so it is not one of
 * these, and `.color()` leaves it exactly where the named setters leave it.
 */
function colourStrips(inst: FixtureInstance, def: FixtureDef): FillableStrip[] {
  const out: FillableStrip[] = [];
  for (const ch of def.channels) {
    if (ch.type !== 'strip' || ch.pixelLayout === 'mono') continue;
    const strip = inst[ch.name] as Partial<FillableStrip> | undefined;
    if (typeof strip?.fill === 'function') out.push(strip as FillableStrip);
  }
  return out;
}

// ─── Built-in fixture library ─────────────────────────────────────────────────

export const BUILT_IN_FIXTURES: Record<string, FixtureDef> = {
  // Short names, which user code should reference. The legacy `generic-*`
  // ids resolve to these via FIXTURE_ALIASES below so existing scenes
  // keep working.
  'dim': {
    name: 'Dimmer',
    manufacturer: 'Generic',
    type: 'dimmer',
    channelCount: 1,
    channels: [
      { offset: 0, name: 'dim', type: 'intensity', description: 'Dimmer / intensity' },
    ],
  },

  'rgb': {
    name: 'RGB PAR',
    manufacturer: 'Generic',
    type: 'rgb',
    channelCount: 3,
    channels: [
      { offset: 0, name: 'red',   type: 'color', description: 'Red'   },
      { offset: 1, name: 'green', type: 'color', description: 'Green' },
      { offset: 2, name: 'blue',  type: 'color', description: 'Blue'  },
    ],
  },

  'rgbw': {
    name: 'RGBW PAR',
    manufacturer: 'Generic',
    type: 'rgbw',
    channelCount: 4,
    channels: [
      { offset: 0, name: 'red',   type: 'color', description: 'Red'   },
      { offset: 1, name: 'green', type: 'color', description: 'Green' },
      { offset: 2, name: 'blue',  type: 'color', description: 'Blue'  },
      { offset: 3, name: 'white', type: 'color', description: 'White' },
    ],
  },

  'rgba': {
    name: 'RGBA PAR',
    manufacturer: 'Generic',
    type: 'rgba',
    channelCount: 4,
    channels: [
      { offset: 0, name: 'red',   type: 'color', description: 'Red'   },
      { offset: 1, name: 'green', type: 'color', description: 'Green' },
      { offset: 2, name: 'blue',  type: 'color', description: 'Blue'  },
      { offset: 3, name: 'amber', type: 'color', description: 'Amber' },
    ],
  },

  'dim-rgb': {
    name: 'Dimmer + RGB PAR',
    manufacturer: 'Generic',
    type: 'rgb',
    channelCount: 4,
    channels: [
      { offset: 0, name: 'dim',   type: 'intensity', description: 'Master dimmer' },
      { offset: 1, name: 'red',   type: 'color',     description: 'Red'           },
      { offset: 2, name: 'green', type: 'color',     description: 'Green'         },
      { offset: 3, name: 'blue',  type: 'color',     description: 'Blue'          },
    ],
  },

  'dim-rgbw': {
    name: 'Dimmer + RGBW PAR',
    manufacturer: 'Generic',
    type: 'rgbw',
    channelCount: 5,
    channels: [
      { offset: 0, name: 'dim',   type: 'intensity', description: 'Master dimmer' },
      { offset: 1, name: 'red',   type: 'color',     description: 'Red'           },
      { offset: 2, name: 'green', type: 'color',     description: 'Green'         },
      { offset: 3, name: 'blue',  type: 'color',     description: 'Blue'          },
      { offset: 4, name: 'white', type: 'color',     description: 'White'         },
    ],
  },

  'moving-head-basic': {
    name: 'Moving Head (Basic 8ch)',
    manufacturer: 'Generic',
    type: 'moving-head',
    channelCount: 8,
    channels: [
      { offset: 0, name: 'pan',    type: 'position',  description: 'Pan (0=left, 1=right)'         },
      { offset: 1, name: 'tilt',   type: 'position',  description: 'Tilt (0=front, 1=back)'        },
      { offset: 2, name: 'dim',    type: 'intensity', description: 'Master dimmer'                  },
      { offset: 3, name: 'strobe', type: 'strobe',    description: 'Strobe (0=open, 1=fast strobe)' },
      { offset: 4, name: 'red',    type: 'color',     description: 'Red'                            },
      { offset: 5, name: 'green',  type: 'color',     description: 'Green'                          },
      { offset: 6, name: 'blue',   type: 'color',     description: 'Blue'                           },
      { offset: 7, name: 'white',  type: 'color',     description: 'White / CTO'                    },
    ],
  },

  'moving-head-spot': {
    name: 'Moving Head Spot (12ch)',
    manufacturer: 'Generic',
    type: 'moving-head',
    channelCount: 12,
    channels: [
      { offset: 0,  name: 'pan',    type: 'position',  description: 'Pan coarse'         },
      { offset: 1,  name: 'panFine',type: 'position',  description: 'Pan fine'           },
      { offset: 2,  name: 'tilt',   type: 'position',  description: 'Tilt coarse'        },
      { offset: 3,  name: 'tiltFine',type:'position',  description: 'Tilt fine'          },
      { offset: 4,  name: 'speed',  type: 'control',   description: 'Pan/tilt speed'     },
      { offset: 5,  name: 'dim',    type: 'intensity', description: 'Master dimmer'      },
      { offset: 6,  name: 'strobe', type: 'strobe',    description: 'Strobe'             },
      { offset: 7,  name: 'zoom',   type: 'control',   description: 'Zoom'               },
      { offset: 8,  name: 'gobo',   type: 'control',   description: 'Gobo wheel'         },
      { offset: 9,  name: 'colorWheel', type: 'control', description: 'Colour wheel position' },
      { offset: 10, name: 'prism',  type: 'control',   description: 'Prism'              },
      { offset: 11, name: 'focus',  type: 'control',   description: 'Focus'              },
    ],
  },

  'strobe': {
    name: 'Strobe',
    manufacturer: 'Generic',
    type: 'strobe',
    channelCount: 2,
    channels: [
      { offset: 0, name: 'dim',    type: 'intensity', description: 'Intensity'     },
      { offset: 1, name: 'strobe', type: 'strobe',    description: 'Strobe rate'   },
    ],
  },
};

/**
 * The long `generic-*` fixture ids resolve to the short names, so scenes saved
 * against `generic-rgbw` etc. keep working. New code writes
 * `fixture(1, 'rgbw')`.
 */
export const FIXTURE_ALIASES: Readonly<Record<string, string>> = {
  'generic-dimmer':   'dim',
  'generic-rgb':      'rgb',
  'generic-rgbw':     'rgbw',
  'generic-rgba':     'rgba',
  'generic-dim-rgb':  'dim-rgb',
  'generic-dim-rgbw': 'dim-rgbw',
  'strobe-basic':     'strobe',
};

// ─── Sim registry ────────────────────────────────────────────────────────────
// Every fixture / strip the user creates in a scene pushes itself onto this
// list, so the UI's sim panel renders what is in play and nothing else.
// Cleared at the start of each evalCode() cycle alongside the pattern
// registry, giving a fresh snapshot per scene.
//
// Each entry carries what the sim renderer needs and nothing else:
//   - how to draw it (globe / dimmer / rgb strip / rgbw strip)
//   - which DMX channels to read for live values
//   - a label for display + tooltip
// Channel offsets are all 0-based within the universe buffer.

export type SimRenderKind = 'globe-rgbw' | 'globe-dim' | 'strip-rgb' | 'strip-rgbw' | 'strip-mono';

/**
 * Optional movement-channel hints. When present, the sim panel applies a
 * CSS transform each tick so the element visibly tracks `pan` / `tilt` /
 * `direction` channel values. Numbers here are *absolute* 1-based DMX
 * channels, which keeps the renderer simple at the cost of one extra add
 * at registration time.
 *
 *  pan        0 → -50% x, 0.5 → centred, 1 → +50% x (horizontal travel)
 *  tilt       0 → -50% y, 0.5 → centred, 1 → +50% y (vertical travel)
 *  direction  0 → -45°,  0.5 → 0°,      1 → +45°    (rotation, for bars)
 */
export interface SimMovement {
  pan?: number;
  tilt?: number;
  direction?: number;
}

/**
 * How a strip is laid out on the light, so the panel can draw it that way.
 *
 * `order` maps picture position to wire position: order[y * columns + x] is
 * the pixel index the hardware puts there. Serpentine wiring and a bottom-right
 * origin both live in that array, so the panel does not have to know the rules,
 * only which cell to read for the square it is painting. Without it a 12 x 4
 * wash would draw as one row of 48 in wire order.
 */
export interface SimGrid {
  columns: number;
  rows: number;
  order: readonly number[];
}

/** A lamp beside red, green, blue and white: amber, uv, one half of a blinder. */
export interface ExtraEmitter {
  offset: number;
  name: string;
  /** What it looks like on a screen at full, as r, g, b from 0 to 1. */
  tint: readonly [number, number, number];
}

/**
 * Where a fixture's colour is, as offsets from its start channel, so the panel
 * can draw what the lamps add up to. See mixedLight().
 */
export interface ColourLayout {
  r?: number;
  g?: number;
  b?: number;
  w?: number;
  extras?: ExtraEmitter[];
  /** The flags of a CMY head, by the component each one takes out. */
  flags?: { red: number; green: number; blue: number };
}

/**
 * The colour a fixture is putting out, as r, g, b from 0 to 255, read from a
 * universe's channels.
 *
 * @param base  0-based index of the fixture's first channel
 * @param dim   offset of a master dimmer over it, if it has one
 */
export function mixedLight(
  channels: ArrayLike<number>,
  base: number,
  layout: ColourLayout,
  dim?: number,
): [number, number, number] {
  const at = (offset: number | undefined): number =>
    (offset === undefined ? 0 : channels[base + offset] ?? 0);
  const white = at(layout.w);
  const sum: [number, number, number] = [at(layout.r) + white, at(layout.g) + white, at(layout.b) + white];
  if (layout.flags !== undefined) {
    sum[0] += 255 - at(layout.flags.red);
    sum[1] += 255 - at(layout.flags.green);
    sum[2] += 255 - at(layout.flags.blue);
  }
  for (const extra of layout.extras ?? []) {
    const level = at(extra.offset);
    for (let i = 0; i < 3; i++) sum[i] += level * extra.tint[i];
  }
  const scale = dim === undefined ? 1 : at(dim) / 255;
  for (let i = 0; i < 3; i++) sum[i] = Math.min(255, Math.round(sum[i] * scale));
  return sum;
}

export interface SimFixture {
  /** Short label shown under the element in the sim panel (falls back to
   *  `id` when no better name is available). */
  label: string;
  /** Debug/tooltip detail: the human-readable fixture type. */
  type: string;
  universe: number;
  /** 1-based DMX start channel. */
  startChannel: number;
  /** Total channels this entry occupies. Tooltip-only. */
  channelCount: number;
  /**
   * The id this was patched with, so the tooltip can show the call that made
   * it. Absent for strips built directly rather than from a fixture def.
   */
  fixtureId?: string;
  /**
   * Start channel to print in that call, when it differs from this entry's own
   * `startChannel`. A fixture whose visible part is an embedded strip is drawn
   * from the strip's address, but it was patched at the fixture's.
   */
  patchChannel?: number;
  /**
   * Absolute 1-based channel of a master dimmer sitting over this entry, when
   * the entry is a strip inside a fixture that has one.
   *
   * A globe scales itself by its own dim channel. A strip's pixel values are
   * raw, so without this a 154-channel wash with its master at zero, which
   * emits no light, would appear fully lit in the panel.
   */
  master?: number;
  /**
   * Absolute 1-based channels that shut the whole light, each up to the value
   * `to`. Drawn dark while one is, because the light on the rig is.
   */
  shutters?: ReadonlyArray<{ channel: number; to: number }>;
  /**
   * What can be called on it: the named setters, or a strip's methods. Shown
   * on hover, so what a fixture answers to is visible without the docs.
   */
  commands?: string[];
  /** Live movement channel hints; absent = element doesn't move. */
  movement?: SimMovement;
  render:
    | ({ kind: 'globe-rgbw'; dim?: number } & ColourLayout)
    /** `wheel` is the light's colour wheel, for the colour to draw it in. */
    | { kind: 'globe-dim';  dim: number; wheel?: { offset: number; slots: readonly ChannelSlot[] } }
    | { kind: 'strip-rgb';  pixelCount: number; grid?: SimGrid }
    | { kind: 'strip-rgbw'; pixelCount: number; grid?: SimGrid }
    | { kind: 'strip-mono'; pixelCount: number; grid?: SimGrid };
}

const _simFixtures: SimFixture[] = [];

export function registerSimFixture(fix: SimFixture): void {
  _simFixtures.push(fix);
}

/** UI-side: read the current fixtures after eval to (re)build the panel. */
export function getSimFixtures(): readonly SimFixture[] {
  return _simFixtures;
}

/** Leave out the ones that do not pass. */
export function keepSimFixtures(passes: (fix: SimFixture, index: number) => boolean): void {
  const kept = _simFixtures.filter(passes);
  _simFixtures.length = 0;
  _simFixtures.push(...kept);
}

/** Called from eval.ts at the start of every evalCode(). */
export function clearSimFixtures(): void {
  _simFixtures.length = 0;
}

// ─── Implied brightness ───────────────────────────────────────────────────────

/**
 * A colour on a fixture with a master dimmer implies its own brightness.
 *
 * On a fixture whose dimmer gates everything else, driving an emitter and never
 * touching the dimmer is always a mistake: the pixels hold the picture, channel
 * one is at zero, and nothing is visible. The typical case is a 154-channel
 * wash whose own description says "nothing is visible unless this is up".
 *
 * Defaulting the dimmer to full is worse: a rig would come up hot the moment a
 * fixture is patched, on a half-written scene. So the dimmer is inferred, under
 * these rules:
 *
 *   - only when the run drove an emitter on that fixture,
 *   - only when the run never set that dimmer itself, so dim(0) and dim(0.5)
 *     stand exactly as written, a deliberate blackout included,
 *   - once at the end of the run rather than per call, so line order does not
 *     matter and a scene that sets the dimmer last is still left alone.
 *
 * What the run drove is read back off the staged channel definitions, where
 * everything that writes a channel ends up: a strip's pixels, a group's members
 * and a bare ch() alike. Hooking the write paths instead would miss the strips.
 */
interface FixtureActivity {
  universe: number;
  /** The master dimmer, as an absolute channel. */
  dimmer: number;
  /** Every other light-emitting channel, absolute, with strips expanded.
   *  Driving any of them says the light was meant to be on. */
  emitters: number[];
  /** The ones to bring up when only the dimmer was driven: all of them but the
   *  flags of a CMY head, which are clear of a white beam at 0. */
  raise: number[];
  /** For the note the UI shows. */
  name: string;
}

let _fixtureActivity: FixtureActivity[] = [];

/**
 * What else stands between a fixture's light and the room, from `open` in its
 * definition: a shutter that 0 closes, or a dimmer over one part of the light.
 * A scene that lights the fixture and never mentions one gets it opened, by
 * the rules above. Kept apart from the master because a fixture may have
 * several, or have one and no master at all.
 */
interface ShutLight {
  universe: number;
  gates: Array<{ channel: number; level: number; dimmer: boolean }>;
  /** Driving any of these says the light was meant to be on. */
  lights: number[];
  name: string;
}
let _shutLights: ShutLight[] = [];

/**
 * Lights with no dimmer that .dim() was called on. See "A dimmer for a light
 * that has none" in dmx.ts.
 */
interface MissingDimmer {
  universe: number;
  channels: readonly number[];
  /** The ones that make white, for a light that is dimmed and never coloured. */
  white: readonly number[];
  name: string;
}
let _missingDimmers: MissingDimmer[] = [];

function dimWithout(light: Omit<MissingDimmer, 'name'> & { name?: string }, value: PatternOrValue): void {
  setMissingDimmer(light.universe, light.channels, value);
  const patch = patchAt(light.universe, light.channels[0]);
  _missingDimmers.push({ ...light, name: `${light.name ?? patch?.label ?? 'light'} at ${light.universe}:${patch?.start ?? light.channels[0]}` });
}

/** .full() and .mono() say how bright the whole light is, so they open a
 *  dimmer an earlier .dim() closed, as they do on a light that has one. */
function openMissingDimmer(universe: number, channels: readonly number[]): void {
  if (hasMissingDimmer(universe, channels[0])) setMissingDimmer(universe, channels, 1);
}


/**
 * Every light this run patched, in the order it patched them.
 *
 * Kept so .solo() knows what "everything else" is. Holding the darkening call
 * rather than the instance keeps a fixture, a strip and a screen light all the
 * same shape here, and keeps this list from being a way to reach into them.
 */
interface PatchedLight {
  /** Identity, so a light can leave itself alone. */
  readonly token: object;
  readonly universe: number;
  readonly startChannel: number;
  off(): void;
}
let _patchedLights: PatchedLight[] = [];

function registerPatchedLight(token: { universe: number; startChannel: number }, off: () => void): void {
  _patchedLights.push({ token, universe: token.universe, startChannel: token.startChannel, off });
}

/**
 * Take the channels for a light, and forget whichever light had them before.
 *
 * What is noted about a patched light is acted on at the end of the run and by
 * .solo(), and would then land on the channels of the one that replaced it.
 */
function claim(universe: number, startChannel: number, count: number, label: string): void {
  for (const gone of claimChannels(universe, startChannel, count, label)) {
    const elsewhere = (u: number, channel: number): boolean =>
      u !== gone.universe || channel < gone.start || channel > gone.end;
    _fixtureActivity = _fixtureActivity.filter((a) => elsewhere(a.universe, a.dimmer));
    _shutLights = _shutLights.filter((l) => elsewhere(l.universe, l.gates[0].channel));
    _finePairs = _finePairs.filter((p) => elsewhere(p.universe, p.coarse));
    _aims = _aims.filter((a) => elsewhere(a.universe, a.channel));
    _missingDimmers = _missingDimmers.filter((l) => elsewhere(l.universe, l.channels[0]));
    _patchedLights = _patchedLights.filter((l) => elsewhere(l.universe, l.startChannel));
  }
}

/** The fixture a built-in strip belongs to, so soloing the pixels, or a group
 *  that holds them, finds the light that was patched. */
const _stripOwner = new WeakMap<object, object>();

/**
 * Darken every patched light except these.
 *
 * A scene builds a look, then one line isolates a single light without
 * unpicking the rest of it. The others are only darkened, so running the scene
 * again brings the whole look back.
 *
 * Only lights patched in this run are known, which is the same window
 * everything else here works in: a run re-patches what it uses.
 */
function soloExcept(...lights: readonly object[]): void {
  const keep = new Set(lights.map((l) => _stripOwner.get(l) ?? l));
  for (const light of _patchedLights) {
    if (keep.has(light.token)) continue;
    withoutOverwriteNotice(() => { light.off(); });
  }
}

/** Tell a blackout which channels aim this fixture. See "Going dark without
 *  moving" in dmx.ts. By type, or by the names the sim moves a lamp for. */
function markAim(def: FixtureDef, universe: number, startChannel: number): void {
  for (const c of def.channels) {
    if (c.type === 'strip') continue;
    if (c.type !== 'position' && !/^(direction|(pan|tilt)\d*(fine)?)$/.test(bareName(c.name))) continue;
    markAimChannel(universe, startChannel + c.offset);
  }
}

/** Position channels patched with a fine partner, as absolute channels. */
let _finePairs: Array<{ universe: number; coarse: number; fine: number }> = [];

/** Pan and tilt of every head patched, as absolute channels. */
let _aims: Array<{ universe: number; channel: number }> = [];

function registerAims(def: FixtureDef, universe: number, startChannel: number): void {
  for (const c of def.channels) {
    if (c.type === 'position' && !bareName(c.name).endsWith('fine')) _aims.push({ universe, channel: startChannel + c.offset });
  }
}

/**
 * Point every head the scene never points at the middle of its travel.
 *
 * Left alone those channels are 0, which is one end of both: the head swings to
 * a corner and lights a wall. The middle is where a desk homes one. Called at
 * the end of a run, before spreadFinePositions().
 */
export function centreUnaimedHeads(): void {
  for (const { universe, channel } of _aims) {
    if (!isChannelDriven(universe, channel)) uni(universe, channel, 0.5);
  }
}

/** The number in a channel's name: pan2, panFine2 and pan2Fine are all the second. */
function numberIn(name: string): string {
  return /\d+/.exec(name)?.[0] ?? '';
}

/** Note every position channel of a fixture that has a fine one: pan with
 *  panFine, tilt with tilt_fine. */
function registerFinePairs(def: FixtureDef, universe: number, startChannel: number): void {
  for (const c of def.channels) {
    if (c.type !== 'position') continue;
    // By number first, so each head of a light with several gets its own.
    const fines = def.channels.filter((f) => f.type !== 'strip' && bareName(f.name) === `${bareName(c.name)}fine`);
    const fine = fines.find((f) => numberIn(f.name) === numberIn(c.name)) ?? (fines.length === 1 ? fines[0] : undefined);
    if (fine === undefined) continue;
    _finePairs.push({ universe, coarse: startChannel + c.offset, fine: startChannel + fine.offset });
  }
}

/**
 * Give every fine position channel the low byte of what its coarse one was set
 * to, so pan() and tilt() move a 16-bit head in 16-bit steps.
 *
 * Called once at the end of a run, like raiseImpliedDimmers(), so a scene that
 * drives the fine channel itself keeps it wherever that line comes.
 */
export function spreadFinePositions(): void {
  for (const { universe, coarse, fine } of _finePairs) spreadToFine(universe, coarse, fine);
}

export function clearFixtureActivity(): void {
  _fixtureActivity.length = 0;
  _shutLights.length = 0;
  _finePairs.length = 0;
  _aims = [];
  _missingDimmers = [];
  _patchedLights.length = 0;
  // A run re-patches everything it patches, so the claims from the last one go
  // with it. eval.ts calls this reset between runs.
  clearPatchClaims();
}


function channelsPerPixelOf(ch: ChannelDef): number {
  return ch.pixelLayout === 'rgbw' ? 4 : ch.pixelLayout === 'mono' ? 1 : 3;
}

/**
 * Every light-making channel of a fixture as an absolute address: the red,
 * green and blue that mix a colour, and the emitters beside them.
 */
function emitterChannels(def: FixtureDef, startChannel: number): { mix: number[]; others: number[] } {
  const mix: number[] = [];
  const others: number[] = [];
  for (const ch of def.channels) {
    if (!isEmitterChannel(ch)) continue;
    const abs = startChannel + ch.offset;
    if (ch.type === 'strip') {
      const stride = channelsPerPixelOf(ch);
      for (let k = 0; k < (ch.pixelCount ?? 0) * stride; k++) {
        (stride > 1 && k % stride < 3 ? mix : others).push(abs + k);
      }
      continue;
    }
    const role = mixRole(ch);
    (role !== null && role !== 'white' ? mix : others).push(abs);
  }
  return { mix, others };
}

/** Tell the grand master which of this fixture's channels make light. See dmx.ts. */
function markLightChannels(def: FixtureDef, universe: number, startChannel: number): void {
  const dimmer = masterDimmerChannel(def, startChannel);
  if (dimmer !== undefined) {
    markMasterTarget(universe, dimmer);
    return;
  }
  const flags = flagsOf(def);
  for (const ch of def.channels) {
    // Scaling a flag down would let more light through, not less.
    if (!isEmitterChannel(ch) || flags.has(ch.name)) continue;
    const abs = startChannel + ch.offset;
    const span = ch.type === 'strip' ? (ch.pixelCount ?? 0) * channelsPerPixelOf(ch) : 1;
    for (let k = 0; k < span; k++) markMasterTarget(universe, abs + k);
  }
}

/** The channels that shut a whole light, and up to which value. A dimmer over
 *  one part of it is a level rather than a shutter, so those are left out. */
function shuttersOf(def: FixtureDef, startChannel: number): SimFixture['shutters'] {
  const found = def.channels.filter((c) => c.open !== undefined && c.type !== 'intensity').map((c) => {
    const slot = c.slots?.find((s) => (s.value ?? s.from ?? 0) === 0);
    const to = slot?.value ?? slot?.to ?? 0;
    // Only the start of the channel shuts it, so never as far as where it opens.
    return { channel: startChannel + c.offset, to: Math.min(to, (c.open ?? 255) - 1) };
  });
  return found.length === 0 ? undefined : found;
}

function registerShutLight(def: FixtureDef, universe: number, startChannel: number): void {
  const gates = def.channels
    .filter((c) => c.open !== undefined)
    .map((c) => ({ channel: startChannel + c.offset, level: (c.open ?? 255) / 255, dimmer: c.type === 'intensity' }));
  if (gates.length === 0) return;
  const { mix, others } = emitterChannels(def, startChannel);
  const lights = [...mix, ...others].filter((c) => !gates.some((g) => g.channel === c));
  _shutLights.push({ universe, gates, lights, name: def.name });
}

function registerFixtureActivity(def: FixtureDef, universe: number, startChannel: number): void {
  const dimmer = masterDimmerChannel(def, startChannel);
  // No master means nothing gates the emitters, so there is nothing to infer.
  if (dimmer === undefined) return;

  const emitters: number[] = [];
  const raise: number[] = [];
  const flags = flagsOf(def);
  for (const ch of def.channels) {
    if (!isEmitterChannel(ch)) continue;
    const abs = startChannel + ch.offset;
    // The dimmer is an emitter by name. It is the thing being inferred, so it
    // cannot also be the evidence for inferring it.
    if (abs === dimmer) continue;
    const span = ch.type === 'strip' ? (ch.pixelCount ?? 0) * channelsPerPixelOf(ch) : 1;
    for (let k = 0; k < span; k++) {
      emitters.push(abs + k);
      if (!flags.has(ch.name)) raise.push(abs + k);
    }
  }
  if (emitters.length === 0) return;
  _fixtureActivity.push({ universe, dimmer, emitters, raise, name: def.name });
}

/**
 * Raise every dimmer this run drove light through but never set, and name them.
 *
 * Called once at the end of a run, while staging is still open, so the writes
 * commit with the rest of the scene or roll back with it.
 */
export function raiseImpliedDimmers(): string[] {
  const raised: string[] = [];
  for (const { universe, channel, name } of impliedDimmers()) {
    uni(universe, channel, 1);
    raised.push(`${name} at ${universe}:${channel}`);
  }
  return raised;
}

/**
 * Raise the emitters of every fixture this run dimmed but never coloured.
 *
 * The mirror of raiseImpliedDimmers(). That one covers a scene that sets a
 * colour on a fixture whose brightness lives on a master: the colour is the
 * evidence the light was meant to be on, so the dimmer comes up. This covers a
 * scene that drives the master and nothing under it.
 *
 * Example: `group(par).each(sine)` on a dim-rgb par, which is
 * what most pars are. A cell with a dimmer takes the single value as
 * brightness and leaves the colour alone, which is right on a lit rig because
 * the look survives the fade. On a fixture nothing has coloured yet it fades
 * black against black, so the line that lights an rgb par would leave a
 * dim-rgb par dark with no message. Between the two rules, driving either end
 * brings up the other.
 */
export function raiseImpliedEmitters(): string[] {
  const raised: string[] = [];
  for (const a of _fixtureActivity) {
    // Only when the master was driven and nothing under it was.
    if (!isChannelDriven(a.universe, a.dimmer)) continue;
    if (a.emitters.some((c) => isChannelDriven(a.universe, c))) continue;
    if (a.raise.length === 0) continue;
    for (const channel of a.raise) uni(a.universe, channel, 1);
    raised.push(`${a.name} at ${a.universe}:${a.dimmer}`);
  }
  return raised;
}

/**
 * Open the shutters of every fixture this run lit and never opened itself, and
 * name them. After raiseImpliedEmitters(): a part's own dimmer opened first
 * would read as light the scene had already asked for.
 */
export function openImpliedShutters(): string[] {
  const opened: string[] = [];
  for (const { universe, gates, lights, name } of _shutLights) {
    if (!lights.some((c) => isChannelDriven(universe, c))) {
      // A light that is only its zones: setting one of them is no reason to
      // open the others, but it is a reason to open the shutter over them.
      if (!gates.some((g) => g.dimmer && isChannelDriven(universe, g.channel))) continue;
    }
    // One zone set by hand means the scene is running the zones itself.
    const zoned = gates.some((g) => g.dimmer && isChannelDriven(universe, g.channel));
    for (const gate of gates) {
      if (isChannelDriven(universe, gate.channel) || (gate.dimmer && zoned)) continue;
      uni(universe, gate.channel, gate.level);
      opened.push(`${name} at ${universe}:${gate.channel}`);
    }
  }
  return opened;
}

/**
 * The same for a light whose dimmer is only in the scene. Before the other two:
 * pixels brought up here are what says the dimmer of their fixture is wanted.
 */
export function raiseDimmedPixels(): string[] {
  const raised: string[] = [];
  for (const { universe, channels, white, name } of _missingDimmers) {
    if (!hasMissingDimmer(universe, channels[0])) continue;
    if (channels.some((c) => isChannelDriven(universe, c))) continue;
    for (const channel of white) uni(universe, channel, 1);
    raised.push(name);
  }
  return raised;
}

/** The dimmers this run drove light through but never set. */
export function impliedDimmers(): Array<{ universe: number; channel: number; name: string }> {
  const out: Array<{ universe: number; channel: number; name: string }> = [];
  for (const a of _fixtureActivity) {
    if (isChannelDriven(a.universe, a.dimmer)) continue;
    if (!a.emitters.some((c) => isChannelDriven(a.universe, c))) continue;
    out.push({ universe: a.universe, channel: a.dimmer, name: a.name });
  }
  return out;
}

// ─── pixelGrid helpers ────────────────────────────────────────────────────────
// `values` is a flat array of channel values laid out row-by-row: every
// `stride` consecutive entries describe one pixel. `fill` decides what to
// do for strip positions past the end of the input.

type FillMode = 'none' | 'repeat' | 'hold' | 'mirror';

/**
 * Resolve the source-pixel index for a given strip position under a fill
 * mode. Returns -1 when the position should be blank (only `none` past
 * the input does this).
 */
function pickSourceIdx(strip: number, inputPixels: number, mode: FillMode): number {
  if (strip < inputPixels) return strip;
  if (inputPixels < 1) return -1;
  switch (mode) {
    case 'none':   return -1;
    case 'hold':   return inputPixels - 1;
    case 'repeat': return strip % inputPixels;
    case 'mirror': {
      // Period 2N: positions [0..N-1] use grid forward, [N..2N-1] use it
      // reversed. inputPixels=3 → a b c c b a a b c c b a ...
      const period = inputPixels * 2;
      const pos = strip % period;
      return pos < inputPixels ? pos : period - 1 - pos;
    }
  }
}

/**
 * Write the strip's pixels from an array-of-rows under the given fill
 * mode. Each inner array is one pixel: [r, g, b] for RGB strips,
 * [r, g, b, w] for RGBW. Missing channels default to 0 so callers can
 * be terse: `[1]` is a valid "red only" row.
 *
 * Called once on the initial `pixelGrid(rows)` (mode 'none') and again
 * on each chained .repeat() / .hold() / .mirror() with the appropriate
 * mode; the second pass overwrites the first.
 */
export function applyPixelGrid(
  rows: PatternOrValue[][],
  stride: 3 | 4,
  pixelCount: number,
  startChannel: number,
  universe: number,
  mode: FillMode,
): void {
  const inputPixels = rows.length;
  for (let i = 0; i < pixelCount; i++) {
    const base = startChannel + i * stride;
    const src = pickSourceIdx(i, inputPixels, mode);
    if (src < 0) {
      // Blank pixel: zero every channel in the stride.
      for (let j = 0; j < stride; j++) uni(universe, base + j, 0);
      continue;
    }
    const row = rows[src];
    for (let j = 0; j < stride; j++) {
      uni(
        universe,
        base + j,
        row[j] === undefined ? 0 : channelValue([row[j]], `.pixelGrid() row ${src} ${'rgbw'[j]}`),
      );
    }
  }
}

/**
 * Resolve movement-channel hints for a fixture from its declared channel
 * layout. Picks `pan` / `tilt` / `direction` channels and converts each
 * to an absolute 1-based DMX channel. Returns undefined if none of the
 * three are present, which keeps the SimFixture payload lean for static
 * fixtures.
 */
function collectMovement(def: FixtureDef, startChannel: number): SimMovement | undefined {
  const byName = (n: string): number | undefined =>
    def.channels.find((c) => c.name === n)?.offset;
  const panO       = byName('pan');
  const tiltO      = byName('tilt');
  const directionO = byName('direction');
  if (panO === undefined && tiltO === undefined && directionO === undefined) {
    return undefined;
  }
  const m: SimMovement = {};
  if (panO       !== undefined) m.pan       = startChannel + panO;
  if (tiltO      !== undefined) m.tilt      = startChannel + tiltO;
  if (directionO !== undefined) m.direction = startChannel + directionO;
  return m;
}

// ─── Runtime fixture registry (user-defined fixtures) ─────────────────────────

const _customFixtures: Record<string, FixtureDef> = {};

/** Register a custom fixture definition under a given id. */
export function defineFixture(id: string, def: FixtureDef): void {
  // Checked before it is stored. fixture-validator.ts holds the rules and the
  // messages: every channel type, every offset, the pixelCount a strip needs,
  // the ids the built-ins already own. It also runs in CI over the JSON in
  // fixtures/.
  //
  // Two mistakes would otherwise be silent. A channelCount smaller than the
  // real span patches happily and then shows up as the NEXT light
  // misbehaving, several addresses away. And defineFixture('rgbw', …), the
  // natural first move when a par is not the built-in one, would be accepted
  // and then ignored, because resolveFixture() takes built-ins first: the
  // scene keeps using the four-channel built-in, and the first call to a
  // channel the real fixture has fails as "par.dim is not a function", which
  // names the variable and says nothing about the definition.
  const result = validateFixture(id, def);
  if (!result.ok) {
    throw new Error(`defineFixture(${JSON.stringify(id)}): ${result.error}`);
  }
  _customFixtures[result.id] = result.def;
}

/**
 * Snapshot of currently-registered custom fixtures (those declared via
 * `defineFixture(id, def)` in the user's code or restored from the library
 * on startup). Excludes built-ins. Used by the library panel to show what
 * the user could promote into persistent storage.
 */
export function getCustomFixtures(): Record<string, FixtureDef> {
  // Shallow clone so the caller can't mutate the internal registry.
  return { ..._customFixtures };
}

/**
 * Look up a fixture id without throwing. Returns undefined for an id nobody
 * has defined.
 *
 * Exported for the editor, which resolves ids read out of the buffer while
 * they are still half-typed. A throw is right when a scene patches a fixture
 * that does not exist and wrong when a tooltip is deciding whether it has
 * anything to say.
 */
export function findFixtureDef(id: string): FixtureDef | undefined {
  const canonical = FIXTURE_ALIASES[id] ?? id;
  return BUILT_IN_FIXTURES[canonical] ?? _customFixtures[canonical];
}

/** Resolve fixture id → FixtureDef (alias → built-in first, then custom). */
function resolveFixture(id: string): FixtureDef {
  if (typeof id !== 'string') {
    // fixture(1, rgb) hands over a function, and fixture(1, dim-rgb) a sum.
    throw new Error("The kind of light goes in quotes, as in fixture(1, 'rgb'). The fixtures tab lists every kind.");
  }
  const def = findFixtureDef(id);
  if (!def) {
    const available = [
      ...Object.keys(BUILT_IN_FIXTURES),
      ...Object.keys(_customFixtures),
    ].join(', ');
    const letters = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const known = listFixtures();
    const meant = known.find((k) => letters(k) === letters(id)) ?? nearestName(id, known);
    throw new Error(meant === null
      ? `Unknown fixture "${id}". Search the fixtures tab for a light by make and model, or use one of these: ${available}`
      : `Unknown fixture "${id}". Did you mean "${meant}"?`);
  }
  return def;
}

// ─── Chaining ─────────────────────────────────────────────────────────────────

/**
 * Make every setter on a light hand the light back, so settings chain the way
 * Strudel's do: `wash.color('red').dim(0.5)`.
 *
 * Done once to the finished light rather than in each setter, so one added
 * later cannot forget to. A method with an answer of its own, .slots() or
 * .chase(), keeps it. Their types still say void, which is what the setters
 * themselves return.
 */
function chained<T extends object>(light: T): T {
  const methods = light as Record<string, unknown>;
  for (const [name, method] of Object.entries(methods)) {
    if (typeof method !== 'function') continue;
    methods[name] = (...args: unknown[]) => {
      const answer: unknown = method(...args);
      return answer === undefined ? light : answer;
    };
  }
  return light;
}

// ─── Fixture instance ─────────────────────────────────────────────────────────

/**
 * A live fixture instance: named accessors bound to real DMX channels.
 *
 * For normal channels (intensity/color/position/strobe/control/generic), the
 * accessor is a setter function: `fixture.red(sine())`.
 *
 * For channels declared with `type: 'strip'`, the accessor is a nested
 * StripInstance: `fixture.pixels.fill(sine(), 0, 0)`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FixtureInstance = {
  /** The resolved fixture definition */
  readonly def: FixtureDef;
  /** DMX universe (1-based) */
  readonly universe: number;
  /** Start channel (1-based, inclusive) */
  readonly startChannel: number;
  /**
   * Set any scalar channel by name. Throws for strip channels. Omit the value
   * for full. On a channel with named slots, the value may be a slot name, or
   * a pattern of slot names.
   */
  set(channelName: string, ...value: [(PatternOrValue | string)?]): void;
  /** List available channel names */
  channels(): string[];
  /**
   * The slot names declared on a channel, or an empty list if it has none.
   *
   * @example
   *   console.log(head.slots('color'))   // ['open', 'red', 'blue', …]
   */
  slots(channelName: string): string[];
  /**
   * Opt into one or more inline editor visualizations for this fixture.
   * The editor scans the source for `.viz(...)` call sites and drops a
   * live widget at the end of that line. Default kind is 'color'.
   *
   * @example
   *   const washA = fixture(1, 'rgbw').viz('color')
   *   const spot  = fixture(9, 'dim').viz('wave', 'meter')
   */
  viz(...kinds: VizKind[]): FixtureInstance;

  // ── Generic helpers: work on any fixture, ignore channels that don't exist
  /**
   * Set red / green / blue (and optionally white) in one call. Channels
   * absent on this fixture are skipped silently so the same call works
   * across rgb / rgbw / dim-rgb / dim-rgbw / moving-head fixtures.
   *
   * A colour strip channel takes the mix on every one of its pixels, the same
   * as .fill() on that strip. A fixture with both spellings gets both. A mono
   * strip has no colour to mix and is left alone.
   *
   * On a fixture whose def gives a slotted channel the name `color`, meaning a
   * colour wheel, a single argument addresses that channel instead: a slot
   * name, a raw DMX value, or a pattern stepping through slots. The arity
   * separates the two calls, since a wheel takes numbers and patterns as well
   * as names.
   *
   * @example
   *   wash.color(1, 0, 0)         // red on an RGB par
   *   wash.color(1, 0, 0, 0.3)    // red + a touch of white (RGBW)
   *   wash.color(sine(), 0, 0)    // animated red
   *   wash.color()                // full white
   *   wash.color(red)             // every pixel, on a wash whose colour is its strip
   *   wash.color(red, blue)       // a gradient, on a fixture with pixels to spread it over
   *   wash.color([red, blue])     // the same run, written as one array
   *   head.color('open')          // a wheel slot, on a fixture that has one
   */
  color(
    ...args:
      | ColorRunArgsW
      | [slot: PatternOrValue | string]
  ): void;
  /**
   * Every emitter on this light at one level, whatever it is made of.
   *
   * That is white, in place of whatever colour it had. `.dim()` is the
   * brightness of the colour a light already has.
   *
   * @example
   *   par.mono(0.5)          // half, in white
   *   par.mono(pulse(4))     // breathing
   */
  mono(...v: [PatternOrValue?]): void;

  /**
   * White at a colour temperature, in Kelvin.
   *
   * 2000 is candlelight, 3200 tungsten, 5600 daylight, 6500 neutral; above
   * that it goes blue. Sets the colour of the white only: brightness is the
   * .dim(). .mono() is not
   * that level: it sets every emitter alike, which is a plain white again.
   *
   * @example
   *   wash.temp(3200)                        // tungsten
   *   wash.temp(2700); wash.dim(0.4)         // a warm lamp, low
   *   wash.temp('<2700 6500>')               // warm, then cold
   */
  temp(kelvin: PatternOrValue): void;

  /**
   * Darken every other light this scene patched, and leave this one alone.
   *
   * The others are only darkened, so running the scene again brings the whole
   * look back.
   */
  solo(): void;

  /** Zero every light-emitting channel on the fixture (dim, RGB, RGBW,
   *  embedded strip pixels). Safe on every fixture type. */
  off(): void;
  /** Drive every light-emitting channel to full (1). For dim-RGB(W)
   *  fixtures this brings both the dimmer AND the colour channels to max. */
  full(): void;

  // Named channels: setter function OR nested StripInstance (for type: 'strip')
  [key: string]: unknown;
};

// ─── Named slots on selector channels ────────────────────────────────────────
//
// A moving head picks its colour, gobo and prism by driving one channel to a
// value inside a documented range. Without names, a scene reads
// `head.set('color', 37)` and the manual has to be open next to it.
//
// Slots are resolved at the setter, not in the tick loop, so nothing about the
// per-frame path changes: by the time a value reaches the buffer it is an
// ordinary number or an ordinary pattern.

/** The DMX value to send for a slot. A range aims at its middle. */
function slotValue(slot: ChannelSlot): number {
  if (typeof slot.value === 'number') return slot.value;
  const from = slot.from ?? 0;
  const to = slot.to ?? from;
  // The middle of the range, because manuals quote the edges and hardware
  // often treats the boundary as belonging to the neighbouring slot.
  return Math.round((from + to) / 2);
}

/** Slot name (case and space insensitive) → DMX value. */
function slotMap(slots: readonly ChannelSlot[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of slots) m.set(s.name.toLowerCase().replace(/[\s_-]/g, ''), slotValue(s));
  return m;
}

function slotKey(name: string): string {
  return name.toLowerCase().replace(/[\s_-]/g, '');
}

/**
 * Turn a value that may name a slot into one the DMX layer understands.
 *
 * Handles both a bare name and a pattern of names, so `head.color('red')` and
 * `head.color(mini('<red blue green>'))` both work. The pattern case wraps the
 * original rather than rebuilding it: each query maps the names it yields and
 * passes numbers through untouched.
 */
function resolveSlots(
  value: PatternOrValue | string,
  slots: readonly ChannelSlot[],
  what: string,
): PatternOrValue {
  const map = slotMap(slots);
  const names = (): string => slots.map((s) => s.name).join(', ');

  if (typeof value === 'string') {
    const hit = map.get(slotKey(value));
    if (hit !== undefined) return hit / 255;
    // Not one name: a pattern of them, '<red open>', read as mini-notation
    // like any other quoted string.
    const pattern = /[\s<>[\]*!?@,~]/.test(value) ? stringPattern(value, what) : null;
    if (pattern === null) {
      throw new Error(`${what}: no slot named "${value}". Available: ${names()}.`);
    }
    return resolveSlots(pattern as PatternOrValue, slots, what);
  }

  if (typeof value === 'number' || !isPatternLike(value)) return value as PatternOrValue;

  // A quoted name the editor turned into a pattern for its outlines: the
  // whole string is tried as one name first, so 'light blue' is that slot and
  // not the two steps 'light' and 'blue'.
  const source = (value as { _goboSource?: unknown })._goboSource;
  if (typeof source === 'string') {
    const whole = map.get(slotKey(source));
    if (whole !== undefined) return whole / 255;
  }

  // A pattern that may carry slot names. Unknown names would otherwise reach
  // the buffer as a non-number and read as 0, which is a dark light and no
  // error, so they are reported the first time one appears.
  //
  // The mapped value is divided by 255 because a value arriving from a pattern
  // is taken as an already-normalised 0-1 level. Passing the raw slot number
  // through would put every slot above 1, which clamps, so every named colour
  // would come out as full. The single names above divide as well: as a bare
  // number, a slot at DMX 1 would read as full.
  const reported = new Set<string>();
  return {
    queryArc(begin: number, end: number) {
      return (value as PatternLike).queryArc(begin, end).map((hap: { value: unknown }) => {
        const v = (hap as { value: unknown }).value;
        if (typeof v !== 'string') return hap;
        const hit = map.get(slotKey(v));
        if (hit === undefined) {
          if (!reported.has(v)) {
            reported.add(v);
            console.error(`[gobo] ${what}: no slot named "${v}". Available: ${names()}.`);
          }
          return { ...hap, value: 0 };
        }
        return { ...hap, value: hit / 255 };
      });
    },
  };
}

/**
 * A callback that returned a colour means the same as one that returned its
 * three components.
 *
 * Only a branded colour is spread. An array is left exactly as it was, because
 * `[255, 0, 0]` is a raw DMX triple in the 0-255 domain and reading it as a
 * colour would clamp it to 1 and turn full red into almost nothing.
 */
function spreadIfColor(result: unknown): unknown {
  if (isColor(result)) return [result.r, result.g, result.b];
  // A pattern of colours, as each(mini('<red blue>')) or a .palette() gives:
  // a colour chase rather than a level one, so it goes to the colour channels.
  // Read by looking at what the pattern holds over its first cycle, the way
  // colorPattern checks its tokens; a pattern of numbers stays a level.
  if (isPatternLike(result) && carriesColour(result)) {
    // Once per light, so it looks one bar ahead, or not at all when
    // eachFunction() has already read the pattern they all share.
    const c = colorPattern(result as Parameters<typeof colorPattern>[0], '.each()', _coloursRead.has(result as object) ? 0 : 1);
    return [c.r, c.g, c.b];
  }
  return result;
}

/** Refuse a misspelt colour in a pattern of them. */
function checkColours(pattern: unknown, what: string): void {
  if (!isPatternLike(pattern) || !carriesColour(pattern)) return;
  colorPattern(pattern as Parameters<typeof colorPattern>[0], what);
  _coloursRead.add(pattern as object);
}

/** The patterns of colours checkColours() has passed, and their shifted copies. */
const _coloursRead = new WeakSet<object>();

/**
 * Whether a pattern's values over its first cycle are colours rather than levels.
 *
 * Remembered per pattern, and passed on to the copies shiftEarly() makes: a
 * chase asks for every light it runs along, which on a thousand pixels held up
 * a run for two seconds.
 */
const _colourful = new WeakMap<object, boolean>();
function carriesColour(pattern: unknown): boolean {
  const known = _colourful.get(pattern as object);
  if (known !== undefined) return known;
  const found = hasColourIn(pattern);
  _colourful.set(pattern as object, found);
  return found;
}

function hasColourIn(pattern: unknown): boolean {
  try {
    const haps = (pattern as { queryArc(b: number, e: number): Array<{ value: unknown }> }).queryArc(0, 1);
    for (const h of haps.slice(0, 8)) {
      // A colour carried in a control object, as a fade or a place leaves it.
      const raw = h.value;
      const v = raw !== null && typeof raw === 'object' && toColorValue(raw) === null && 'value' in raw
        ? (raw as { value: unknown }).value
        : raw;
      if (toColorValue(v) !== null) return true;
      if (typeof v === 'string' && /^(#[\da-f]+|[a-z]+)$/i.test(v)) {
        try {
          colorFromToken(v, '.each()');
          return true;
        } catch {
          // A word that is not a colour: left to the level path, which names it.
        }
      }
    }
  } catch {
    // A pattern that throws when queried is left for the tick to report.
  }
  return false;
}

/**
 * A palette holding one stop is one colour.
 *
 * So `warm.slice(0, 1)` handed to a single light works, instead of failing
 * with "takes one colour, not 1" on an array that holds exactly one thing.
 */
function unwrapSingleStop(args: readonly unknown[]): readonly unknown[] {
  if (args.length === 1 && isPalette(args[0]) && (args[0] as unknown[]).length === 1) {
    return [toColorValue((args[0] as unknown[])[0])];
  }
  return args;
}

/**
 * The arguments of a call that paints one position, with a colour spelled in
 * quotes, or a pattern of colours, read into the colour it is.
 *
 * `strip.pixel(0, 'red')` would otherwise be taken as a level, and a word is no
 * level: the pixel would stay dark. Anything with no colour in it is left as
 * the level or the mix it was.
 */
function oneColour(given: readonly unknown[], what: string): readonly unknown[] {
  const args = unwrapSingleStop(given);
  if (args.length !== 1) return args;
  const spelled = typeof args[0] === 'string' ? /[a-z#]/i.test(args[0]) : isPatternLike(args[0]) && carriesColour(args[0]);
  return spelled ? [readColor(args, what)] : args;
}

/** Whether every argument spells a colour, which is what separates a run of
 *  stops from the per-component `r, g, b` spelling. */
function everyArgIsColour(args: readonly unknown[]): boolean {
  return args.length > 0 && args.every((a) => toColorValue(a) !== null);
}

/** The message for a call that paints one position and was handed a run. */
function oneColourOnly(what: string, count: number): Error {
  return new Error(
    `${what}: takes one colour, not ${count}. Use one of them, or play them in turn with '<red blue>', ` +
    `or with '<0 1 2>'.palette(warm) for a list called warm.`,
  );
}

/** Local shape test, so this file does not need dmx.ts's private helper. */
function isPatternLike(v: unknown): v is PatternLike {
  try {
    return typeof (v as PatternLike)?.queryArc === 'function';
  } catch {
    return false;
  }
}

/**
 * Drive every light-emitting channel of a fixture to one level.
 *
 * Shared by .off() and .full(), which differ only in the level. Channels that
 * steer or shape rather than emit (pan, tilt, gobo, a slotted colour wheel)
 * are left where they are: an operator killing the lights mid-show wants the
 * rig to go dark and keep its aim.
 *
 * A fixture with nothing to drive throws, so a blinder's .off() cannot leave
 * both bulbs lit and report success.
 */
/**
 * Drive every light-emitting channel of a fixture, and say how many there were.
 *
 * Separate from driveEmitters() so a group darkens exactly what the fixture's
 * own .off() does. Filtering role names against dim plus red, green, blue and
 * white would leave amber, UV, lime, the warm and cold halves of a blinder and
 * every mono strip cell burning through a group blackout, and group() is what
 * a rig is built from.
 */
function driveEveryEmitter(inst: FixtureInstance, def: FixtureDef, level: PatternOrValue): number {
  let driven = 0;
  if (level !== 0 && dimChannelsOf(def).length === 0) {
    const { mix, others } = emitterChannels(def, inst.startChannel);
    if (mix.length + others.length > 0) openMissingDimmer(inst.universe, [...mix, ...others]);
  }
  const flags = flagsOf(def);
  const dimmed = flags.size > 0 && masterChannelOf(def) !== undefined;
  for (const ch of def.channels) {
    if (!isEmitterChannel(ch)) continue;
    if (flags.has(ch.name)) {
      // One level on everything is white, which on a CMY head is the flags out
      // and the level on the dimmer. Going dark leaves them where they are, so
      // the beam does not flash white while the dimmer closes. With no dimmer
      // the flags are all there is to darken it with.
      if (!dimmed) inst.set(ch.name, flagFor(level));
      else if (level !== 0) inst.set(ch.name, 0);
      driven++;
      continue;
    }
    if (ch.type === 'strip') {
      // A strip channel is a nested strip instance; fill() covers every pixel
      // in one call, with as many values as that layout takes.
      const strip = inst[ch.name] as unknown as { fill: (...vs: PatternOrValue[]) => void } | undefined;
      if (strip && typeof strip.fill === 'function') {
        if (ch.pixelLayout === 'rgbw') strip.fill(level, level, level, level);
        else if (ch.pixelLayout === 'mono') strip.fill(level);
        else strip.fill(level, level, level);
        driven++;
      }
      continue;
    }
    inst.set(ch.name, level);
    driven++;
  }
  return driven;
}

function driveEmitters(
  inst: FixtureInstance,
  def: FixtureDef,
  level: 0 | 1,
  what: string,
): void {
  const driven = driveEveryEmitter(inst, def, level);

  if (driven === 0) {
    throw new Error(
      `Fixture "${def.name}"${what}: no channel on this fixture emits light, so this call would do nothing. ` +
      `Channels: ${def.channels.map((c) => `${c.name} (${c.type})`).join(', ')}. ` +
      `Give an emitter channel type 'intensity', or name it for the colour it drives.`,
    );
  }
}

/**
 * What can be called on a fixture, as written.
 *
 * Named setters first, in channel order, then the generic helpers that exist
 * on every fixture. A strip channel is listed by the methods it answers to
 * rather than as a setter, because it is not one.
 *
 * Exported because the library panel and the hover tooltip both need to say
 * this, and two descriptions of one fixture would eventually disagree.
 */
export function fixtureCommands(def: FixtureDef): string[] {
  const out: string[] = [];
  for (const ch of def.channels) {
    if (ch.type === 'strip') {
      const v = ch.pixelLayout === 'rgbw' ? 'r,g,b,w' : ch.pixelLayout === 'mono' ? 'v' : 'r,g,b';
      const chase = ch.pixelLayout === 'mono' ? 'chase()' : 'chase(red)';
      out.push(`${ch.name}.fill(${v})`);
      // The same call under the word the rest of the lights answer to, listed
      // so it can be found.
      if (ch.pixelLayout !== 'mono') out.push(`${ch.name}.color(${v})`);
      out.push(`${ch.name}.${chase}`, `${ch.name}.each(pattern)`);
      continue;
    }
    if (ch.slots !== undefined && ch.slots.length > 0) {
      // A slotted channel is picked by name, so show the first few names in
      // place of a value.
      const names = ch.slots.slice(0, 3).map((s) => `'${s.name}'`).join(' | ');
      const more = ch.slots.length > 3 ? ' | …' : '';
      out.push(`${ch.name}(${names}${more})`);
      continue;
    }
    out.push(`${ch.name}(v)`);
  }
  // A fixture whose emitters are its pixels answers to the emitter names as
  // well: `wash.red(1)` drives every red channel the strip has. Listed because
  // the tooltip and the library panel both read this list. Skipped when a
  // scalar channel of that name already put it in the list.
  for (const role of stripEmitterRoles(def)) {
    if (!out.includes(`${role}(v)`)) out.push(`${role}(v)`);
  }
  // Every light with something to dim. See .dim() in fixture().
  if (!def.channels.some((c) => c.name === 'dim')
    && (dimChannelsOf(def).length > 0 || (flagsOf(def).size === 0 && def.channels.some(isEmitterChannel)))) out.push('dim(v)');
  out.push('color(r,g,b)', 'mono(v)', 'temp(k)', 'full()', 'off()', 'solo()', 'set(name, v)', 'viz(kind)');
  return out;
}

/**
 * The emitter names a fixture's strip channels answer to.
 *
 * Read off the declared layout rather than off a built instance, so the command
 * list can be made from a definition alone, which is all the library panel has.
 * rgb and rgbw both drive red, green and blue; only rgbw has a white; a mono
 * strip is one level per cell with no colour to name, so it contributes none.
 */
function stripEmitterRoles(def: FixtureDef): string[] {
  const roles = new Set<string>();
  for (const ch of def.channels) {
    if (ch.type !== 'strip' || ch.pixelLayout === 'mono') continue;
    roles.add('red');
    roles.add('green');
    roles.add('blue');
    if (ch.pixelLayout === 'rgbw') roles.add('white');
  }
  return [...roles];
}

/**
 * What can be called on a pixel strip, by pixel layout.
 *
 * The three strips answer to the same methods with different arities, so the
 * list is generated from the value shape rather than written out three times
 * and left to drift.
 */
/**
 * Method names on every fixture. A channel that shares one keeps its channel
 * behaviour reachable through .set(name, v) rather than taking the method.
 */
const RESERVED_METHODS = new Set([
  'set', 'color', 'off', 'full', 'viz', 'mono', 'temp', 'solo',
  'channels', 'def', 'universe', 'startChannel', 'channelCount',
]);

/** The master dimmer as an absolute channel. See masterChannelOf(). */
function masterDimmerChannel(def: FixtureDef, startChannel: number): number | undefined {
  const master = masterChannelOf(def);
  return master === undefined ? undefined : startChannel + master.offset;
}

export function stripCommands(layout: 'rgb' | 'rgbw' | 'mono'): string[] {
  const v = layout === 'rgbw' ? 'r,g,b,w' : layout === 'mono' ? 'v' : 'r,g,b';
  const out = [
    `fill(${v})`, `pixel(i,${v})`, `pixelXY(x,y,${v})`, `row(y,${v})`, `column(x,${v})`,
    'each(pattern)', 'eachXY(pattern)',
  ];
  // A mono strip is levels, with no colour to name, so it gains no .color().
  if (layout !== 'mono') out.push(`color(${v})`, 'temp(k)');
  out.push('dim(v)', 'mono(v)');
  // Mono cells have one channel, so there is no colour to name and no rainbow
  // to chase across them.
  out.push(layout === 'mono' ? 'chase()' : 'chase(red)');
  if (layout !== 'mono') {
    out.push('pixelGrid(rows)', 'red(v)', 'green(v)', 'blue(v)');
    if (layout === 'rgbw') out.push('white(v)');
    out.push('rainbowChase()');
  }
  // off() and full() are on every kind of light, strips included. fill(0) is
  // no substitute: it throws on a colour strip, and there is no black to name,
  // which would leave three zeros as the only way to darken one.
  out.push('off()', 'full()', 'solo()', 'viz(kind)');
  return out;
}

/**
 * Options common to the three strip constructors.
 *
 * The `sim*` fields exist for strips that belong to something bigger: a strip
 * channel inside a fixture def is the visible part of that fixture, so its
 * element in the sim panel should describe the fixture that owns it rather
 * than the anonymous run of channels underneath.
 */
/** Option keys a scene may pass to a strip constructor. The sim* fields are
 *  set by fixture() and screen() for their embedded strips, never by a scene,
 *  so they are deliberately absent. */
export const STRIP_OPTION_KEYS = ['columns', 'serpentine', 'origin'] as const;

/** Set by fixture() and screen() on the strip they build. Accepted, never
 *  advertised: a scene has no reason to pass one. */
const STRIP_INTERNAL_KEYS = [
  'simLabel', 'movement', 'skipSim', 'simFixtureId', 'simPatchChannel', 'simCommands', 'simMaster', 'simShutters',
] as const;

export interface StripOptions extends StripGeometry {
  simLabel?: string;
  movement?: SimMovement;
  skipSim?: boolean;
  /** Owning fixture's patch id, when this strip is one channel of a fixture. */
  simFixtureId?: string;
  /** Owning fixture's start channel, which is not this strip's start. */
  simPatchChannel?: number;
  /** Owning fixture's full command list, replacing the strip's own. */
  simCommands?: string[];
  /** Absolute channel of a master dimmer the owning fixture puts over this
   *  strip, so the panel dims with it. */
  simMaster?: number;
  /** The owning fixture's shutters. See SimFixture.shutters. */
  simShutters?: SimFixture['shutters'];
}

/**
 * Load a fixture at a DMX address and return a named-channel setter object.
 *
 * @param startChannel  1-based DMX channel (first channel of the fixture). The
 *                      whole fixture must fit inside the universe. A patch
 *                      that would run past channel 512 throws rather than
 *                      dropping the channels that don't fit.
 * @param fixtureId     Built-in id ('rgbw', 'dim-rgb', 'moving-head-basic', …) or custom id
 * @param universe      DMX universe (default: 0). Art-Net / TouchDesigner
 *                      label the first universe as "Universe 0", so a node
 *                      configured for universe 0 works out of the box.
 *                      Pass 1, 2, 3, … to address additional universes.
 *                      sACN E1.31 requires universe ≥ 1.
 *
 * @example
 *   const par = fixture(1, 'rgb')
 *   par.red(sine())
 *   par.blue(0.5)
 *
 *   // Second universe
 *   const head = fixture(10, 'moving-head-basic', 1)
 *   head.pan(square().slow(4))
 *   head.dim(0.8)
 */
export function fixture(
  startChannel: number,
  fixtureId: string,
  universe = 0,
): FixtureInstance {
  // The two arguments the other way round, or the type left out. Caught before
  // the lookup, which would otherwise answer 'Unknown fixture "1"' about a
  // number nobody meant as a name.
  if (typeof startChannel === 'string' && typeof fixtureId === 'number') {
    throw new Error(
      `fixture(${JSON.stringify(startChannel)}, ${fixtureId}) has its arguments the other way round: `
      + `the address comes first, as in fixture(${fixtureId}, ${JSON.stringify(startChannel)}).`,
    );
  }
  if (typeof startChannel === 'string') {
    const kind = fixtureId ?? (Number.isNaN(Number(startChannel)) ? startChannel : 'rgb');
    throw new Error(
      Number.isNaN(Number(startChannel)) || startChannel === ''
        ? `fixture() needs the address set on the light first, as in fixture(1, ${JSON.stringify(kind)}).`
        : `The address is a number with no quotes, as in fixture(${Number(startChannel)}, ${JSON.stringify(kind)}).`,
    );
  }
  if (fixtureId === undefined) {
    throw new Error(
      `fixture(${startChannel}) needs the kind of light as well, as in fixture(${startChannel}, 'rgb'). `
      + 'The fixtures tab lists every kind.',
    );
  }
  const def = resolveFixture(fixtureId);

  // Patch-address guard, same contract as rgbStrip/rgbwStrip: a fixture that
  // does not fit the universe is a patching mistake. Clamping would light the
  // channels that fit and drop the rest, which looks like a broken fixture
  // instead of a bad patch. Throwing surfaces the address in the editor's
  // error banner before the scene goes out.
  if (!Number.isInteger(universe) || universe < 0) {
    throw new Error(`fixture: universe must be a non-negative integer (got ${universe})`);
  }
  if (!Number.isInteger(startChannel) || startChannel < 1) {
    throw new Error(`fixture: startChannel must be an integer >= 1 (got ${startChannel})`);
  }
  const lastChannel = startChannel + def.channelCount - 1;
  if (lastChannel > 512) {
    throw new Error(
      `fixture: "${fixtureId}" (${def.channelCount} channels) starting at ${startChannel} would run to channel ${lastChannel}, which exceeds 512 by ${lastChannel - 512}. Move it to a lower address or split across universes.`,
    );
  }

  claim(universe, startChannel, def.channelCount, `fixture "${fixtureId}"`);
  markLightChannels(def, universe, startChannel);

  // Note what could imply its own brightness, once at patch time, so the check
  // at the end of the run is a lookup rather than a walk of every definition.
  registerFixtureActivity(def, universe, startChannel);
  registerShutLight(def, universe, startChannel);
  registerAims(def, universe, startChannel);
  registerFinePairs(def, universe, startChannel);
  markAim(def, universe, startChannel);

  // A channel named `color` that has slots is a colour wheel, and .color()
  // dispatches a slot name to it. Resolved once, here, rather than per call.
  const wheel = def.channels.find((c) => c.name === 'color' && c.slots !== undefined && c.slots.length > 0);
  const slotChannel = wheel?.name;

  const flags = flagsOf(def);
  /** Put one component of a mix on every scalar channel that carries it. */
  const paintScalars = (role: MixRole, v: PatternOrValue): number => {
    let painted = 0;
    for (const c of def.channels) {
      // Resolved by role rather than by literal channel name, so a definition
      // spelling its channels Red_1, or r with type: 'color', reaches the
      // same mix as one spelling them red. mixRole() carries that rule.
      if (mixRole(c) === role) inst.set(c.name, v);
      else if (flags.get(c.name) === role) inst.set(c.name, flagFor(v));
      else continue;
      painted++;
    }
    return painted;
  };

  const inst: FixtureInstance = {
    def,
    universe,
    startChannel,

    set(channelName: string, ...args: [PatternOrValue?]): void {
      const ch = def.channels.find((c) => c.name === channelName);
      if (!ch) {
        throw new Error(
          `Fixture "${def.name}" has no channel "${channelName}". Available: ${def.channels.map((c) => c.name).join(', ')}`,
        );
      }
      if (ch.type === 'strip') {
        throw new Error(
          `Fixture "${def.name}" channel "${channelName}" is a pixel strip segment. Use .${channelName}.fill(r,g,b), .${channelName}.pixel(i, r, g, b), or .${channelName}.red(v) instead of .set().`,
        );
      }
      // Named for the channel rather than for set(), because the named setters
      // below all route through here and `.red()` is how it was written.
      const what = `.${channelName}()`;
      // A slotted channel accepts the slot's name as well as a raw level, so
      // resolve before the value contract is applied: a name is legitimate
      // here and would otherwise be rejected as a string.
      const raw = ch.slots !== undefined && ch.slots.length > 0
        ? resolveSlots(args[0] as PatternOrValue | string, ch.slots, what)
        : args[0];
      uni(universe, startChannel + ch.offset, channelValue(args.length === 0 ? [] : [raw], what));
    },

    slots(channelName: string): string[] {
      const ch = def.channels.find((c) => c.name === channelName);
      if (!ch) {
        throw new Error(
          `Fixture "${def.name}" has no channel "${channelName}". Available: ${def.channels.map((c) => c.name).join(', ')}`,
        );
      }
      return (ch.slots ?? []).map((s) => s.name);
    },

    channels(): string[] {
      return def.channels.map((c) => c.name);
    },

    viz(...args: VizKind[]): FixtureInstance {
      const { rgbw, dim } = lightLayout(def);
      _vizRegistry.push({
        ...vizCall(args, 'color'),
        universe,
        startChannel,
        channelCount: def.channelCount,
        rgbw,
        dim,
      });
      return inst;
    },

    color(...args) {
      // A colour value spreads into the three components it already holds, so
      // `wash.color(red)` and `wash.color(pick('warm'))` reach the same place
      // as `wash.color(1, 0, 0)`. Checked before the wheel branch below, which
      // also takes a single argument.
      args = unwrapSingleStop(args) as typeof args;
      // A run of stops needs somewhere to go, and how many places this fixture
      // has depends on what it is made of. A par is one position and a run has
      // nowhere to land on it; a pixel bar is as many positions as it has
      // pixels, and .fill() on its strip spreads a run across them, endpoint to
      // endpoint. So the same call means "this colour" on the par and "this
      // gradient" on the bar, the rule the rest of the colour paths follow:
      // `.color(warm)` on the 154-channel wash paints what
      // `.pixels.fill(warm)` paints.
      //
      // Where there is nowhere to spread it, the run is refused instead of
      // quietly painted with the first stop. Decided BEFORE the single-colour
      // branch below, which would otherwise take the first argument and drop
      // the rest without saying so.
      const stops = isPalette(args[0])
        ? (args[0] as unknown[]).length
        : (args.length > 1 && everyArgIsColour(args) ? args.length : 1);
      if (stops > 1) {
        const spread = colourStrips(inst, def);
        if (spread.length === 0) {
          throw oneColourOnly(`Fixture "${def.name}".color()`, stops);
        }
        // Handed on whole rather than decomposed, so the spacing of a gradient
        // is decided by the one readColorRun ladder inside .fill() instead of
        // being worked out a second time here and left to drift.
        for (const strip of spread) strip.fill(...(args as PatternOrValue[]));
        // A scalar emitter on the same fixture is one position, and leaving it
        // where it was would light a gradient across the pixels beside a colour
        // nothing in the scene asked for: the 154-channel wash has a scalar red
        // that `.red(0.5)` and the run would then disagree about. It takes the
        // run sampled at a single position, which is the first stop, read
        // through the same ladder rather than by reaching into args again.
        const single = readColorRun(args, 1, `Fixture "${def.name}".color()`)[0];
        // White stays opt-in here exactly as it is in the mixer below: a run
        // of colours is a mix, and a dedicated white would wash it out.
        paintScalars('red', single.r as PatternOrValue);
        paintScalars('green', single.g as PatternOrValue);
        paintScalars('blue', single.b as PatternOrValue);
        return;
      }
      // A colour, whether branded or spelled as three numbers in an array. The
      // array form is what .each() hands back; passed on as one argument,
      // channelValues would ask for all three.
      const asColour = toColorValue(args[0]);
      if (args.length === 1 && asColour !== null) {
        inst.color(
          asColour.r as PatternOrValue,
          asColour.g as PatternOrValue,
          asColour.b as PatternOrValue,
        );
        return;
      }
      // A colour wheel is picked by slot name, by raw DMX value, or by a
      // pattern stepping through slots, and a def is free to call that channel
      // `color`. On a fixture that has one, a single argument is that channel;
      // a mix is three, and full is none. Counting arguments separates them
      // where inspecting types would not: a wheel takes numbers and patterns
      // too, so only the arity says which call this is.
      //
      // This stays ahead of the colour-token rule below. On a fixture with a
      // slotted wheel, `head.color(mini('<red blue>'))` means slot names, which
      // is the documented case resolveSlots() exists for.
      if (args.length === 1 && slotChannel !== undefined) {
        inst.set(slotChannel, args[0] as PatternOrValue | string);
        return;
      }
      // A quoted colour on a fixture with no wheel to send it to goes to the
      // colour reader, the same path a strip's .fill() takes, so it gets the
      // reader's messages. The component path would complain about arity
      // ("needs all 3 of r, g, b (got 1)"), which is no help to someone who
      // has typed a colour.
      // A quoted colour is mini-notation, as in Strudel, so it reads the same as
      // a pattern of colour names: `wash.color('red')`, `wash.color('<red blue>')`.
      // A pattern of colour names on a fixture with no wheel: one colour that
      // changes with the pattern, so `wash.color(mini('r - g - b'))` works.
      if (args.length === 1 && (typeof args[0] === 'string' || isPatternLike(args[0]))) {
        const c = readColor(args, `Fixture "${def.name}".color()`);
        inst.color(c.r as PatternOrValue, c.g as PatternOrValue, c.b as PatternOrValue);
        return;
      }
      // Skip channels that don't exist on this fixture so the same call
      // is portable across rgb / rgbw / dim-rgbw / moving-head etc. Each
      // channel is set independently; patterns and constants both flow
      // through inst.set() the same way as a named-channel setter would.
      const [r, g, b] = channelValues(args.slice(0, 3), ['r', 'g', 'b'], '.color()');
      let painted = 0;
      // White stays opt-in: a three-argument call is a colour mix that the
      // fixture's own white channel would wash out. Read once, because the
      // pixels below take the same value.
      const w = args.length > 3 ? channelValue([args[3]], '.color() w') : undefined;
      painted += paintScalars('red', r);
      painted += paintScalars('green', g);
      painted += paintScalars('blue', b);
      if (w !== undefined) painted += paintScalars('white', w);
      // A fixture whose colour lives in its pixels still has colour. An emitter
      // name means that emitter everywhere the fixture has one, so a mix means
      // every pixel of every colour strip, which is what .fill() on that strip
      // writes. A mono strip is one level per cell with no colour to mix, so it
      // is left alone here exactly as the named setters leave it.
      for (const ch of def.channels) {
        if (ch.type !== 'strip' || ch.pixelLayout === 'mono') continue;
        const strip = inst[ch.name] as { fill?: (...vs: PatternOrValue[]) => void } | undefined;
        if (typeof strip?.fill !== 'function') continue;
        // Three values unless the call named a white and the strip has one to
        // take it. An RGBW strip handed three leaves its W where the scene put
        // it, which is the rule every colour path follows: .full() is the call
        // that lights every emitter.
        if (ch.pixelLayout === 'rgbw' && w !== undefined) strip.fill(r, g, b, w);
        else strip.fill(r, g, b);
        painted++;
      }
      // A fixture with no colour channels at all cannot honour this, and
      // returning quietly would leave the scene looking correct and the light
      // unchanged.
      if (painted === 0 && wheel !== undefined) {
        // Its colour is a wheel, so the mix goes to the slot that is nearest.
        const mix = [r, g, b].map((v) => (typeof v === 'number' ? (v > 1 ? v / 255 : v) : NaN));
        const slot = wheelSlotFor(wheel.slots!, [mix[0], mix[1], mix[2]]);
        if (slot !== null) {
          inst.set(wheel.name, slot);
          return;
        }
        throw new Error(
          `Fixture "${def.name}".color(): this light has a colour wheel, and no slot on it is that colour. ` +
          `Name one in quotes, as in .color('${wheel.slots![0].name}'). Its slots: ${wheel.slots!.map((s) => s.name).join(', ')}.`,
        );
      }
      if (painted === 0) {
        throw new Error(
          `Fixture "${def.name}".color(): this fixture has no red/green/blue channels. ` +
          `Channels: ${def.channels.map((c) => c.name).join(', ')}. ` +
          `A colour channel is one named red, green, blue or white, in any case and ` +
          `with any trailing number, or one spelled r/g/b/w and declared type: 'color'.`,
        );
      }
    },

    off() {
      withoutOverwriteNotice(() => { driveEmitters(inst, def, 0, '.off()'); });
    },

    full() {
      driveEmitters(inst, def, 1, '.full()');
    },

    mono(...v) {
      // White at a level, on a light of any shape: a master, three colours,
      // four, a strip of pixels. .dim() keeps the colour and this replaces it.
      const level = channelValue(v, `Fixture "${def.name}".mono()`);
      if (driveEveryEmitter(inst, def, level) === 0) {
        throw new Error(
          `Fixture "${def.name}".mono(): no channel on this fixture emits light. ` +
          `Channels: ${def.channels.map((c) => `${c.name} (${c.type})`).join(', ')}.`,
        );
      }
    },

    temp(kelvin) {
      // Lighting talks in Kelvin: 3200 is tungsten, 5600 daylight, 2000
      // candlelight, and "warmer" means a smaller number. This saves mixing
      // that out of r, g and b by eye.
      inst.color(readTemperature(kelvin, `Fixture "${def.name}".temp()`));
    },

    solo() {
      soloExcept(inst);
    },
  } as FixtureInstance;

  // Known to .solo(), which needs to darken everything that is not this.
  registerPatchedLight(inst, () => { driveEveryEmitter(inst, def, 0); });

  // Resolve movement channels once so both the embedded strip (if any)
  // and the globe registration (if any) can share the same SimMovement.
  const movement = collectMovement(def, startChannel);

  // Attach named accessors.
  //   - Scalar channels become setter functions: par.red(v)
  //   - 'strip' channels become nested Rgb/Rgbw StripInstance objects:
  //         bar.pixels.fill(r, g, b)      // pixelLayout: 'rgb'  (default)
  //         bar.pixels.fill(r, g, b, w)   // pixelLayout: 'rgbw'
  for (const ch of def.channels) {
    if (ch.type === 'strip') {
      const pixelCount = ch.pixelCount ?? 0;
      if (pixelCount < 1) {
        throw new Error(
          `Fixture "${def.name}" channel "${ch.name}" is type 'strip' but has no valid pixelCount (got ${ch.pixelCount}).`,
        );
      }
      const stripStart = startChannel + ch.offset;
      const stripOpts: StripOptions = {
        simLabel: `${fixtureId} · ${ch.name}`,
        movement,
        // This strip is the fixture's visible part, so its tooltip speaks for
        // the whole fixture: the call that patched it and every channel it
        // answers to. Without this a 154-channel wash would hover as an
        // anonymous run of pixels with no sign of its strobe channels.
        simFixtureId: fixtureId,
        simPatchChannel: startChannel,
        simCommands: fixtureCommands(def),
        // A master dimmer over the whole fixture dims its pixels too, on the
        // rig and therefore on screen.
        simMaster: masterDimmerChannel(def, startChannel),
        simShutters: shuttersOf(def, startChannel),
        // A grid declared on the channel travels with the fixture, so a scene
        // says pixelXY without repeating the wash's dimensions.
        columns: ch.columns,
        serpentine: ch.serpentine,
        origin: ch.origin,
      };
      inst[ch.name] =
        ch.pixelLayout === 'rgbw'
          ? rgbwStrip(stripStart, pixelCount, universe, stripOpts)
          : ch.pixelLayout === 'mono'
            ? monoStrip(stripStart, pixelCount, universe, stripOpts)
            : rgbStrip(stripStart, pixelCount, universe, stripOpts);
      // The pixels are part of this light, so soloing them soloes the light.
      _stripOwner.set(inst[ch.name] as object, inst);
    } else {
      // A channel must not take a generic method's name away from it. A def
      // with a channel called `color`, which is what the docs recommend for a
      // colour wheel, would otherwise overwrite the r,g,b mixer:
      // `head.color(1, 0, 0)` would drive the wheel channel to full and drop
      // the green and blue arguments, with no error. The generic call stays,
      // and dispatches to the channel when handed a slot name; anything else
      // named after a method is reachable through .set().
      if (RESERVED_METHODS.has(ch.name)) continue;
      // A rest parameter, so a call with no argument stays distinguishable
      // from one that passed undefined: `par.red()` means full while
      // `par.red(somethingBroken)` still reports.
      inst[ch.name] = (...args: [(PatternOrValue | string)?]) => inst.set(ch.name, ...args);
    }
  }

  // ── Emitter names reach the pixels too ──
  //
  // The loop above only sees scalar channels. Without this, on a fixture whose
  // emitters ARE its strip, `wash.red(1)` would reach nothing (no such
  // method), or on a fixture that also has a scalar red, light one channel
  // while 48 pixels stay dark. An emitter name on a fixture means that emitter
  // everywhere the fixture has one, the same rule .off() and .full() follow
  // and a group applies through the same fixture.
  //
  // Only the roles a strip answers to are attached, so a mono strip, which is
  // one level per cell with no colour, gains nothing.
  const stripInstances = def.channels
    .filter((c) => c.type === 'strip')
    .map((c) => ({ name: c.name, strip: inst[c.name] as Record<string, unknown> }));
  for (const role of stripEmitterRoles(def)) {
    // A method on every fixture keeps its name. No strip role is on that list;
    // the guard covers the list growing, because a silently replaced .off() is
    // the worst failure this file could have.
    if (RESERVED_METHODS.has(role)) continue;
    // A strip channel named for a role keeps its own object: it answers .fill()
    // and .pixel(), and a setter here would take its place.
    if (stripInstances.some((s) => s.name === role)) continue;
    const targets = stripInstances
      .map((s) => s.strip)
      .filter((s) => typeof s[role] === 'function');
    if (targets.length === 0) continue;
    const hasScalar = def.channels.some((c) => c.name === role && c.type !== 'strip');
    inst[role] = (...args: [(PatternOrValue | string)?]): void => {
      if (hasScalar) inst.set(role, ...args);
      for (const s of targets) (s[role] as (...a: unknown[]) => void)(...args);
    };
  }

  // .dim() on a light that calls its dimmer something else, and on one that
  // has none, where the level goes on the colour. A CMY head with no dimmer is
  // left out: its flags darken it by closing.
  if (inst.dim === undefined) {
    const dimmers = dimChannelsOf(def);
    const { mix, others } = emitterChannels(def, startChannel);
    const channels = [...mix, ...others];
    if (dimmers.length > 0) {
      inst.dim = (...args: [(PatternOrValue | string)?]): void => { for (const name of dimmers) inst.set(name, ...args); };
    } else if (channels.length > 0 && flagsOf(def).size === 0) {
      const light = { universe, channels, white: mix.length > 0 ? mix : others, name: def.name };
      inst.dim = (...args: [PatternOrValue?]): void => dimWithout(light, channelValue(args, '.dim()'));
    }
  }

  // ── Register with the sim panel ──
  // If the fixture has a strip channel the embedded rgbStrip/rgbwStrip call
  // above registers the visible element, so skip the "main" globe here to
  // avoid showing an extra ghost face for dim/strobe control channels.
  // Otherwise, pick a renderer based on whichever standard channels the
  // def exposes (rgb/w preferred; fall back to just a dimmer).
  const hasStrip = def.channels.some((c) => c.type === 'strip');
  if (!hasStrip) {
    // Resolved by role, not by literal name, so the panel draws whatever
    // .color() can paint, and every lamp .off() can darken.
    const { rgbw, dim: dimOffset } = lightLayout(def);

    if (rgbw !== undefined) {
      registerSimFixture({
        label: fixtureId,
        type: def.name,
        universe,
        startChannel,
        channelCount: def.channelCount,
        fixtureId,
        commands: fixtureCommands(def),
        movement,
        shutters: shuttersOf(def, startChannel),
        render: { kind: 'globe-rgbw', ...rgbw, dim: dimOffset },
      });
    } else if (dimOffset !== undefined) {
      registerSimFixture({
        label: fixtureId,
        type: def.name,
        universe,
        startChannel,
        channelCount: def.channelCount,
        fixtureId,
        commands: fixtureCommands(def),
        movement,
        shutters: shuttersOf(def, startChannel),
        render: { kind: 'globe-dim', dim: dimOffset, ...(wheel === undefined ? {} : { wheel: { offset: wheel.offset, slots: wheel.slots! } }) },
      });
    }
    // else: nothing visible to render (no colour, no dim), so nothing is
    // added to the sim. Movement-only fixtures (rare) need a colour or dim
    // channel to get an element to track.
  }

  return chained(inst);
}

/** List all available fixture ids (built-in + custom). */
export function listFixtures(): string[] {
  return [
    ...Object.keys(BUILT_IN_FIXTURES),
    ...Object.keys(_customFixtures),
  ];
}

// ─── RGB pixel strip ──────────────────────────────────────────────────────────
// A variable-length fixture: N pixels × 3 channels (R, G, B).
// Not stored as a FixtureDef because the channel count is user-specified.

// ─── Strip geometry ──────────────────────────────────────────────────────────
//
// A 12x4 pixel wash is one strip channel as far as DMX is concerned. Declaring
// the width once keeps `i % 12` and `Math.floor(i / 12)` out of every scene
// that wants a column sweep, and puts that arithmetic in the fixture, where it
// can also account for how the thing is wired.
//
// A plain line of pixels is the same model with one row, so nothing needs a
// special case: width defaults to pixelCount and height to 1.

export interface StripGeometry {
  /** Pixels per row. Defaults to the whole strip, i.e. a single row. */
  columns?: number;
  /**
   * The wiring snakes, so odd rows run right to left. Physically the norm on
   * matrices built from a single strip folded back on itself, and the only way
   * to tell is from the fixture, so it has to be declared.
   */
  serpentine?: boolean;
  /**
   * Which physical corner DMX pixel 0 sits in. Default 'top-left', the way an
   * image is read.
   *
   * Plenty of fixtures scan the other way. A cheap matrix strobe can start at
   * the bottom right and run right to left then upward, which makes every
   * scene written against it mirrored and upside down unless the fixture says
   * so. Declaring the corner means `pixelXY(0, 0)` is the top left of the
   * picture on every fixture, whatever its wiring does.
   *
   * A single-row strip uses only the horizontal half, so 'top-right' is how
   * you reverse one.
   */
  origin?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
}

/**
 * Resolve a strip's grid, and give it a way to turn (x, y) into a pixel index.
 *
 * Returned as a small object rather than free functions so both strip kinds
 * share one implementation of the serpentine flip, which is the part that is
 * easy to get subtly wrong and invisible until the hardware is in front of you.
 */
/** Picture-order to wire-order map, for the sim panel. */
function simGrid(geo: { width: number; height: number; index(x: number, y: number): number }): SimGrid {
  const order: number[] = [];
  for (let y = 0; y < geo.height; y++) {
    for (let x = 0; x < geo.width; x++) order.push(geo.index(x, y));
  }
  return { columns: geo.width, rows: geo.height, order };
}

function resolveGeometry(pixelCount: number, geo: StripGeometry, what: string) {
  const columns = geo.columns ?? pixelCount;
  if (!Number.isInteger(columns) || columns < 1) {
    throw new Error(`${what}: columns must be an integer >= 1 (got ${geo.columns})`);
  }
  if (pixelCount % columns !== 0) {
    throw new Error(
      `${what}: ${pixelCount} pixels do not divide into rows of ${columns}. ` +
      `A partial row would put the grid out of step with the hardware, so pick a width that divides ${pixelCount}.`,
    );
  }
  const width = columns;
  const height = pixelCount / columns;
  const serpentine = geo.serpentine === true;

  const origin = geo.origin ?? 'top-left';
  const ORIGINS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  if (!ORIGINS.includes(origin)) {
    throw new Error(`${what}: origin must be one of ${ORIGINS.join(', ')} (got ${geo.origin})`);
  }
  const flipX = origin.endsWith('right');
  const flipY = origin.startsWith('bottom');

  return {
    width,
    height,
    /**
     * Grid position to pixel index.
     *
     * Two independent facts about the hardware, applied in order:
     *
     *   origin      where pixel 0 physically is, which fixes the direction the
     *               run travels in both axes
     *   serpentine  whether the run then folds back on alternate rows
     *
     * Callers always address the picture: (0, 0) is its top left. Everything
     * below converts that to whatever order the strip is wired in.
     */
    index(x: number, y: number): number {
      if (!Number.isInteger(x) || x < 0 || x >= width) {
        throw new Error(`${what}: x ${x} out of range [0, ${width - 1}]`);
      }
      if (!Number.isInteger(y) || y < 0 || y >= height) {
        throw new Error(`${what}: y ${y} out of range [0, ${height - 1}]`);
      }
      // Into wire space: which row and column of the RUN this picture position
      // falls on.
      let wx = flipX ? width - 1 - x : x;
      const wy = flipY ? height - 1 - y : y;
      // A serpentine run reverses every other row of the run itself, so this
      // is measured on wy rather than on the caller's y.
      if (serpentine && wy % 2 === 1) wx = width - 1 - wx;
      return wy * width + wx;
    },
    /**
     * Picture-sequential position to pixel index on the wire.
     *
     * The whole API speaks in picture order: position 0 is the top left, and
     * counting runs along the top row. Only the geometry knows where that
     * lands on the wire. Without this, .pixel(i) and .each() would address raw
     * DMX order while pixelXY addressed the picture, so a reversed strip would
     * come out corrected through one method and not the other.
     *
     * With the default origin and no serpentine this is the identity, so a
     * plain strip is addressed in wire order.
     */
    seq(i: number): number {
      return this.index(i % width, Math.floor(i / width));
    },
    /**
     * Grid position to picture-sequential position.
     *
     * Deliberately NOT the wire index: callers hand this to .pixel(), which
     * applies the wiring itself. Doing it here as well would transform twice
     * and land on the wrong pixel whenever the origin is not the default.
     */
    pos(x: number, y: number): number {
      if (!Number.isInteger(x) || x < 0 || x >= width) {
        throw new Error(`${what}: x ${x} out of range [0, ${width - 1}]`);
      }
      if (!Number.isInteger(y) || y < 0 || y >= height) {
        throw new Error(`${what}: y ${y} out of range [0, ${height - 1}]`);
      }
      return y * width + x;
    },
  };
}

/**
 * Chainable result of `strip.pixelGrid(values)`. The grid is already
 * applied (default: explicit pixels, rest at 0). Call one of the methods
 * to overwrite with a fill mode:
 *
 *   .repeat()  tile the input pattern across the strip
 *   .hold()    keep the last input pixel for every pixel after it
 *   .mirror()  reflect the input back so the pattern reads symmetrically
 *
 * The chain methods return `void`: the operation is destructive, not a
 * transform you can keep chaining onto.
 */
export interface PixelGridFill {
  repeat(): void;
  hold(): void;
  mirror(): void;
}

/**
 * Every spelling of a colour, or of a run of them, that a colour call accepts.
 *
 * Written once and shared, because the implementations read all of these
 * through the one ladder in readColorStops(). Separate declarations drift
 * behind it, and a scene that runs correctly then fails to typecheck.
 *
 * `readonly Color[]` covers both ways to write a run (`color(red, blue)` as
 * separate arguments and `color([red, blue])` as one array), because a rest
 * parameter of colours and an array of colours are the same list.
 */
export type ColorRunArgs =
  | []
  | [color: Color]
  | [colors: readonly Color[]]
  | [pattern: PatternLike]
  | readonly Color[]
  | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue];

/**
 * The same, on something that has a white emitter to opt into.
 *
 * Kept separate so an RGB strip cannot be handed four values: it has three
 * channels per pixel, and a fourth would be read as a colour count it does not
 * have and dropped without a word.
 */
export type ColorRunArgsW =
  | ColorRunArgs
  | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue, w: PatternOrValue];

export interface StripInstance {
  readonly universe: number;
  readonly startChannel: number;
  readonly pixelCount: number;
  /** Total DMX channels consumed (pixelCount * 3). */
  readonly channelCount: number;

  /** Pixels across one row. A plain line of pixels is width = pixelCount. */
  readonly width: number;
  /** Rows. A plain line of pixels is height = 1. */
  readonly height: number;

  /**
   * Set one pixel by grid position. x runs left to right, y top to bottom,
   * both 0-indexed. Same value shapes as pixel().
   *
   * @example
   *   wash.pixels.pixelXY(3, 1, 1, 0, 0)   // column 3, row 1, red
   */
  pixelXY(
    x: number,
    y: number,
    ...args:
      | []
      | [brightness: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue]
  ): void;

  /** Set every pixel in one row (0-indexed from the top). */
  row(
    y: number,
    ...args:
      | []
      | [brightness: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue]
  ): void;

  /** Set every pixel in one column (0-indexed from the left). */
  column(
    x: number,
    ...args:
      | []
      | [brightness: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue]
  ): void;

  /**
   * Run a pattern per pixel, shifted by its grid position: `spreadX` and
   * `spreadY` are how many cycles the shift adds up to over the columns and
   * the rows. For a sweep, a wipe or a diagonal. (The function form from
   * 0.5 scenes is still accepted, so those scenes run; it is not documented.)
   *
   * @example
   *   wash.pixels.eachXY(sine.slow(4), 4)
   */
  eachXY(
    fn: EachXYArg<PatternOrValue | PatternOrValue[]>,
    spreadX?: number,
    spreadY?: number,
  ): void;

  /**
   * Set every pixel to the same r/g/b. Each arg may be a pattern or number.
   * Omit all three for full white.
   *
   * Several colours are a gradient, spread endpoint to endpoint across the
   * strip. One colour repeats, so `.fill(red)` is every pixel red.
   */
  fill(...args: ColorRunArgs): void;

  /**
   * The same call as `.fill()`, under the word a scene reaches for.
   *
   * `.color()` is how every other kind of light here is told what colour to
   * be, so a scene written with `par.color(red)` uses the same word on a strip.
   */
  color(...args: ColorRunArgs): void;

  /**
   * Every pixel dark. The same word a fixture and a group answer to, so a
   * blackout line does not have to know which kind of light it is addressing.
   */
  off(): void;

  /** Every emitter on this strip at full, the dedicated white included. */
  full(): void;
  /** Brightness, over whatever colour the strip has. Omit the value for full. */
  dim(...v: [PatternOrValue?]): void;

  /**
   * Every pixel at one level: white, as bright as asked for. The same word a
   * fixture and a group answer to.
   *
   * @example
   *   bar.mono(0.4)
   *   bar.mono(pulse(4))
   */
  mono(...v: [PatternOrValue?]): void;

  /**
   * Every pixel white at a colour temperature, in Kelvin. 3200 is tungsten,
   * 5600 daylight. Sets the colour of the white; brightness is separate.
   */
  temp(kelvin: PatternOrValue): void;

  /** Darken every other light this scene patched, and leave this one alone. */
  solo(): void;


  /**
   * Set a single pixel (0-indexed). Three shapes:
   *   pixel(i)                     → monochrome at full
   *   pixel(i, brightness)         → monochrome (R = G = B = brightness)
   *   pixel(i, r, g, b)            → full RGB
   * The monochrome form is the usual chase-loop shorthand: it saves
   * repeating the same pattern three times.
   */
  pixel(
    index: number,
    ...args:
      | []
      | [brightness: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue]
  ): void;

  /**
   * Set pixels from an array-of-rows. Each inner array is one pixel:
   * `[r, g, b]`. Missing channels default to 0. Pixels beyond the input
   * stay at 0; chain .repeat() / .hold() / .mirror() to fill them.
   *
   * @example
   *   strip.pixelGrid([
   *     [1, 0, 0],   // red
   *     [0, 1, 0],   // green
   *     [0, 0, 1],   // blue
   *   ]).repeat()
   */
  pixelGrid(rows: PatternOrValue[][]): PixelGridFill;

  /**
   * Run a pattern per pixel, a step later on each; `spread` is how many
   * cycles those steps add up to along the strip. (The function form from
   * 0.5 scenes is still accepted, so those scenes run; it is not documented.)
   *
   * @example
   *   strip.each(cosine.slow(2).range(-7, 1), 2)   // monochrome walk
   *   strip.color(red)
   *   strip.each(sine.slow(2))                      // a chase in that colour
   */
  each(fn: EachArg<PatternOrValue | PatternOrValue[]>, spread?: number): void;

  /** Set just the red channel on every pixel. Omit the value for full. */
  red(...v: [PatternOrValue?]): void;
  /** Set just the green channel on every pixel. Omit the value for full. */
  green(...v: [PatternOrValue?]): void;
  /** Set just the blue channel on every pixel. Omit the value for full. */
  blue(...v: [PatternOrValue?]): void;

  /**
   * Opt into one or more inline editor visualizations for this strip. The
   * editor scans the source for `.viz(...)` call sites and drops a live
   * mini-preview widget at the end of that line. Default kind is 'strip'.
   *
   * @example
   *   const strip = rgbStrip(12, 10).viz('strip')
   */
  viz(...kinds: VizKind[]): StripInstance;

  /**
   * Built-in rainbow chase: a single bright pixel sweeps across the strip
   * while its colour slowly walks through the full hue wheel. Options:
   * `speed` (beats/pass), `narrow` (peak sharpness), `rainbowSpeed`
   * (beats/cycle), `packets` (simultaneous chase dots). See 'effects' in
   * the docs for the mechanics.
   */
  /**
   * A band of colour travelling along the strip. No callback needed.
   *
   * @example
   *   strip.chase(red)                       // one lap every 4 cycles
   *   strip.chase(blue, { cycles: 2 })       // faster
   *   strip.chase(white, { width: 0.2 })     // tight moving band
   *   strip.chase(1, 0.4, 0)                 // a mix, spelled as .color() spells it
   */
  chase(colors: readonly Color[], opts?: ChaseOptions): ChaseHandle;
  chase(color: Color, opts?: ChaseOptions): ChaseHandle;
  chase(r: number, g: number, b: number, opts?: ChaseOptions): ChaseHandle;
  rainbowChase(opts?: RainbowChaseOptions): void;
}

/**
 * Create an RGB pixel strip starting at a DMX address.
 *
 * Each pixel is 3 channels (R, G, B), laid out contiguously. A 40-pixel strip
 * occupies 120 channels. The pattern engine queries each channel on every tick,
 * so per-pixel patterns (e.g. phase-shifted chases) work as they do on PARs.
 *
 * Pass `columns` to treat it as a grid: a 48-pixel wash wired 12 across is
 * `rgbStrip(1, 48, 0, { columns: 12 })`, and gains pixelXY / row / column /
 * eachXY. Without it the strip is a single row, which the same methods still
 * work on.
 *
 * @param startChannel  1-based DMX channel of the first pixel's red channel
 * @param pixelCount    Number of pixels (>= 1)
 * @param universe      DMX universe (default 0, matching Art-Net convention)
 * @param opts          columns / serpentine for a grid; sim metadata
 *
 * @example
 *   const strip = rgbStrip(1, 40)
 *   strip.fill(sine.slow(4), 0, cosine.slow(4))
 *
 *   // Per-pixel chase
 *   strip.each(sine.slow(4), 4)
 *
 *   // As a grid
 *   const wash = rgbStrip(1, 48, 0, { columns: 12 })
 *   wash.eachXY(sine.slow(4), 4)
 */
export function rgbStrip(
  startChannel: number,
  pixelCount: number,
  universe = 0,
  opts: StripOptions = {},
): StripInstance {
  if (!Number.isFinite(pixelCount) || pixelCount < 1) {
    throw new Error(`rgbStrip: pixelCount must be >= 1 (got ${pixelCount})`);
  }
  checkOptions(opts as Record<string, unknown>, STRIP_OPTION_KEYS, 'rgbStrip()', STRIP_INTERNAL_KEYS);
  // A strip a fixture built is inside that fixture's own claim, made when it
  // was patched, so claiming it again would collide with it. simFixtureId is
  // set only on that path.
  if (opts.simFixtureId === undefined) {
    claim(universe, startChannel, pixelCount * 3, 'rgbStrip()');
    for (let c = 0; c < pixelCount * 3; c++) markMasterTarget(universe, startChannel + c);
  }
  // Registered after the instance exists, at the end of this builder.
  const geo = resolveGeometry(pixelCount, opts, 'rgbStrip');
  const channelCount = pixelCount * 3;
  const lastChannel = startChannel + channelCount - 1;
  if (startChannel < 1) {
    throw new Error(`rgbStrip: startChannel must be >= 1 (got ${startChannel})`);
  }
  if (lastChannel > 512) {
    throw new Error(
      `rgbStrip: ${pixelCount} pixels starting at ${startChannel} would run to channel ${lastChannel}, which exceeds 512. Split across universes.`,
    );
  }

  /** Every channel of the strip, for .dim(). */
  const lamps = Array.from({ length: channelCount }, (_, i) => startChannel + i);

  const inst: StripInstance = {
    universe,
    startChannel,
    pixelCount,
    channelCount,
    width: geo.width,
    height: geo.height,

    pixelXY(x, y, ...args) {
      inst.pixel(geo.pos(x, y), ...(args as []));
    },

    row(y, ...args) {
      const paint = oneColour(args, `.row(${y})`);
      for (let x = 0; x < geo.width; x++) inst.pixel(geo.pos(x, y), ...(paint as []));
    },

    column(x, ...args) {
      const paint = oneColour(args, `.column(${x})`);
      for (let y = 0; y < geo.height; y++) inst.pixel(geo.pos(x, y), ...(paint as []));
    },

    eachXY(arg, spreadX, spreadY) {
      const fn = eachXYFunction(arg, spreadX, spreadY);
      for (let y = 0; y < geo.height; y++) {
        for (let x = 0; x < geo.width; x++) {
          const result = spreadIfColor(fn(x, y, geo.width, geo.height));
          const i = geo.index(x, y);
          const base = startChannel + i * 3;
          if (Array.isArray(result)) {
            for (let c = 0; c < 3; c++) {
              uni(universe, base + c, c < result.length
                ? channelValue([result[c]], `.eachXY() (${x}, ${y}) ${'rgb'[c]}`)
                : 0);
            }
          } else {
            const v = channelValue([result], `.eachXY() (${x}, ${y})`);
            // Scales a colour already set, or lights white. See levelOnColour.
            levelOnColour(universe, [base, base + 1, base + 2], v);
          }
        }
      }
    },

    fill(...args) {
      // Nothing at all is full, and three or more values that are not colours
      // is the per-component spelling. Both are handled here, so the
      // documented `.fill(sine(), 0, cosine())` cannot be captured below.
      if (args.length === 0 || (args.length >= 3 && !everyArgIsColour(args))) {
        const [r, g, b] = channelValues(args, ['r', 'g', 'b'], '.fill()');
        for (let i = 0; i < pixelCount; i++) {
          const base = startChannel + geo.seq(i) * 3;
          uni(universe, base,     placeAcross(r, i, pixelCount));
          uni(universe, base + 1, placeAcross(g, i, pixelCount));
          uni(universe, base + 2, placeAcross(b, i, pixelCount));
        }
        return;
      }
      // A colour, several colours, a palette, or a pattern of colour tokens.
      // Several stops spread across the strip, endpoint to endpoint. One stop
      // repeats by identity, so `.fill(red)` sets every pixel to red.
      const placed = placedColours(args, pixelCount, '.fill()');
      const run = placed ?? readColorRun(args, pixelCount, '.fill()');
      for (let i = 0; i < pixelCount; i++) {
        const base = startChannel + (placed ? geo.seq(i) : i) * 3;
        const c = run[i];
        const [r, g, b] = channelValues([c.r, c.g, c.b], ['r', 'g', 'b'], `.fill() pixel ${i}`);
        uni(universe, base,     r);
        uni(universe, base + 1, g);
        uni(universe, base + 2, b);
      }
    },

    off() {
      // Every fixture and every group answers .off(), so a strip does too.
      // fill(0) throws on a colour strip and there is no black to name, which
      // would leave three zeros as the only way to darken one.
      withoutOverwriteNotice(() => { inst.fill(0, 0, 0); });
    },

    dim(...v) {
      dimStrip(channelValue(v, '.dim()'), { universe, startChannel, pixelCount, stride: 3, order: (i) => geo.seq(i) });
    },

    full() {
      openMissingDimmer(universe, lamps);
      // The same rule .full() follows on a fixture: every emitter up, the
      // dedicated white included.
      inst.fill(1, 1, 1);
    },

    mono(...v) {
      openMissingDimmer(universe, lamps);
      // Every emitter at one level: white, at whatever brightness was asked
      // for, the dedicated white included where there is one.
      const level = channelValue(v, '.mono()');
      inst.fill(level, level, level);
    },

    temp(kelvin) {
      inst.fill(readTemperature(kelvin, '.temp()'));
    },

    solo() {
      soloExcept(inst);
    },

    color(...args) {
      inst.fill(...(args as []));
    },

    pixel(index, ...args) {
      if (!Number.isInteger(index) || index < 0 || index >= pixelCount) {
        throw new Error(
          `rgbStrip: pixel index ${index} out of range [0, ${pixelCount - 1}]`,
        );
      }
      args = oneColour(args, `.pixel(${index})`) as typeof args;
      // One position, so a run of stops has nowhere to go. Refused rather than
      // quietly painted with the first one.
      if (isPalette(args[0])) {
        throw oneColourOnly(`.pixel(${index})`, (args[0] as unknown[]).length);
      }
      // A colour spreads into its components. Left alone it would be taken as
      // the monochrome shortcut below and the channel writer would refuse it.
      if (args.length === 1 && isColor(args[0])) {
        const c = args[0] as Color;
        args = [c.r, c.g, c.b] as unknown as typeof args;
      }
      // Monochrome shortcut: pixel(i, value) replicates `value` across R/G/B.
      // Saves repeating the brightness pattern three times in chase loops.
      // pixel(i) on its own is that shortcut at full.
      const mono = args.length < 2;
      const [r, g, b] = mono
        ? Array(3).fill(channelValue(args, `.pixel(${index})`))
        : channelValues(args, ['r', 'g', 'b'], `.pixel(${index})`);
      const base = startChannel + geo.seq(index) * 3;
      uni(universe, base,     r);
      uni(universe, base + 1, g);
      uni(universe, base + 2, b);
    },

    pixelGrid(values) {
      // Initial application: explicit pixels, rest blank. The chain
      // methods (repeat/hold/mirror) overwrite with the same values
      // under a different fill mode.
      applyPixelGrid(values, 3, pixelCount, startChannel, universe, 'none');
      return {
        repeat: () => withoutOverwriteNotice(() => applyPixelGrid(values, 3, pixelCount, startChannel, universe, 'repeat')),
        hold:   () => withoutOverwriteNotice(() => applyPixelGrid(values, 3, pixelCount, startChannel, universe, 'hold')),
        mirror: () => withoutOverwriteNotice(() => applyPixelGrid(values, 3, pixelCount, startChannel, universe, 'mirror')),
      };
    },

    each(arg, spread) {
      const fn = eachFunction(arg, spread);
      for (let i = 0; i < pixelCount; i++) {
        const phase = i / pixelCount;
        const result = spreadIfColor(fn(phase, i, pixelCount));
        // Picture order in, wire order out, so a chase runs left to right on
        // the light whatever direction the strip is wired in.
        const base = startChannel + geo.seq(i) * 3;
        if (Array.isArray(result)) {
          // A short array is a colour written to the channels it names, so the
          // rest stay off. Only the values present are checked.
          uni(universe, base,     result.length > 0 ? channelValue([result[0]], `.each() pixel ${i} r`) : 0);
          uni(universe, base + 1, result.length > 1 ? channelValue([result[1]], `.each() pixel ${i} g`) : 0);
          uni(universe, base + 2, result.length > 2 ? channelValue([result[2]], `.each() pixel ${i} b`) : 0);
        } else {
          // Single value → monochrome (R = G = B = value). A callback that
          // returns nothing is a missing return rather than a request for
          // full, so this one takes the value as given.
          const v = channelValue([result], `.each() pixel ${i}`);
          // Scales a colour already set, or lights white. See levelOnColour.
          levelOnColour(universe, [base, base + 1, base + 2], v);
        }
      }
    },

    red(...args) {
      const v = channelValue(args, '.red()');
      for (let i = 0; i < pixelCount; i++) {
        uni(universe, startChannel + geo.seq(i) * 3, placeAcross(v, i, pixelCount));
      }
    },

    green(...args) {
      const v = channelValue(args, '.green()');
      for (let i = 0; i < pixelCount; i++) {
        uni(universe, startChannel + geo.seq(i) * 3 + 1, placeAcross(v, i, pixelCount));
      }
    },

    blue(...args) {
      const v = channelValue(args, '.blue()');
      for (let i = 0; i < pixelCount; i++) {
        uni(universe, startChannel + geo.seq(i) * 3 + 2, placeAcross(v, i, pixelCount));
      }
    },

    viz(...args: VizKind[]): StripInstance {
      _vizRegistry.push({
        ...vizCall(args, 'strip'),
        universe,
        startChannel,
        channelCount,
        pixelCount,
        channelsPerPixel: 3,
      });
      return inst;
    },

    chase(...args: unknown[]): ChaseHandle {
      const { stops, opts } = splitChaseArgs(args);
      return chaseWithHandle(inst, stops, opts);
    },

    rainbowChase(opts: RainbowChaseOptions = {}): void {
      rainbowChaseImpl(inst, opts);
    },
  };
  // A screen light draws itself, so it opts out of the hardware panel rather
  // than showing up there as a fixture nobody patched.
  if (opts.skipSim !== true) registerSimFixture({
    label: opts.simLabel ?? `rgbStrip ×${pixelCount}`,
    type: 'RGB pixel strip',
    universe,
    startChannel,
    channelCount,
    fixtureId: opts.simFixtureId,
    patchChannel: opts.simPatchChannel,
    master: opts.simMaster,
    shutters: opts.simShutters,
    commands: opts.simCommands ?? stripCommands('rgb'),
    movement: opts.movement,
    render: { kind: 'strip-rgb', pixelCount, grid: simGrid(geo) },
  });
  // A bare strip is a light in its own right, so .solo() has to know it.
  // One inside a fixture is reached through that fixture, which registers
  // itself, so it is not added twice.
  if (opts.simFixtureId === undefined) registerPatchedLight(inst, () => { inst.off(); });
  return chained(inst);
}

// ─── Mono pixel strip ────────────────────────────────────────────────────────
//
// One channel per cell. A segmented white strobe strip, a bar of plain
// dimmers, a row of single-colour cells: all the same shape, and none of them
// expressible as rgb or rgbw without wasting two thirds of the channels and
// getting the addressing wrong.
//
// Same geometry surface as the colour strips, so a chase written for one works
// here; only the value shape differs, since there is nothing to mix.

export interface MonoStripInstance {
  readonly universe: number;
  readonly startChannel: number;
  readonly pixelCount: number;
  /** Total DMX channels consumed (one per pixel). */
  readonly channelCount: number;
  /** Cells across one row. A plain line is width = pixelCount. */
  readonly width: number;
  /** Rows. A plain line is height = 1. */
  readonly height: number;

  /** Set every cell to the same level. Omit the value for full. */
  fill(...v: [PatternOrValue?]): void;

  /**
   * Every pixel dark. The same word a fixture and a group answer to, so a
   * blackout line does not have to know which kind of light it is addressing.
   */
  off(): void;

  /** Every emitter on this strip at full, the dedicated white included. */
  full(): void;
  /** Brightness, over whatever colour the strip has. Omit the value for full. */
  dim(...v: [PatternOrValue?]): void;

  /**
   * Every cell at one level. A single-channel strip has no colour, so this is
   * .fill() under the word every other light answers to.
   */
  mono(...v: [PatternOrValue?]): void;

  /** Darken every other light this scene patched, and leave this one alone. */
  solo(): void;

  /** Set one cell by index. Omit the value for full. */
  pixel(index: number, ...v: [PatternOrValue?]): void;
  /** Set one cell by grid position. Omit the value for full. */
  pixelXY(x: number, y: number, ...v: [PatternOrValue?]): void;
  /** Set every cell in one row. Omit the value for full. */
  row(y: number, ...v: [PatternOrValue?]): void;
  /** Set every cell in one column. Omit the value for full. */
  column(x: number, ...v: [PatternOrValue?]): void;
  /** Run a callback per cell; `(phase, i, count)` as on the colour strips. */
  each(fn: EachArg<PatternOrValue>, spread?: number): void;
  /** Run a callback per cell with its grid position `(x, y, w, h)`. */
  eachXY(fn: EachXYArg<PatternOrValue>, spreadX?: number, spreadY?: number): void;
  /**
   * A band of light travelling along the cells. No colour to name, because
   * every cell here is one channel.
   *
   * @example
   *   cells.chase()                    // one lap every 4 cycles
   *   cells.chase({ width: 0.2 })      // a tight moving band
   */
  chase(opts?: ChaseOptions): ChaseHandle;
  /** Opt into an inline editor visualization (default kind 'strip'). */
  viz(...kinds: VizKind[]): MonoStripInstance;
}

/**
 * Create a strip of single-channel cells.
 *
 * @example
 *   const seg = monoStrip(147, 8)           // eight white strobe segments
 *   seg.each('1 - - -')
 */
export function monoStrip(
  startChannel: number,
  pixelCount: number,
  universe = 0,
  opts: StripOptions = {},
): MonoStripInstance {
  if (!Number.isFinite(pixelCount) || pixelCount < 1) {
    throw new Error(`monoStrip: pixelCount must be >= 1 (got ${pixelCount})`);
  }
  if (startChannel < 1) {
    throw new Error(`monoStrip: startChannel must be >= 1 (got ${startChannel})`);
  }
  const channelCount = pixelCount;
  const lastChannel = startChannel + channelCount - 1;
  if (lastChannel > 512) {
    throw new Error(
      `monoStrip: ${pixelCount} cells starting at ${startChannel} would run to channel ${lastChannel}, which exceeds 512. Split across universes.`,
    );
  }
  checkOptions(opts as Record<string, unknown>, STRIP_OPTION_KEYS, 'monoStrip()', STRIP_INTERNAL_KEYS);
  // A strip a fixture built is inside that fixture's own claim, made when it
  // was patched, so claiming it again would collide with it. simFixtureId is
  // set only on that path.
  if (opts.simFixtureId === undefined) {
    claim(universe, startChannel, pixelCount * 1, 'monoStrip()');
    for (let c = 0; c < pixelCount * 1; c++) markMasterTarget(universe, startChannel + c);
  }
  // Registered after the instance exists, at the end of this builder.
  const geo = resolveGeometry(pixelCount, opts, 'monoStrip');

  const set = (i: number, v: PatternOrValue): void => uni(universe, startChannel + i, v);

  /** Every channel of the strip, for .dim(). */
  const lamps = Array.from({ length: channelCount }, (_, i) => startChannel + i);

  const inst: MonoStripInstance = {
    universe,
    startChannel,
    pixelCount,
    channelCount,
    width: geo.width,
    height: geo.height,

    off() {
      // Every fixture and every group answers .off(), so a strip does too.
      withoutOverwriteNotice(() => { inst.fill(0); });
    },

    dim(...v) {
      dimStrip(channelValue(v, '.dim()'), { universe, startChannel, pixelCount, stride: 1, order: (i) => geo.seq(i) });
    },

    full() {
      openMissingDimmer(universe, lamps);
      // The same rule .full() follows on a fixture: every emitter up, the
      // dedicated white included.
      inst.fill(1);
    },

    mono(...v) {
      openMissingDimmer(universe, lamps);
      // A mono strip is one level per cell, so this is fill() under the word
      // every other light answers to.
      inst.fill(...(v as [PatternOrValue?]));
    },

    solo() {
      soloExcept(inst);
    },

    fill(...v) {
      // A single-channel strip has one level per pixel and no colour to put
      // anywhere. Refused by name, because a palette left to fall through
      // would land in the options bag and fail as "no options named 0, 1, 2",
      // which points at the wrong thing.
      // The three-number spelling is the same mistake: .fill(1, 0, 0) means
      // red everywhere else in this API, and here the extra arguments would
      // be dropped, so asking for red would give full white on every cell
      // with no message.
      if (isColor(v[0]) || isPalette(v[0]) || v.length > 1) {
        throw new Error(
          `.fill(): a single-channel strip has no colour. Write a level with .fill(0.5), ` +
          `or drive the pixels one at a time with .each().`,
        );
      }
      const level = channelValue(v, '.fill()');
      for (let i = 0; i < pixelCount; i++) set(geo.seq(i), placeAcross(level, i, pixelCount));
    },

    pixel(index, ...v) {
      if (!Number.isInteger(index) || index < 0 || index >= pixelCount) {
        throw new Error(`monoStrip: pixel index ${index} out of range [0, ${pixelCount - 1}]`);
      }
      // A single-channel strip has one level per pixel and no colour to put
      // anywhere. Refused by name, because a palette left to fall through
      // would land in the options bag and fail as "no options named 0, 1, 2",
      // which points at the wrong thing.
      // As above: .pixel(i, 1, 0, 0) would be read as a level and the colour
      // dropped.
      if (isColor(v[0]) || isPalette(v[0]) || v.length > 1) {
        throw new Error(
          `.pixel(): a single-channel strip has no colour. Write a level with .pixel(i, 0.5), ` +
          `or drive the pixels one at a time with .each().`,
        );
      }
      set(geo.seq(index), channelValue(v, `.pixel(${index})`));
    },

    pixelXY(x, y, ...v) {
      set(geo.index(x, y), channelValue(v, `.pixelXY(${x}, ${y})`));
    },

    row(y, ...v) {
      const level = channelValue(v, `.row(${y})`);
      for (let x = 0; x < geo.width; x++) set(geo.index(x, y), level);
    },

    column(x, ...v) {
      const level = channelValue(v, `.column(${x})`);
      for (let y = 0; y < geo.height; y++) set(geo.index(x, y), level);
    },

    each(arg, spread) {
      const fn = eachFunction(arg, spread);
      for (let i = 0; i < pixelCount; i++) {
        set(geo.seq(i), channelValue([fn(i / pixelCount, i, pixelCount)], `.each() cell ${i}`));
      }
    },

    eachXY(arg, spreadX, spreadY) {
      const fn = eachXYFunction(arg, spreadX, spreadY);
      for (let y = 0; y < geo.height; y++) {
        for (let x = 0; x < geo.width; x++) {
          set(geo.index(x, y), channelValue([fn(x, y, geo.width, geo.height)], `.eachXY() (${x}, ${y})`));
        }
      }
    },

    chase(opts: ChaseOptions = {}): ChaseHandle {
      // Named here too. Left to fall through, a colour or a palette would be
      // read as the options bag and fail as "no options named 0, 1, 2", which
      // points at the wrong thing.
      if (isColor(opts) || isPalette(opts)) {
        throw new Error(
          '.chase(): a single-channel strip has no colour, so the chase takes only options. ' +
          'Write .chase({ cycles: 2 }), or drive the pixels one at a time with .each().',
        );
      }
      return chaseWithHandle(inst, null, opts);
    },

    viz(...args: VizKind[]): MonoStripInstance {
      _vizRegistry.push({
        ...vizCall(args, 'strip'),
        universe,
        startChannel,
        channelCount,
        pixelCount,
        channelsPerPixel: 1,
      });
      return inst;
    },
  };

  if (opts.skipSim !== true) registerSimFixture({
    label: opts.simLabel ?? `monoStrip ×${pixelCount}`,
    type: 'Single-channel cells',
    universe,
    startChannel,
    channelCount,
    fixtureId: opts.simFixtureId,
    patchChannel: opts.simPatchChannel,
    master: opts.simMaster,
    shutters: opts.simShutters,
    commands: opts.simCommands ?? stripCommands('mono'),
    movement: opts.movement,
    render: { kind: 'strip-mono', pixelCount, grid: simGrid(geo) },
  });
  // A bare strip is a light in its own right, so .solo() has to know it.
  // One inside a fixture is reached through that fixture, which registers
  // itself, so it is not added twice.
  if (opts.simFixtureId === undefined) registerPatchedLight(inst, () => { inst.off(); });
  return chained(inst);
}

// ─── RGBW pixel strip ─────────────────────────────────────────────────────────
// Same shape as rgbStrip but 4 channels per pixel (R, G, B, W). Matches the
// layout used by RGBW pixel bars. The dedicated white channel on top of RGB
// gives warm/cool highlights without fighting the colour mix.

export interface RgbwStripInstance {
  readonly universe: number;
  readonly startChannel: number;
  readonly pixelCount: number;
  /** Total DMX channels consumed (pixelCount * 4). */
  readonly channelCount: number;

  /** Pixels across one row. A plain line of pixels is width = pixelCount. */
  readonly width: number;
  /** Rows. A plain line of pixels is height = 1. */
  readonly height: number;

  /** Set one pixel by grid position, x left to right and y top to bottom.
   *  Three values are a mix and leave W where it was; four set it. */
  pixelXY(
    x: number,
    y: number,
    ...args:
      | []
      | [brightness: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue, w: PatternOrValue]
  ): void;

  /** Set every pixel in one row (0-indexed from the top). */
  row(
    y: number,
    ...args:
      | []
      | [brightness: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue, w: PatternOrValue]
  ): void;

  /** Set every pixel in one column (0-indexed from the left). */
  column(
    x: number,
    ...args:
      | []
      | [brightness: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue, w: PatternOrValue]
  ): void;

  /**
   * Run a callback per pixel with its grid position `(x, y, w, h)`. Return a
   * level or `[r, g, b, w]`. See {@link StripInstance.eachXY}.
   */
  eachXY(
    fn: EachXYArg<PatternOrValue | PatternOrValue[]>,
    spreadX?: number,
    spreadY?: number,
  ): void;

  /**
   * Set every pixel to the same colour. Three values are a mix, r, g and b,
   * and leave W wherever the scene last put it, the same rule a colour value
   * follows here. Four set W as well. Omit all of them for full on every
   * channel.
   */
  fill(...args: ColorRunArgsW): void;

  /**
   * The same call as `.fill()`, under the word a scene reaches for. See the
   * note on StripInstance.color().
   */
  color(...args: ColorRunArgsW): void;

  /**
   * Every pixel dark. The same word a fixture and a group answer to, so a
   * blackout line does not have to know which kind of light it is addressing.
   */
  off(): void;

  /** Every emitter on this strip at full, the dedicated white included. */
  full(): void;
  /** Brightness, over whatever colour the strip has. Omit the value for full. */
  dim(...v: [PatternOrValue?]): void;

  /**
   * Every pixel at one level: white, as bright as asked for. The same word a
   * fixture and a group answer to.
   *
   * @example
   *   bar.mono(0.4)
   *   bar.mono(pulse(4))
   */
  mono(...v: [PatternOrValue?]): void;

  /**
   * Every pixel white at a colour temperature, in Kelvin. 3200 is tungsten,
   * 5600 daylight. Sets the colour of the white; brightness is separate.
   */
  temp(kelvin: PatternOrValue): void;

  /** Darken every other light this scene patched, and leave this one alone. */
  solo(): void;


  /**
   * Set a single pixel (0-indexed). Four shapes:
   *   pixel(i)                         → monochrome at full
   *   pixel(i, brightness)             → monochrome (R = G = B = brightness, W = 0)
   *   pixel(i, r, g, b)                → a mix, W left where it was
   *   pixel(i, r, g, b, w)             → full RGBW
   * The monochrome form is the usual chase-loop shorthand: it saves
   * repeating the same pattern four times.
   */
  pixel(
    index: number,
    ...args:
      | []
      | [brightness: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue]
      | [r: PatternOrValue, g: PatternOrValue, b: PatternOrValue, w: PatternOrValue]
  ): void;

  /**
   * Set pixels from an array-of-rows. Each inner array is one pixel:
   * `[r, g, b, w]`. Missing channels default to 0. Pixels beyond the
   * input stay at 0; chain .repeat() / .hold() / .mirror() to fill them.
   *
   * @example
   *   strip.pixelGrid([
   *     [1, 0, 0, 0],   // red
   *     [0, 0, 1, 0],   // blue
   *   ]).mirror()
   */
  pixelGrid(rows: PatternOrValue[][]): PixelGridFill;

  /**
   * Run a pattern per pixel, a step later on each; `spread` is how many
   * cycles those steps add up to along the bar. (The function form from
   * 0.5 scenes is still accepted, so those scenes run; it is not documented.)
   *
   * @example
   *   bar.pixels.each(cosine.slow(2).range(-7, 1), 2)   // walk
   *   bar.pixels.color(green)
   *   bar.pixels.each(sine.slow(2))                      // a chase in that colour
   */
  each(fn: EachArg<PatternOrValue | PatternOrValue[]>, spread?: number): void;

  /** Set just the red channel on every pixel. Omit the value for full. */
  red(...v: [PatternOrValue?]): void;
  /** Set just the green channel on every pixel. Omit the value for full. */
  green(...v: [PatternOrValue?]): void;
  /** Set just the blue channel on every pixel. Omit the value for full. */
  blue(...v: [PatternOrValue?]): void;
  /** Set just the white channel on every pixel. Omit the value for full. */
  white(...v: [PatternOrValue?]): void;

  /** Opt into an inline editor visualization (default kind 'strip'). */
  viz(...kinds: VizKind[]): RgbwStripInstance;

  /** Built-in rainbow chase. See {@link StripInstance.rainbowChase}. */
  /**
   * A band of colour travelling along the strip. No callback needed.
   *
   * @example
   *   strip.chase(red)                       // one lap every 4 cycles
   *   strip.chase(blue, { cycles: 2 })       // faster
   *   strip.chase(white, { width: 0.2 })     // tight moving band
   *   strip.chase(1, 0.4, 0)                 // a mix, spelled as .color() spells it
   */
  chase(colors: readonly Color[], opts?: ChaseOptions): ChaseHandle;
  chase(color: Color, opts?: ChaseOptions): ChaseHandle;
  chase(r: number, g: number, b: number, opts?: ChaseOptions): ChaseHandle;
  rainbowChase(opts?: RainbowChaseOptions): void;
}

/**
 * Read the value arguments of an RGBW strip call, and say whether W was named.
 *
 * Three is a mix: r, g and b, with W left undefined so the caller writes
 * nothing to it. The fourth channel is a dedicated white emitter, and a
 * three-component mix has no business touching it, the same rule the colour
 * paths on this strip follow and .color() follows on an RGBW fixture. Four is
 * the explicit spelling, and none at all is full on every channel, the way
 * .full() means it.
 *
 * One or two values is a half-written colour, and the message names both
 * spellings: channelValues on its own would ask for all four and never mention
 * that three is a colour.
 */
function rgbwArgs(
  args: readonly unknown[],
  what: string,
): [PatternOrValue, PatternOrValue, PatternOrValue, PatternOrValue | undefined] {
  if (args.length === 3) {
    const [r, g, b] = channelValues(args, ['r', 'g', 'b'], what);
    return [r, g, b, undefined];
  }
  if (args.length === 1 || args.length === 2) {
    throw new Error(
      `${what}: needs r, g and b, or all four of r, g, b, w (got ${args.length}), ` +
      `or none of them for full.`,
    );
  }
  const [r, g, b, w] = channelValues(args, ['r', 'g', 'b', 'w'], what);
  return [r, g, b, w];
}

/**
 * Create an RGBW pixel strip starting at a DMX address. 4 channels per pixel
 * laid out R, G, B, W. 8 pixels = 32 channels, 16 pixels = 64 channels, etc.
 *
 * @param startChannel  1-based DMX channel of the first pixel's red channel
 * @param pixelCount    Number of pixels (>= 1)
 * @param universe      DMX universe (default 0)
 */
export function rgbwStrip(
  startChannel: number,
  pixelCount: number,
  universe = 0,
  opts: StripOptions = {},
): RgbwStripInstance {
  if (!Number.isFinite(pixelCount) || pixelCount < 1) {
    throw new Error(`rgbwStrip: pixelCount must be >= 1 (got ${pixelCount})`);
  }
  checkOptions(opts as Record<string, unknown>, STRIP_OPTION_KEYS, 'rgbwStrip()', STRIP_INTERNAL_KEYS);
  // A strip a fixture built is inside that fixture's own claim, made when it
  // was patched, so claiming it again would collide with it. simFixtureId is
  // set only on that path.
  if (opts.simFixtureId === undefined) {
    claim(universe, startChannel, pixelCount * 4, 'rgbwStrip()');
    for (let c = 0; c < pixelCount * 4; c++) markMasterTarget(universe, startChannel + c);
  }
  // Registered after the instance exists, at the end of this builder.
  const geo = resolveGeometry(pixelCount, opts, 'rgbwStrip');
  const STRIDE = 4;
  const channelCount = pixelCount * STRIDE;
  const lastChannel = startChannel + channelCount - 1;
  if (startChannel < 1) {
    throw new Error(`rgbwStrip: startChannel must be >= 1 (got ${startChannel})`);
  }
  if (lastChannel > 512) {
    throw new Error(
      `rgbwStrip: ${pixelCount} pixels starting at ${startChannel} would run to channel ${lastChannel}, which exceeds 512. Split across universes.`,
    );
  }

  /** Every channel of the strip, for .dim(). */
  const lamps = Array.from({ length: channelCount }, (_, i) => startChannel + i);

  const inst: RgbwStripInstance = {
    universe,
    startChannel,
    pixelCount,
    channelCount,

    width: geo.width,
    height: geo.height,

    pixelXY(x, y, ...args) {
      inst.pixel(geo.pos(x, y), ...(args as []));
    },

    row(y, ...args) {
      const paint = oneColour(args, `.row(${y})`);
      for (let x = 0; x < geo.width; x++) inst.pixel(geo.pos(x, y), ...(paint as []));
    },

    column(x, ...args) {
      const paint = oneColour(args, `.column(${x})`);
      for (let y = 0; y < geo.height; y++) inst.pixel(geo.pos(x, y), ...(paint as []));
    },

    eachXY(arg, spreadX, spreadY) {
      const fn = eachXYFunction(arg, spreadX, spreadY);
      for (let y = 0; y < geo.height; y++) {
        for (let x = 0; x < geo.width; x++) {
          const result = spreadIfColor(fn(x, y, geo.width, geo.height));
          const base = startChannel + geo.index(x, y) * STRIDE;
          if (Array.isArray(result)) {
            for (let c = 0; c < STRIDE; c++) {
              uni(universe, base + c, c < result.length
                ? channelValue([result[c]], `.eachXY() (${x}, ${y}) ${'rgbw'[c]}`)
                : 0);
            }
          } else {
            // Monochrome, white held off, matching each().
            const v = channelValue([result], `.eachXY() (${x}, ${y})`);
            levelOnColour(universe, [base, base + 1, base + 2, base + 3], v, 3);
          }
        }
      }
    },

    fill(...args) {
      // A colour value spreads into its components, so `strip.fill(red)` and
      // `strip.fill(pick('warm'))` reach the same place as fill(1, 0, 0, 0).
      //
      // A colour is three components, and the fourth is a dedicated white LED,
      // which a three-component mix has no business touching: the same rule
      // .color() follows on an RGBW fixture. So this writes r, g and b and
      // leaves w wherever the scene last put it. `.full()` is the call that
      // lights every emitter.
      // Several stops spread across the strip; one repeats by identity.
      if (everyArgIsColour(args) || (args.length === 1 && (isPalette(args[0]) || isPatternLike(args[0]) || typeof args[0] === 'string'))) {
        const placed = placedColours(args, pixelCount, '.fill()');
        const run = placed ?? readColorRun(args, pixelCount, '.fill()');
        for (let i = 0; i < pixelCount; i++) {
          const base = startChannel + (placed ? geo.seq(i) : i) * STRIDE;
          const c = run[i];
          const [r, g, b] = channelValues([c.r, c.g, c.b], ['r', 'g', 'b'], `.fill() pixel ${i}`);
          uni(universe, base,     r);
          uni(universe, base + 1, g);
          uni(universe, base + 2, b);
        }
        return;
      }
      // Three numbers are that same mix, spelled per component, so
      // `.fill(sine(), 0, cosine())` works here as it does on rgbStrip. W is
      // written only when the call names it.
      const [r, g, b, w] = rgbwArgs(args, '.fill()');
      for (let i = 0; i < pixelCount; i++) {
        const base = startChannel + geo.seq(i) * STRIDE;
        uni(universe, base,     placeAcross(r, i, pixelCount));
        uni(universe, base + 1, placeAcross(g, i, pixelCount));
        uni(universe, base + 2, placeAcross(b, i, pixelCount));
        if (w !== undefined) uni(universe, base + 3, placeAcross(w, i, pixelCount));
      }
    },

    off() {
      // Every fixture and every group answers .off(), so a strip does too.
      // fill(0) throws on a colour strip and there is no black to name, which
      // would leave explicit zeros as the only way to darken one.
      withoutOverwriteNotice(() => { inst.fill(0, 0, 0, 0); });
    },

    dim(...v) {
      dimStrip(channelValue(v, '.dim()'), { universe, startChannel, pixelCount, stride: STRIDE, order: (i) => geo.seq(i) });
    },

    full() {
      openMissingDimmer(universe, lamps);
      // The same rule .full() follows on a fixture: every emitter up, the
      // dedicated white included.
      inst.fill(1, 1, 1, 1);
    },

    mono(...v) {
      openMissingDimmer(universe, lamps);
      // Every emitter at one level: white, at whatever brightness was asked
      // for, the dedicated white included where there is one.
      const level = channelValue(v, '.mono()');
      inst.fill(level, level, level, level);
    },

    temp(kelvin) {
      inst.fill(readTemperature(kelvin, '.temp()'));
    },

    solo() {
      soloExcept(inst);
    },

    color(...args) {
      inst.fill(...(args as []));
    },

    pixel(index, ...args) {
      if (!Number.isInteger(index) || index < 0 || index >= pixelCount) {
        throw new Error(
          `rgbwStrip: pixel index ${index} out of range [0, ${pixelCount - 1}]`,
        );
      }
      args = oneColour(args, `.pixel(${index})`) as typeof args;
      if (isPalette(args[0])) {
        throw oneColourOnly(`.pixel(${index})`, (args[0] as unknown[]).length);
      }
      // A colour is three components, and the fourth is a dedicated white LED
      // that a three-component mix has no business touching. So W is left
      // where the scene last put it, which is the rule .fill() states above.
      if (args.length === 1 && isColor(args[0])) {
        const c = args[0] as Color;
        const [r, g, b] = channelValues([c.r, c.g, c.b], ['r', 'g', 'b'], `.pixel(${index})`);
        const base = startChannel + geo.seq(index) * STRIDE;
        uni(universe, base,     r);
        uni(universe, base + 1, g);
        uni(universe, base + 2, b);
        return;
      }
      const base = startChannel + geo.seq(index) * STRIDE;
      // Monochrome shortcut: pixel(i, value) sets R = G = B = value with
      // W = 0. pixel(i) on its own is the shortcut at full. A level is not a
      // colour, so this one does zero the white: it is the form that means
      // "this pixel, this bright", and a white left up under it would be a
      // second colour nobody asked for.
      if (args.length < 2) {
        const v = channelValue(args, `.pixel(${index})`);
        uni(universe, base,     v);
        uni(universe, base + 1, v);
        uni(universe, base + 2, v);
        uni(universe, base + 3, 0);
        return;
      }
      // Three values are a mix and leave W alone; four are the explicit
      // spelling. See rgbwArgs().
      const [r, g, b, w] = rgbwArgs(args, `.pixel(${index})`);
      uni(universe, base,     r);
      uni(universe, base + 1, g);
      uni(universe, base + 2, b);
      if (w !== undefined) uni(universe, base + 3, w);
    },

    pixelGrid(values) {
      applyPixelGrid(values, 4, pixelCount, startChannel, universe, 'none');
      return {
        repeat: () => withoutOverwriteNotice(() => applyPixelGrid(values, 4, pixelCount, startChannel, universe, 'repeat')),
        hold:   () => withoutOverwriteNotice(() => applyPixelGrid(values, 4, pixelCount, startChannel, universe, 'hold')),
        mirror: () => withoutOverwriteNotice(() => applyPixelGrid(values, 4, pixelCount, startChannel, universe, 'mirror')),
      };
    },

    each(arg, spread) {
      const fn = eachFunction(arg, spread);
      for (let i = 0; i < pixelCount; i++) {
        const phase = i / pixelCount;
        const result = spreadIfColor(fn(phase, i, pixelCount));
        // Picture order in, wire order out. See rgbStrip.each().
        const base = startChannel + geo.seq(i) * STRIDE;
        if (Array.isArray(result)) {
          // A short array names the channels it sets; the rest stay off.
          for (let c = 0; c < STRIDE; c++) {
            uni(universe, base + c, c < result.length ? channelValue([result[c]], `.each() pixel ${i} ${'rgbw'[c]}`) : 0);
          }
        } else {
          // Single value → monochrome (R = G = B = value, W = 0). A callback
          // that returns nothing is a missing return rather than a request for
          // full, so this one takes the value as given.
          const v = channelValue([result], `.each() pixel ${i}`);
          levelOnColour(universe, [base, base + 1, base + 2, base + 3], v, 3);
        }
      }
    },

    red(...a)   { const v = channelValue(a, '.red()');   for (let i = 0; i < pixelCount; i++) uni(universe, startChannel + geo.seq(i) * STRIDE, placeAcross(v, i, pixelCount)); },
    green(...a) { const v = channelValue(a, '.green()'); for (let i = 0; i < pixelCount; i++) uni(universe, startChannel + geo.seq(i) * STRIDE + 1, placeAcross(v, i, pixelCount)); },
    blue(...a)  { const v = channelValue(a, '.blue()');  for (let i = 0; i < pixelCount; i++) uni(universe, startChannel + geo.seq(i) * STRIDE + 2, placeAcross(v, i, pixelCount)); },
    white(...a) { const v = channelValue(a, '.white()'); for (let i = 0; i < pixelCount; i++) uni(universe, startChannel + geo.seq(i) * STRIDE + 3, placeAcross(v, i, pixelCount)); },

    viz(...args: VizKind[]): RgbwStripInstance {
      _vizRegistry.push({
        ...vizCall(args, 'strip'),
        universe,
        startChannel,
        channelCount,
        pixelCount,
        channelsPerPixel: STRIDE,
      });
      return inst;
    },

    chase(...args: unknown[]): ChaseHandle {
      const { stops, opts } = splitChaseArgs(args);
      return chaseWithHandle(inst, stops, opts);
    },

    rainbowChase(opts: RainbowChaseOptions = {}): void {
      rainbowChaseImpl(inst, opts);
    },
  };
  if (opts.skipSim !== true) registerSimFixture({
    label: opts.simLabel ?? `rgbwStrip ×${pixelCount}`,
    type: 'RGBW pixel strip',
    universe,
    startChannel,
    channelCount,
    fixtureId: opts.simFixtureId,
    patchChannel: opts.simPatchChannel,
    master: opts.simMaster,
    shutters: opts.simShutters,
    commands: opts.simCommands ?? stripCommands('rgbw'),
    movement: opts.movement,
    render: { kind: 'strip-rgbw', pixelCount, grid: simGrid(geo) },
  });
  // A bare strip is a light in its own right, so .solo() has to know it.
  // One inside a fixture is reached through that fixture, which registers
  // itself, so it is not added twice.
  if (opts.simFixtureId === undefined) registerPatchedLight(inst, () => { inst.off(); });
  return chained(inst);
}

// ─── Groups ──────────────────────────────────────────────────────────────────
//
// A group runs a single move across a mixed rig. A phase ramp over a strip is
// `strip.each(…)`, over a bar's pixels is `bar.pixels.each(…)`, and over two
// pars is two hand-written offsets; without a group there is no way to run one
// ramp through all of them in order.
//
// A group is a flat list of things that can be lit, and it answers the same
// verbs a fixture does. The counting rule:
//
//   a fixture      one element, however many channels it has
//   a strip        one element per pixel
//
// so `group(washA, washB, bar.pixels)` is 2 + however many pixels, in the
// order written. Pass the fixture to move it as a unit, pass its `.pixels` to
// move the pixels.

/** Anything group() accepts. Groups nest, and flatten when they do. */
export type GroupMember =
  | FixtureInstance
  | StripInstance
  | RgbwStripInstance
  | MonoStripInstance
  | GroupInstance;

/**
 * One addressable element of a group: a whole fixture, or one pixel.
 *
 * Named roles rather than channel numbers, so a par's `red` and a pixel's
 * first channel answer to the same word.
 */
interface GroupCell {
  /** Roles this element can set. */
  roles: ReadonlySet<string>;
  set(role: string, value: PatternOrValue): void;
  /**
   * Components of a colour this element can take, and the call that sets one.
   *
   * Apart from roles and set() for the sake of a CMY head, which can be mixed
   * to a colour and still has no red to turn up on its own.
   */
  mixes: ReadonlySet<string>;
  paint(role: string, value: PatternOrValue): void;
  /**
   * Overall brightness, however this element expresses one: a dimmer if it has
   * one, otherwise its colour channels together. What a single-value `each()`
   * callback drives.
   */
  level(value: PatternOrValue): void;
  /**
   * Every emitter this element has, at 0 or 1. What off() and full() drive.
   *
   * Separate from level(), which is brightness and deliberately leaves colour
   * alone on a fixture with a dimmer. Blackout has to reach everything that
   * makes light, under whatever name.
   */
  all(level: PatternOrValue): void;
}

/** Colour roles, in the order the array form of `each()` uses. */
const COLOUR_ROLES = ['red', 'green', 'blue', 'white'] as const;

function isStrip(v: unknown): v is StripInstance | RgbwStripInstance {
  const s = v as StripInstance;
  return typeof s?.pixelCount === 'number' && typeof s?.fill === 'function';
}

function isFixtureInstance(v: unknown): v is FixtureInstance {
  const f = v as FixtureInstance;
  return typeof f?.set === 'function' && typeof f?.channels === 'function';
}

function isGroup(v: unknown): v is GroupInstance {
  return (v as GroupInstance)?.[GROUP_BRAND] === true;
}

/** Marks a group so nested groups can be recognised without instanceof. */
const GROUP_BRAND = Symbol.for('gobo.group');

/** One pixel of a strip, presented as a cell. */
function pixelCell(
  universe: number,
  base: number,
  stride: number,
): GroupCell {
  // A one-channel cell has no colour to speak of: it is a level, and the only
  // role that fits it is white, so a group asking for red skips it instead of
  // lighting it a colour it cannot produce.
  if (stride === 1) {
    const roles = new Set(['white', 'dim']);
    const set = (role: string, value: PatternOrValue): void => {
      if (role === 'white') uni(universe, base, value);
      if (role === 'dim') dimWithout({ universe, channels: [base], white: [base] }, value);
    };
    return {
      roles,
      set,
      mixes: roles,
      paint: set,
      level(value) {
        uni(universe, base, value);
      },
      all(level) {
        if (level !== 0) openMissingDimmer(universe, [base]);
        uni(universe, base, level);
      },
    };
  }
  const channels = Array.from({ length: stride }, (_, i) => base + i);
  const roles = new Set<string>([...COLOUR_ROLES.slice(0, stride === 4 ? 4 : 3), 'dim']);
  const set = (role: string, value: PatternOrValue): void => {
    if (role === 'dim') {
      dimWithout({ universe, channels, white: channels.slice(0, 3) }, value);
      return;
    }
    const offset = COLOUR_ROLES.indexOf(role as (typeof COLOUR_ROLES)[number]);
    if (offset < 0 || offset >= stride) return;
    uni(universe, base + offset, value);
  };
  return {
    roles,
    set,
    mixes: roles,
    paint: set,
    all(level) {
      // Every channel in the stride, the dedicated white included: this is
      // blackout or a flat level, not a colour mix, so nothing is held back.
      if (level !== 0) openMissingDimmer(universe, channels);
      for (let i = 0; i < stride; i++) uni(universe, base + i, level);
    },
    level(value) {
      // Matches what strip.each() does with a single value: a colour
      // already set is scaled, and otherwise R = G = B with a white channel
      // held off so it does not wash out the mix.
      levelOnColour(universe, channels, value, 3);
    },
  };
}

/** A whole fixture, presented as a cell. */
function fixtureCell(inst: FixtureInstance): GroupCell {
  const scalars = new Set(
    inst.def.channels.filter((c) => c.type !== 'strip').map((c) => c.name),
  );
  // A fixture with a built-in strip still answers to `red`: the group sets the
  // role on the fixture's own channel if it has one, and on every pixel of
  // every embedded strip. Passing the fixture means "move this as one thing",
  // which for a pixel bar means all its pixels together.
  const strips = inst.def.channels
    .filter((c) => c.type === 'strip')
    .map((c) => inst[c.name] as StripInstance | RgbwStripInstance)
    .filter(isStrip);

  // Which channel carries which mix role, for the fixtures that do not spell a
  // role the way it is named. Resolved through mixRole(), as the fixture
  // resolves them, so group(par).color(red) works on any par that answers
  // par.color(red) on its own.
  const byRole = new Map<string, string[]>();
  for (const c of inst.def.channels) {
    const role = mixRole(c);
    if (role === null) continue;
    const carried = byRole.get(role);
    if (carried) carried.push(c.name);
    else byRole.set(role, [c.name]);
  }

  const dims = dimChannelsOf(inst.def);
  const flags = flagsOf(inst.def);

  const roles = new Set(scalars);
  for (const role of byRole.keys()) roles.add(role);
  // Under the canonical name as well as its own, so group.off() finds it.
  if (typeof inst.dim === 'function') roles.add('dim');
  for (const s of strips) {
    roles.add('red');
    roles.add('green');
    roles.add('blue');
    if (typeof (s as RgbwStripInstance).white === 'function') roles.add('white');
  }

  const setOn = (role: string, value: PatternOrValue): void => {
    if (scalars.has(role)) inst.set(role, value);
    // 'dim' reaches a master called intensity or dimmer too, skipping the
    // channel already written by the line above.
    // Once for the whole light, pixels included.
    if (role === 'dim') {
      if (dims.length === 0) (inst.dim as (v: PatternOrValue) => void)(value);
      for (const name of dims) if (name !== role) inst.set(name, value);
      return;
    }
    // A channel that carries the role under another spelling. Skipped when the
    // two are the same word, which the line above has already written.
    for (const name of byRole.get(role) ?? []) {
      if (name !== role) inst.set(name, value);
    }
    for (const s of strips) {
      const fn = (s as unknown as Record<string, (v: PatternOrValue) => void>)[role];
      if (typeof fn === 'function') fn.call(s, value);
    }
  };

  return {
    roles,
    set: setOn,
    mixes: new Set([...roles, ...flags.values()]),
    paint(role, value) {
      if (roles.has(role)) setOn(role, value);
      for (const [name, carries] of flags) {
        if (carries === role) inst.set(name, flagFor(value));
      }
    },
    all(level) {
      // The fixture's own rule, so a group blackout and a fixture blackout
      // cannot disagree. A member with nothing that emits contributes nothing
      // and does not throw: a group skips what it cannot do, which is what
      // makes one line work across a mixed rig.
      driveEveryEmitter(inst, inst.def, level);
    },
    level(value) {
      // A dimmer is what "brightness" means on a fixture that has one, and it
      // is preferred because it leaves the colour alone: the look survives the
      // fade. Only a fixture with no dimmer falls back to
      // driving its colour channels together.
      if (dims.length > 0) {
        for (const name of dims) inst.set(name, value);
        return;
      }
      // No dimmer: the level goes on the colour, scaling one already set, as
      // a desk runs an intensity chase over a colour. See levelOnColour. All of
      // it in one call, scalars and pixels alike, because this is one light: a
      // red set on the pixels alone is the colour of the whole fixture, and
      // must not have the rest of it come up white beside it.
      if (flags.size > 0) {
        driveEveryEmitter(inst, inst.def, value);
        return;
      }
      const { mix, others } = emitterChannels(inst.def, inst.startChannel);
      if (mix.length === 0) {
        levelOnColour(inst.universe, others, value);
        return;
      }
      // White, amber, uv and white cells join in only where the scene lit them,
      // so a level never brings up a lamp the scene left off.
      const lit = others.filter((c) => isChannelDriven(inst.universe, c));
      levelOnColour(inst.universe, [...mix, ...lit], value, mix.length);
    },
  };
}

export interface GroupInstance {
  /** Marks this as a group. Present so nested groups flatten. */
  readonly [GROUP_BRAND]: true;
  /** How many elements the group has, counting each pixel separately. */
  readonly size: number;
  /** The members as passed in, before flattening. */
  readonly members: readonly GroupMember[];

  /** Set a role on every element that has one. Omit the value for full. */
  set(role: string, ...value: [PatternOrValue?]): void;
  /** Set red on everything that has a red. Omit the value for full. */
  red(...v: [PatternOrValue?]): void;
  /** Set green on everything that has a green. Omit the value for full. */
  green(...v: [PatternOrValue?]): void;
  /** Set blue on everything that has a blue. Omit the value for full. */
  blue(...v: [PatternOrValue?]): void;
  /** Set white on everything that has a white. Omit the value for full. */
  white(...v: [PatternOrValue?]): void;
  /** Set the dimmer on everything that has one. Omit the value for full. */
  dim(...v: [PatternOrValue?]): void;
  /** Pan every head that has it. .fan(width) on the value spreads them out. */
  pan(...v: [PatternOrValue?]): void;
  /** Tilt every head that has it. */
  tilt(...v: [PatternOrValue?]): void;
  // Every other channel a member has is a setter here too, attached when the
  // group is built: rig.strobe(v), rig.zoom(v), rig.amber(v).

  /**
   * Set r/g/b (and optionally w) across the group, skipping roles a given
   * element does not have. Omit everything for full white.
   */
  color(...args: ColorRunArgsW): void;

  /**
   * Every emitter of every member at one level. The brightness that works
   * across a mixed rig, whatever each light is made of.
   *
   * @example
   *   rig.mono(0.4)
   *   rig.mono(pulse(4))
   */
  mono(...v: [PatternOrValue?]): void;

  /**
   * Every member white at a colour temperature, in Kelvin. 3200 is tungsten,
   * 5600 daylight. Sets the colour of the white; brightness is separate.
   */
  temp(kelvin: PatternOrValue): void;

  /** Darken every light this scene patched that is not in the group. */
  solo(): void;

  /** Zero every light-emitting role across the group. */
  off(): void;
  /** Drive every light-emitting role across the group to full. */
  full(): void;

  /**
   * Run a callback per element, in the order the members were written.
   *
   * The callback gets `(phase, i, count)` with `phase = i / count`, the same
   * signature the strips use, so a chase written for one strip works
   * unchanged across a whole rig. Return a single value for brightness, or
   * `[r, g, b]` / `[r, g, b, w]` for colour.
   *
   * @example
   *   const rig = group(washA, washB, bar.pixels, strip)
   *   rig.each(sine.slow(4), 4)
   */
  each(fn: EachArg<PatternOrValue | PatternOrValue[]>, spread?: number): void;
}

/** Method and property names on every group. A channel that shares one is
 *  reached through .set(name, v), as on a fixture. */
const GROUP_METHODS = new Set([
  'set', 'color', 'mono', 'temp', 'each', 'full', 'off', 'solo', 'size', 'members',
]);

/**
 * What can be called on a group: the roles every group answers to, and a setter
 * for each other channel its members have. Members that do not have the one
 * asked for are skipped.
 *
 * @param members  the definitions of the fixtures in it, where they are known
 */
export function groupCommands(members: readonly FixtureDef[] = []): string[] {
  const roles = ['red(v)', 'green(v)', 'blue(v)', 'white(v)', 'dim(v)', 'pan(v)', 'tilt(v)'];
  for (const def of members) {
    for (const c of def.channels) {
      if (c.type === 'strip' || GROUP_METHODS.has(c.name)) continue;
      if (!roles.includes(`${c.name}(v)`)) roles.push(`${c.name}(v)`);
    }
  }
  return [
    ...roles,
    'color(r,g,b)', 'mono(v)', 'temp(k)', 'set(role, v)', 'each(pattern)', 'full()', 'off()', 'solo()', 'size',
  ];
}

/**
 * What .each() is handed: a pattern, or for the rare case a pattern cannot
 * say, a function of the light's position.
 */
export type EachArg<R> = PatternLike | ((phase: number, i: number, count: number) => R);

/**
 * .each() as a function of position, whichever form it was given.
 *
 * A pattern is the lighting move a desk calls a phase spread: every light runs
 * the same pattern, each a step later than the one before, so
 * `rig.each(sine)` is a wave travelling along the rig and
 * `rig.each(mini('1 - - -').fadeOut(2))` is a chase with tails. The step
 * adds up to `spread` cycles across the whole group, one by default, so a
 * light past the last one would be back in step with the first. The function form, which receives
 * the position and the index, is kept for what a pattern cannot express.
 */
function eachFunction<R>(arg: EachArg<R>, spread: number | undefined): (phase: number, i: number, count: number) => R {
  // A bare signal (sine) is a function that is also a pattern: it takes the
  // pattern path, so rig.each(sine) spreads like rig.each(sine.slow(1)).
  if (typeof arg === 'function' && typeof (arg as { queryArc?: unknown }).queryArc !== 'function') return arg;
  // A quoted string is mini-notation, as everywhere a pattern is taken.
  if (typeof arg === 'string') {
    const parsed = stringPattern(arg, '.each()');
    if (parsed !== null) arg = parsed as unknown as EachArg<R>;
  }
  const pattern = arg as unknown as { early?: (t: number) => R };
  // A level or a colour is the same for every light, which is allowed: it is
  // what the group's own setters do, and each(0.5) reads as it should.
  if (typeof arg === 'number' || (pattern !== null && typeof pattern === 'object' && typeof pattern.early !== 'function' && !Array.isArray(arg))) {
    return () => arg as unknown as R;
  }
  if (pattern === null || (typeof pattern !== 'object' && typeof pattern !== 'function') || typeof pattern.early !== 'function') {
    throw new Error(
      ".each() takes a pattern, which every light runs a step later than the one before, as in "
      + "rig.each(sine) or rig.each('1 - - -'.fadeOut(2)).",
    );
  }
  // A quoted number is that number, as it is for a level.
  const amount = typeof spread === 'string' && (spread as string).trim() !== '' ? Number(spread) : spread ?? 1;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    throw new Error('.each(pattern, spread): spread is how many cycles the steps add up to across the lights, as in rig.each(sine, 0.5).');
  }
  checkColours(arg, '.each()');
  // Negative, as in .chase(): a light further along runs later, so the chase
  // travels in the order the lights were named.
  return (phase) => shiftEarly<R>(pattern, -phase * amount);
}

/**
 * A pattern shifted earlier by a fixed amount of time, one light's step in a
 * spread. Strudel's .early() takes a pattern as its amount and re-reads it on
 * every query, which costs about half a millisecond per light per frame; its
 * ._early() takes a plain number and costs next to nothing, so a spread over a
 * few hundred pixels stays inside a frame.
 *
 * Rounded to a binary fraction for the same reason tick() rounds its time:
 * Strudel turns the number into an exact fraction, and a third or a twelfth is
 * so slow to turn that a faded chase over a dozen lights held up the page for a
 * quarter of a second at every run.
 */
function shiftEarly<R>(pattern: unknown, amount: number): R {
  const t = Math.round(amount * 65536) / 65536;
  const p = pattern as { _early?: (t: number) => R; early: (t: number) => R };
  const shifted = typeof p._early === 'function' ? p._early.call(pattern, t) : p.early.call(pattern, t);
  const colourful = _colourful.get(pattern as object);
  if (colourful !== undefined && isPatternLike(shifted)) {
    _colourful.set(shifted as object, colourful);
    if (_coloursRead.has(pattern as object)) _coloursRead.add(shifted as object);
  }
  return shifted;
}

/** What .eachXY() is handed: a pattern, or a function of the cell's position. */
export type EachXYArg<R> = PatternLike | ((x: number, y: number, w: number, h: number) => R);

/**
 * .eachXY() as a function of position, whichever form it was given.
 *
 * A pattern runs on every cell a step later the further along it is:
 * `spreadX` cycles across the width and `spreadY` down the height, one and
 * none by default, so `grid.eachXY(sine)` sweeps across, `grid.eachXY(sine, 0,
 * 1)` wipes down and `grid.eachXY(sine, 1, 1)` runs corner to corner.
 */
function eachXYFunction<R>(
  arg: EachXYArg<R>,
  spreadX: number | undefined,
  spreadY: number | undefined,
): (x: number, y: number, w: number, h: number) => R {
  // A bare signal (sine) is a function that is also a pattern: it takes the
  // pattern path, so rig.each(sine) spreads like rig.each(sine.slow(1)).
  if (typeof arg === 'function' && typeof (arg as { queryArc?: unknown }).queryArc !== 'function') return arg;
  // The same forms .each() takes: a quoted pattern, and one level or colour.
  if (typeof arg === 'string') {
    const parsed = stringPattern(arg, '.eachXY()');
    if (parsed !== null) arg = parsed as unknown as EachXYArg<R>;
  }
  if (typeof arg === 'number' || isColor(arg)) return () => arg as unknown as R;
  const pattern = arg as unknown as { early?: (t: number) => R };
  if (pattern === null || (typeof pattern !== 'object' && typeof pattern !== 'function') || typeof pattern.early !== 'function') {
    throw new Error(".eachXY() takes a pattern, which runs across the grid, as in grid.eachXY(sine) or grid.eachXY(sine, 0, 1) to run it down.");
  }
  const num = (v: unknown, fallback: number): number =>
    typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : fallback;
  const sx = num(spreadX, 1);
  const sy = num(spreadY, 0);
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
    throw new Error('.eachXY(pattern, across, down): across and down are how many cycles the steps add up to, as in grid.eachXY(sine, 1, 1).');
  }
  checkColours(arg, '.eachXY()');
  // Negative for the same reason as .each().
  // Cells the same number of steps along share one pattern, so a frame works it
  // out once: a sweep over 144 pixels in 12 columns is 12 patterns.
  const made = new Map<number, R>();
  return (x, y, w, h) => {
    const at = Math.round(((x / w) * sx + (y / h) * sy) * 65536);
    let cell = made.get(at);
    if (cell === undefined) made.set(at, cell = shiftEarly<R>(pattern, -at / 65536));
    return cell;
  };
}

/**
 * Strudel's pan, ported from a stereo field to a row of lights.
 *
 * In Strudel `.pan(x)` puts a sound between the left speaker (0) and the right
 * (1). Across a group the lights are the speakers: a step panned to 0 lands on
 * the first, 1 on the last, and a position between two lights is shared
 * between them, so `rig.dim(mini('1*8').across(saw))` walks one light along the
 * rig and a slow pan sweeps it smoothly rather than jumping.
 *
 * Steps with no pan reach every light. The wrapper reads each value
 * as it comes, so a pattern of pans (`.pan(mini('0 1'))`, `.pan(rand)`)
 * places each step on its own.
 */
/**
 * Whether a pattern carries a place along a group (side, pan or fan) in its
 * first four bars. Remembered per pattern, since a group asks once per light.
 */
const _placement = new WeakMap<object, boolean>();
function carriesPlacement(p: unknown): boolean {
  if (p === null || (typeof p !== 'object' && typeof p !== 'function')) return false;
  const known = _placement.get(p as object);
  if (known !== undefined) return known;
  let found = false;
  try {
    const haps = (p as { queryArc: (b: number, e: number) => Array<{ value: unknown }> }).queryArc(0, 4);
    found = haps.some(({ value: v }) => v !== null && typeof v === 'object'
      && ('side' in v || 'pan' in v || 'fan' in v));
  } catch {
    found = false;
  }
  _placement.set(p as object, found);
  return found;
}

function placeAcross(value: PatternOrValue, index: number, count: number): PatternOrValue {
  if (typeof value === 'number' || count < 2) return value;
  // Nothing to place: the same pattern goes to every light, so the tick can
  // query it once for all of them rather than once per light.
  if (!carriesPlacement(value)) return value;
  const p = value as unknown as { fmap?: (fn: (v: unknown) => unknown) => PatternOrValue };
  if (typeof p.fmap !== 'function') return value;
  return p.fmap((v: unknown) => {
    if (v === null || typeof v !== 'object') return v;
    // A fan from .fan(width): the group spreads the value around itself, the
    // first light width/2 below it and the last width/2 above, the way a desk
    // fans a row of heads out from a centre.
    const fan = (v as { fan?: unknown }).fan;
    // Only a level fans; a colour has no scale to spread along.
    const fanLevel = levelOf(v);
    if (typeof fan === 'number' && Number.isFinite(fan) && fanLevel !== null) {
      return fanLevel + (index / (count - 1) - 0.5) * fan;
    }
    const pan = (v as { pan?: unknown }).pan;
    // A side from .jux(): the left half of the group takes side 0 and the
    // right half side 1; with an odd count the middle light is in both.
    const side = (v as { side?: unknown }).side;
    if ((typeof pan !== 'number' || !Number.isFinite(pan)) && (side === 0 || side === 1)) {
      const middle = (count - 1) / 2;
      const inHalf = side === 0 ? index <= middle : index >= middle;
      const gain = (v as { gain?: unknown }).gain;
      return { ...(v as object), gain: (typeof gain === 'number' ? gain : 1) * (inHalf ? 1 : 0) };
    }
    if (typeof pan !== 'number' || !Number.isFinite(pan)) return v;
    const at = Math.max(0, Math.min(1, pan)) * (count - 1);
    const share = Math.max(0, 1 - Math.abs(index - at));
    const gain = (v as { gain?: unknown }).gain;
    return { ...(v as object), gain: (typeof gain === 'number' ? gain : 1) * share };
  });
}

/** The colours of a run of lights when a pattern of them is placed along the
 *  run, one each; null when nothing is, and one pattern serves them all. */
function placedColours(given: readonly unknown[], count: number, what: string): Color[] | null {
  if (given.length !== 1 || !isPatternLike(given[0]) || !carriesPlacement(given[0])) return null;
  const pattern = given[0] as PatternOrValue;
  return Array.from({ length: count }, (_, i) => readColorRun([placeAcross(pattern, i, count)], 1, what)[0]);
}

/**
 * .dim() on a strip. One level for all of it, unless the pattern places its
 * steps along the strip: then every pixel has a dimmer of its own.
 */
function dimStrip(
  value: PatternOrValue,
  at: { universe: number; startChannel: number; pixelCount: number; stride: number; order: (i: number) => number },
): void {
  const placed = carriesPlacement(value);
  const run = placed ? at.pixelCount : 1;
  const width = placed ? at.stride : at.pixelCount * at.stride;
  for (let i = 0; i < run; i++) {
    const base = at.startChannel + (placed ? at.order(i) * at.stride : 0);
    const channels = Array.from({ length: width }, (_, k) => base + k);
    dimWithout(
      { universe: at.universe, channels, white: at.stride === 4 ? channels.filter((_, k) => k % 4 < 3) : channels },
      placeAcross(value, i, at.pixelCount),
    );
  }
}

/**
 * Treat several fixtures, strips and pixels as one addressable thing.
 *
 * @example
 *   const rig = group(washA, washB, bar.pixels)
 *   rig.red(sine.slow(4))                    // same verb as a single fixture
 *   rig.each(sine.slow(4), 4)                // one ramp across the whole rig
 */
export function group(...given: Array<GroupMember | readonly GroupMember[]>): GroupInstance {
  // A list is its members, so what a loop collected goes in as it is.
  const members = given.flat() as GroupMember[];
  if (members.length === 0) {
    throw new Error('group: needs at least one fixture, strip or group');
  }

  const cells: GroupCell[] = [];
  const lights: object[] = [];
  const collect = (m: GroupMember, path: string): void => {
    if (isGroup(m)) {
      for (const inner of m.members) collect(inner, path);
      return;
    }
    lights.push(m);
    if (isStrip(m)) {
      const stride = m.channelCount / m.pixelCount;
      for (let i = 0; i < m.pixelCount; i++) {
        cells.push(pixelCell(m.universe, m.startChannel + i * stride, stride));
      }
      return;
    }
    if (isFixtureInstance(m)) {
      cells.push(fixtureCell(m));
      return;
    }
    throw new Error(
      `group: ${path} is not a fixture, a strip or a group. Pass what fixture() / rgbStrip() / rgbwStrip() returned, or a fixture's .pixels.`,
    );
  };
  members.forEach((m, i) => collect(m, `argument ${i + 1}`));

  /**
   * Apply a role to every element that has it.
   *
   * Skipping elements that lack the role is what makes one line work across a
   * mixed rig. A role no element has is different: nothing would happen and
   * nothing would say so, so that one throws.
   */
  const applyRole = (role: string, value: PatternOrValue, what: string): void => {
    let applied = 0;
    cells.forEach((cell, i) => {
      if (cell.roles.has(role)) {
        cell.set(role, placeAcross(value, i, cells.length));
        applied++;
      }
    });
    if (applied === 0) {
      const available = [...new Set(cells.flatMap((c) => [...c.roles]))].sort().join(', ');
      throw new Error(
        `${what}: no member of this group has a "${role}" channel. Available across the group: ${available || 'none'}.`,
      );
    }
  };

  /** Put one colour on each element, in order. */
  const paintRun = (run: readonly Color[], what: string): void => {
    let painted = 0;
    cells.forEach((cell, i) => {
      const c = run[i];
      for (const [role, value] of [['red', c.r], ['green', c.g], ['blue', c.b]] as const) {
        if (!cell.mixes.has(role)) continue;
        cell.paint(role, channelValue([value], `${what} ${role}`));
        painted++;
      }
    });
    if (painted === 0) throw new Error(`${what}: no member of this group has a colour channel.`);
  };

  const roleSetter = (role: string) => (...v: [PatternOrValue?]) => {
    applyRole(role, channelValue(v, `group.${role}()`), `group.${role}()`);
  };

  const inst: GroupInstance = {
    [GROUP_BRAND]: true,
    size: cells.length,
    members,

    set(role, ...v) {
      applyRole(role, channelValue(v, `group.set(${JSON.stringify(role)})`), `group.set(${JSON.stringify(role)})`);
    },

    red: roleSetter('red'),
    green: roleSetter('green'),
    blue: roleSetter('blue'),
    white: roleSetter('white'),
    dim: roleSetter('dim'),
    pan: roleSetter('pan'),
    tilt: roleSetter('tilt'),

    color(...args) {
      // A colour, a palette, or a pattern of colour names. A run of stops
      // spreads across the members in order, so `rig.color(warm)` puts the
      // first colour on the first light and the last on the last. A single
      // colour repeats, so `rig.color(red)` reaches every member; passed to
      // channelValues as one argument it would ask for all three of r, g and b.
      // Widened on purpose: the signature names the arities a scene should
      // write, but a scene can hand over anything.
      const given = args as readonly unknown[];
      if (
        everyArgIsColour(given)
        || (given.length === 1 && (isPalette(given[0]) || isPatternLike(given[0]) || typeof given[0] === 'string'))
      ) {
        // A colour pattern placed along the group, with .jux(), .across() or
        // .fan(), is read once per light with that light's share applied, the
        // way a level is. Anything else is read once and shared, which keeps
        // the per-tick cost of one pattern on a long strip.
        const run = placedColours(given, cells.length, 'group.color()') ?? readColorRun(given, cells.length, 'group.color()');
        paintRun(run, 'group.color()');
        return;
      }
      const [r, g, b] = channelValues(args.slice(0, 3), ['r', 'g', 'b'], 'group.color()');
      // Unlike a single role, a colour that lands on nothing is reported once
      // for the call instead of three times for its parts, so these are
      // counted together.
      let applied = 0;
      const paint = (role: string, value: PatternOrValue): void => {
        cells.forEach((cell, i) => {
          if (!cell.mixes.has(role)) return;
          cell.paint(role, placeAcross(value, i, cells.length));
          applied++;
        });
      };
      paint('red', r);
      paint('green', g);
      paint('blue', b);
      if (args.length > 3) paint('white', channelValue([args[3]], 'group.color() w'));
      if (applied === 0) {
        throw new Error('group.color(): no member of this group has a colour channel.');
      }
    },

    off() {
      withoutOverwriteNotice(() => { for (const cell of cells) cell.all(0); });
    },

    mono(...v) {
      // Every emitter of every member at one level, so a mixed rig comes up
      // as one white wash whatever each light is made of.
      const level = channelValue(v, 'group.mono()');
      cells.forEach((cell, i) => cell.all(placeAcross(level, i, cells.length)));
    },

    temp(kelvin) {
      // Placed along the group with .fan() or .across(), it is read once per
      // light, before the number becomes a colour that has no scale to fan.
      if (isPatternLike(kelvin) && carriesPlacement(kelvin)) {
        paintRun(cells.map((_, i) =>
          readTemperature(placeAcross(kelvin, i, cells.length), 'group.temp()')), 'group.temp()');
        return;
      }
      inst.color(readTemperature(kelvin, 'group.temp()'));
    },

    full() {
      for (const cell of cells) cell.all(1);
    },

    solo() {
      soloExcept(...lights);
    },

    each(arg, spread) {
      const fn = eachFunction(arg, spread);
      const count = cells.length;
      for (let i = 0; i < count; i++) {
        const result = spreadIfColor(fn(i / count, i, count));
        if (Array.isArray(result)) {
          // The array names roles positionally, r/g/b/w, and stops where it
          // stops: [1, 0, 0] leaves white alone rather than zeroing it.
          for (let c = 0; c < result.length && c < COLOUR_ROLES.length; c++) {
            const role = COLOUR_ROLES[c];
            if (cells[i].mixes.has(role)) {
              cells[i].paint(role, channelValue([result[c]], `group.each() element ${i} ${role}`));
            }
          }
        } else {
          cells[i].level(channelValue([result], `group.each() element ${i}`));
        }
      }
    },
  };

  // A setter for every other channel a member has, so rig.strobe('1 0') works
  // where head.strobe('1 0') does. A name the group already uses keeps its
  // meaning there: a channel called `size` or `color` stays behind .set().
  const setters = inst as unknown as Record<string, unknown>;
  for (const cell of cells) {
    for (const role of cell.roles) {
      if (!(role in inst)) setters[role] = roleSetter(role);
    }
  }

  return chained(inst);
}

// ─── Effect helpers (strip methods) ──────────────────────────────────────────
// Higher-level scene recipes exposed as methods on the strip instances. They
// need access to the waveform factories (sine / cosine), which live in the
// eval sandbox, so eval.ts injects them here via setStripEffectWaveforms()
// once Strudel is loaded. rainbowChase() called before that is a no-op rather
// than a thrown error, since the setup is otherwise automatic.

/**
 * Spelled the way .chase() spells the same three ideas (`cycles`, `width` and
 * `waves`), so the neighbour's word works on both. `width` is the fraction of
 * the strip that is lit, as it is on .chase().
 */
export interface RainbowChaseOptions {
  /** Cycles for one lap of the strip (default 2). Bigger is slower. */
  cycles?: number;
  /** How much of the strip is lit at once, 0 to 1 (default 0.11). */
  width?: number;
  /** Crests on the strip at once (default 1). */
  waves?: number;
  /** Cycles for one full turn of the hue wheel (default 12). */
  hue?: number;
}

// The waveform types are `any` because sine() / cosine() return values carry
// chain methods added dynamically by Strudel's prototype, which don't fit the
// static PatternLike interface.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _sineFactory: (() => any) | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _cosineFactory: (() => any) | null = null;

/**
 * Inject the waveform factories. Called from eval.ts right after Strudel
 * is set up.
 */
export function setStripEffectWaveforms(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sine: () => any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cosine: () => any,
): void {
  _sineFactory = sine;
  _cosineFactory = cosine;
}

export interface ChaseOptions {
  /** Cycles for one full lap of the strip (default 4). Bigger is slower. */
  cycles?: number;
  /** Travel the other way: right to left, or bottom to top with `down`. */
  reverse?: boolean;
  /**
   * How much of the strip is lit at once, 0 to 1 (default 0.5). At 1 it is a
   * smooth swell with no dark part; small values give a tight moving band.
   */
  width?: number;
  /** Crests on the strip at once (default 1). */
  waves?: number;
  /** Run top to bottom down the rows, instead of left to right across the
   *  columns. Needs a grid. */
  down?: boolean;
  /**
   * Start the chase this many cycles ahead, so two of them can run out of step
   * with each other. A negative number starts it later.
   *
   * This is an option rather than a `.early()` on the end of the call, because
   * `.early()` belongs to patterns and a chase is not one: it is a command that
   * writes every channel on the strip. `strip.chase(green).early(1)` reads as
   * though it should work and cannot.
   */
  early?: number;
}

/**
 * Split a chase call into its colour and its options.
 *
 * Both spellings of a mix land here, so `.chase(red)`, `.chase(1, 0, 0)` and
 * `.chase(red, { cycles: 2 })` all read the same way as `.color(1, 0, 0)`
 * does. The options bag is whichever trailing argument is a plain object.
 */
function splitChaseArgs(args: readonly unknown[]): { stops: Color[]; opts: ChaseOptions } {
  const last = args[args.length - 1];
  // An array is a palette and a pattern answers queries, so neither is the
  // options bag. Without the pattern test .chase(mini('r g')) would have its
  // only argument read as options and come back asking for a colour.
  const hasOpts =
    typeof last === 'object' && last !== null &&
    !Array.isArray(last) && !isColor(last) && !isPatternLike(last);
  const colorArgs = hasOpts ? args.slice(0, -1) : args;
  return {
    stops: readColorStops(colorArgs, '.chase()'),
    opts: (hasOpts ? last : {}) as ChaseOptions,
  };
}

/**
 * A band of one colour travelling along a strip, without writing a function.
 *
 * The same as `.color(red)` followed by `.eachXY(sine.slow(4), 4)`, in one
 * call.
 */

/**
 * What `.chase()` hands back.
 *
 * A chase is a command that writes every channel on the strip, not a pattern,
 * but scenes reach for `.slow()` and `.early()` on it anyway, and without a
 * handle those throw a raw TypeError.
 *
 * So the verbs work, with their pattern meanings: each returns a fresh handle
 * with one option changed and re-applies the chase. Re-applying overwrites the
 * same channel definitions, so the last spelling of a chain is what runs, and
 * they compose in any order.
 */
export interface ChaseHandle {
  /** Longer lap: .slow(2) takes twice as many cycles. */
  slow(n: number): ChaseHandle;
  /** Shorter lap. */
  fast(n: number): ChaseHandle;
  /** Start this many cycles ahead. */
  early(n: number): ChaseHandle;
  /** Start this many cycles behind. */
  late(n: number): ChaseHandle;
  /** The other way: right to left, or bottom to top with .down(). */
  reverse(): ChaseHandle;
  /** Along the rows instead of the columns. */
  down(): ChaseHandle;
  /** How much of the strip is lit at once, 0 to 1. */
  width(n: number): ChaseHandle;
  /** Crests on the strip at once. */
  waves(n: number): ChaseHandle;
  /** The strip's own .viz(), so a picture can end the chain. */
  viz(...what: VizKind[]): unknown;
}

/** Apply a chase and hand back the handle that can restate it. */
function chaseWithHandle(
  strip: StripInstance | RgbwStripInstance | MonoStripInstance,
  stops: readonly Color[] | null,
  opts: ChaseOptions,
): ChaseHandle {
  chaseImpl(strip, stops, opts);
  // The chain is one chase being described, so writing it again is not two
  // looks colliding.
  const next = (change: ChaseOptions): ChaseHandle => {
    let handle!: ChaseHandle;
    withoutOverwriteNotice(() => { handle = chaseWithHandle(strip, stops, { ...opts, ...change }); });
    return handle;
  };
  return {
    slow: (n) => next({ cycles: (opts.cycles ?? 4) * n }),
    fast: (n) => next({ cycles: (opts.cycles ?? 4) / n }),
    early: (n) => next({ early: (opts.early ?? 0) + n }),
    late: (n) => next({ early: (opts.early ?? 0) - n }),
    reverse: () => next({ reverse: !opts.reverse }),
    down: () => next({ down: true }),
    width: (n) => next({ width: n }),
    waves: (n) => next({ waves: n }),
    viz: (...what) => strip.viz(...what),
  };
}

export const CHASE_OPTION_KEYS = ['cycles', 'width', 'waves', 'reverse', 'down', 'early'] as const;

function chaseImpl(
  strip: StripInstance | RgbwStripInstance | MonoStripInstance,
  stops: readonly Color[] | null,
  opts: ChaseOptions,
): void {
  checkOptions(opts as Record<string, unknown>, CHASE_OPTION_KEYS, '.chase()');
  const sine = _sineFactory;
  if (!sine) return;

  const cycles = opts.cycles ?? 4;
  const waves = opts.waves ?? 1;
  const width = Math.min(1, Math.max(0.02, opts.width ?? 0.5));
  // range(lo, 1) on a 0..1 sine: everything below zero is clamped away at the
  // channel, so a lower floor leaves a narrower lit band.
  const lo = 1 - 1 / width;

  const count = opts.down ? strip.height : strip.width;
  const brightAt = (step: number): unknown => {
    // Negative, so a cell further along the strip runs LATER and the crest
    // travels left to right, or top to bottom with `down`. A positive phase
    // would make each cell lead the one before it and run the chase
    // backwards.
    const phase = ((step * waves) / count) * (opts.reverse ? 1 : -1);
    // Per-cell phase goes on before .slow(), so it is a fraction of one lap.
    // The scene's own offset goes on after, so `early: 1` is one cycle of real
    // time, which is what .early() means everywhere else.
    const wave = shiftEarly<ReturnType<typeof sine>>(sine(), phase).slow(cycles);
    return (opts.early ? wave.early(opts.early) : wave).range(lo, 1);
  };

  for (let y = 0; y < strip.height; y++) {
    for (let x = 0; x < strip.width; x++) {
      const step = opts.down ? y : x;
      const bright = brightAt(step);
      if (stops === null) {
        (strip as MonoStripInstance).pixelXY(x, y, bright as PatternOrValue);
        continue;
      }
      // Where this cell sits along the axis the chase runs on, so a palette
      // spreads across the strip and re-spreads onto the rows under .down().
      // One stop comes back by identity, which keeps the short cuts below
      // firing for a single colour such as .chase(red).
      const { r, g, b } = sampleStops(stops, phaseFor(step, count));
      // A component is usually a number, and 0 and 1 are short-cut: no
      // multiply, and a dark component stays exactly dark.
      const scale = (c: ColorComponent): PatternOrValue => {
        if (c === 0) return 0 as PatternOrValue;
        if (c === 1) return bright as PatternOrValue;
        if (typeof c === 'number') {
          return (bright as { mul(n: unknown): unknown }).mul(c) as PatternOrValue;
        }
        return scaleByPattern(bright as PatternLike, c as unknown as PatternLike) as PatternOrValue;
      };
      // Three components, whatever the layout underneath. A three-component
      // mix never disturbs a dedicated white emitter (the rule .fill() and
      // .pixel() follow), so a chase on an RGBW strip leaves any white the
      // scene put up. .full() is the call that lights every emitter.
      (strip as StripInstance | RgbwStripInstance).pixelXY(x, y, scale(r), scale(g), scale(b));
    }
  }
}

/**
 * Scale a brightness envelope by a colour component that is itself a pattern.
 *
 * `.mul()` looks like the right verb here and is not. Strudel reifies a
 * duck-typed component with `pure()`, so the multiply becomes a union of two
 * control objects rather than a product: the result carries the envelope's own
 * level, with the colour hanging off it under a key nothing reads. The channel
 * then sees the envelope alone, which is a chase at full brightness in white,
 * with no error.
 *
 * Querying both sides over the same arc and multiplying the levels gives the
 * product. Several haps in one arc reduce by taking the highest, which is how
 * tick() merges anything that overlaps.
 */
function scaleByPattern(bright: PatternLike, c: PatternLike): PatternLike {
  return {
    queryArc(begin: number, end: number) {
      let k = 0;
      for (const hap of c.queryArc(begin, end)) {
        const v = levelOf((hap as { value: unknown }).value);
        if (v !== null && v > k) k = v;
      }
      return bright.queryArc(begin, end).map((hap: { value: unknown }) => {
        const v = levelOf(hap.value);
        return v === null ? hap : { ...hap, value: v * k };
      });
    },
  };
}

/**
 * Shared rainbow-chase implementation used by both RGB and RGBW strip
 * instances. Builds a thresholded-cosine brightness envelope per pixel
 * and multiplies it by a shared three-phase RGB colour cycle. See the
 * 'effects' section of the docs for the full mechanism.
 */
function rainbowChaseImpl(
  strip: StripInstance | RgbwStripInstance,
  opts: RainbowChaseOptions,
): void {
  const sine = _sineFactory;
  const cosine = _cosineFactory;
  if (!sine || !cosine) return;

  checkOptions(opts as Record<string, unknown>,
    ['cycles', 'width', 'waves', 'hue'], '.rainbowChase()');
  const speed = opts.cycles ?? 2;
  // width is the lit fraction, the way .chase() means it. The envelope below
  // needs an inverted floor, so it is derived from width.
  const width = Math.min(1, Math.max(0.02, opts.width ?? 1 / 9));
  const narrow = 1 / width - 1;
  const rainbowSpeed = opts.hue ?? 12;
  const packets = opts.waves ?? 1;

  const hueR = sine().slow(rainbowSpeed).range(0, 1);
  const hueG = shiftEarly<ReturnType<typeof sine>>(sine(), 1 / 3).slow(rainbowSpeed).range(0, 1);
  const hueB = shiftEarly<ReturnType<typeof sine>>(sine(), 2 / 3).slow(rainbowSpeed).range(0, 1);

  for (let i = 0; i < strip.pixelCount; i++) {
    // Negative for the same reason as .chase(): a pixel further along runs
    // later, so the packet travels left to right rather than back to front.
    const phase = -(i * packets) / strip.pixelCount;
    const bright = shiftEarly<ReturnType<typeof cosine>>(cosine(), phase).slow(speed).range(-narrow, 1);
    // Three components on both strip kinds. A rainbow is a mix, and a mix has
    // no business touching a dedicated white emitter, the rule .fill(),
    // .pixel() and .chase() all follow.
    (strip as StripInstance | RgbwStripInstance).pixel(
      i,
      bright.mul(hueR),
      bright.mul(hueG),
      bright.mul(hueB),
    );
  }
}

// ─── Inline visualization registry ────────────────────────────────────────────
// `.viz(kind)` on a fixture or strip opts into an inline editor widget. This
// module only stores the runtime-derived channel layout. Where the call is
// written comes from the editor, which puts the offset in as a first argument
// on the way to eval; in a scene run without it the UI pairs entries with
// `.viz(...)` calls by counting.

/** Kinds of inline visualization a fixture/strip can opt into. */
export type VizKind = 'color' | 'wave' | 'strip' | 'meter';

/**
 * Runtime viz metadata. `rgbw` / `dim` offsets are 0-based relative to
 * `startChannel` so the widget can read the right bytes out of the universe
 * buffer without re-resolving the fixture definition.
 */
export interface VizEntry {
  kinds: VizKind[];
  /** Where the call was written, as an offset into the source that ran. */
  at?: number;
  universe: number;
  startChannel: number;     // 1-based DMX address
  channelCount: number;
  /** Relative offsets of the channels that make its colour, if it has any. */
  rgbw?: ColourLayout;
  /** Relative offset of a dimmer/intensity channel, if present. */
  dim?: number;
  /** Present for pixel strips: number of pixels laid out contiguously. */
  pixelCount?: number;
  /**
   * Channels per pixel for strip viz. 3 for RGB (default), 4 for RGBW.
   * The strip widget uses this to stride through the universe buffer.
   */
  channelsPerPixel?: number;
}

const _vizRegistry: VizEntry[] = [];

/** What a .viz() call asked for, with the editor's offset taken off the front. */
function vizCall(args: readonly unknown[], fallback: VizKind): { kinds: VizKind[]; at?: number } {
  const at = typeof args[0] === 'number' ? args[0] : undefined;
  const kinds = (at === undefined ? args : args.slice(1)) as VizKind[];
  return { kinds: kinds.length > 0 ? [...kinds] : [fallback], at };
}

/** Called by eval.ts before running new user code. */
export function clearVizRegistry(): void {
  _vizRegistry.length = 0;
}

/** UI-side: read the current registry to place editor widgets after eval. */
export function getVizEntries(): readonly VizEntry[] {
  return _vizRegistry;
}

/** What the lamps that are not red, green, blue or white look like on screen. */
const EXTRA_TINTS: Readonly<Record<string, readonly [number, number, number]>> = Object.freeze({
  amber: [1, 0.55, 0.1],
  lime: [0.75, 1, 0.25],
  mint: [0.6, 1, 0.75],
  cyan: [0, 1, 1],
  magenta: [1, 0, 1],
  yellow: [1, 1, 0],
  indigo: [0.3, 0, 1],
  // Barely visible in the room, and drawn as the violet glow it has.
  uv: [0.45, 0.1, 1],
  ultraviolet: [0.45, 0.1, 1],
  blacklight: [0.45, 0.1, 1],
  violet: [0.55, 0.15, 1],
  warm: [1, 0.7, 0.4],
  warmwhite: [1, 0.7, 0.4],
  ww: [1, 0.7, 0.4],
  cold: [0.8, 0.9, 1],
  cool: [0.8, 0.9, 1],
  coldwhite: [0.8, 0.9, 1],
  coolwhite: [0.8, 0.9, 1],
  cw: [0.8, 0.9, 1],
});

/**
 * Where a fixture's light comes from, for the sim globe and the inline
 * visualizations. One reading for both, by the same roles .color() and .off()
 * use, so a fixture spelled Red_1 or r/g/b is drawn like any other.
 *
 * `rgbw` is undefined for a fixture that is a dimmer and nothing else.
 */
function lightLayout(def: FixtureDef): { rgbw?: ColourLayout; dim?: number } {
  const master = masterChannelOf(def);
  const isDimmer = master !== undefined && !isColourNamed(master);
  const flags = flagsOf(def);
  const rgbw: ColourLayout = {};
  const extras: ExtraEmitter[] = [];
  const taken: Partial<Record<'red' | 'green' | 'blue', number>> = {};
  for (const c of def.channels) {
    if (c.type === 'strip' || !isEmitterChannel(c)) continue;
    // The master scales the rest, and so do the zone dimmers beside one.
    if (isDimmer && (c === master || DIM_NAMES.has(bareName(c.name)))) continue;
    const flag = flags.get(c.name);
    if (flag !== undefined) {
      taken[flag] ??= c.offset;
      continue;
    }
    const role = mixRole(c);
    if (role !== null) {
      // The first of each: several cells of one colour are one globe.
      const key = role[0] as 'r' | 'g' | 'b' | 'w';
      rgbw[key] ??= c.offset;
      continue;
    }
    const bare = bareName(c.name);
    extras.push({
      offset: c.offset,
      name: c.name,
      tint: Object.hasOwn(EXTRA_TINTS, bare) ? EXTRA_TINTS[bare] : [1, 1, 1],
    });
  }
  if (extras.length > 0) rgbw.extras = extras;
  const { red, green, blue } = taken;
  if (red !== undefined && green !== undefined && blue !== undefined) rgbw.flags = { red, green, blue };
  return {
    rgbw: Object.keys(rgbw).length > 0 ? rgbw : undefined,
    dim: isDimmer ? master.offset : undefined,
  };
}
