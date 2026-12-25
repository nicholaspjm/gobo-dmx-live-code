/**
 * Live controls: values a scene declares and a person moves while it runs.
 *
 *   const level = slider('level', 0, 1)
 *   wash.dim(level)
 *
 * The editor draws a control at the call site and dragging it changes the
 * light immediately. Nothing is re-evaluated: `slider()` returns a pattern
 * whose value is read on every tick, so moving it changes a number and leaves
 * the scene as built. During a show a re-evaluation can be a visible seam, and
 * a fader move has to be a smooth fade.
 *
 * Values live here and survive re-evaluation, so a level set by hand stays put
 * when someone edits a line further down the scene. A number written in the
 * code is the position: the editor writes a moved one back into it, and
 * changing it by hand moves the handle at the next run.
 */

import { checkOptions, isColor, makeColor, livingColor, type Color } from './colors.js';
import type { PatternLike } from './dmx.js';

/** One control declared by the running scene. */
export interface ControlEntry {
  name: string;
  min: number;
  max: number;
  /** Where it started, for the reset affordance. */
  initial: number;
  /** Rounding step, or 0 for continuous. */
  step: number;
  /** Where its position is stored, when that is not its name: `base`, and the
   *  number written in the code. */
  key?: string;
  base?: string;
}

/** Declared by the current scene, in source order. */
let _entries: ControlEntry[] = [];

/**
 * Current positions, by name. NOT cleared between runs: a control someone has
 * moved keeps its position across an edit.
 */
const _values = new Map<string, number>();

/**
 * Builds a live pattern from a reader, once the pattern engine has loaded:
 * Strudel's own signal(), so a slider is a pattern like any other and
 * .range(), .mul() and a slider passed to .fast() all work. Without it (a
 * headless test) a slider is a bare value source, which is all a channel needs.
 */
let _live: ((read: () => number) => PatternLike) | null = null;

/** Called by eval.ts once Strudel is ready. */
export function setLiveSource(make: ((read: () => number) => PatternLike) | null): void {
  _live = make;
}

/** How many sliders this run has declared Strudel's way, for their names. */
let _unnamed = 0;

/** Where a declared control's position is stored: its key, or its name. */
function storeKeyOf(name: string): string {
  return _entries.find((e) => e.name === name)?.key ?? name;
}

/** Forget the declarations. Values are kept. Called before each run. */
export function clearControls(): void {
  _entries = [];
  _unnamed = 0;
}

/**
 * Keep the declarations of the scene that is playing, and return what puts
 * them back. A run that throws leaves that scene on the rig with its handles
 * still in the editor, and a handle needs its entry for its limits and for
 * the key its position is stored under.
 */
export function holdControls(): () => void {
  const entries = _entries;
  const unnamed = _unnamed;
  const pickers = _pickers;
  return () => {
    _entries = entries;
    _unnamed = unnamed;
    _pickers = pickers;
  };
}

/** The controls the current scene declared, in the order it declared them. */
export function getControls(): readonly ControlEntry[] {
  return _entries;
}

/** Current position of a named control, or null if it has none. */
export function getControlValue(name: string): number | null {
  const v = _values.get(storeKeyOf(name));
  return v === undefined ? null : v;
}

/**
 * Move a control. Called by the editor widget as it is dragged, so it runs
 * often and does nothing but clamp and store.
 */
export function setControlValue(name: string, value: number): void {
  if (!Number.isFinite(value)) return;
  const entry = _entries.find((e) => e.name === name);
  const min = entry?.min ?? 0;
  const max = entry?.max ?? 1;
  _values.set(storeKeyOf(name), Math.max(min, Math.min(max, value)));
}

/**
 * The number in the code is now `value`, because the editor has written the
 * handle's position there. The position goes with it, so the next run finds the
 * handle where it is, and the number that was there before means itself again if
 * somebody types it back.
 */
export function controlWritten(name: string, value: number): void {
  const entry = _entries.find((e) => e.name === name);
  if (entry?.base === undefined) return;
  _values.delete(entry.key ?? entry.name);
  entry.key = `${entry.base}@${value}`;
  entry.initial = value;
  _values.set(entry.key, value);
}

/** Forget every stored position. For a deliberate reset, not for a re-run. */
export function resetControls(): void {
  _values.clear();
}

/**
 * A value with a handle on it.
 *
 * @param name     what to label it, and the key its position is stored under
 * @param min      lowest value (default 0)
 * @param max      highest value (default 1)
 * @param opts     `start` for the opening position, `step` to quantise
 *
 * @example
 *   const level = slider('level')
 *   const rate  = slider('rate', 1, 16, { step: 1 })
 *   wash.dim(level)
 *   strb.strobe(mini('1*16').fast(rate))
 */
export function slider(
  name: string | number,
  min: number | { start?: number; step?: number } = 0,
  max: number = 1,
  opts: { start?: number; step?: number } | number = {},
): PatternLike {
  // slider('mood', { start: 0.3 }): the options with the range left out.
  if (typeof min === 'object' && min !== null) {
    opts = min;
    min = 0;
  }
  // Strudel's form: slider(value, min, max, step), with no name. It is named
  // by its place among the scene's unnamed sliders, "slider 1", "slider 2",
  // which is also how the editor finds the line to put its handle on.
  if (typeof name === 'number') {
    const value = name;
    const lo = arguments.length > 1 ? min : 0;
    const hi = arguments.length > 2 ? max : 1;
    const step = typeof opts === 'number' ? opts : 0;
    _unnamed++;
    return declareSlider(`slider ${_unnamed}`, `slider ${_unnamed}`, lo, hi, { start: value, step });
  }
  if (typeof opts === 'number') opts = { step: opts };
  return declareSlider(name, opts.start === undefined ? null : name, min, max, opts);
}

/**
 * slider() stamped with where it is written: `slider.at(offset)(0.5)`. The
 * editor rewrites a strudel-form slider(0.5) into this before a run (see
 * mini-locations.ts), so the handle can be placed on exactly the call that
 * made it, whatever order the scene's calls run in. A named slider is keyed
 * by its name already and ignores the offset.
 */
slider.at = function at(offset: number, ordinal?: number) {
  return function sliderAt(first: string | number, ...rest: unknown[]): PatternLike {
    if (typeof first !== 'number') return (slider as (...a: unknown[]) => PatternLike)(first, ...rest);
    const [min, max, step] = rest as [number | undefined, number | undefined, number | undefined];
    // The same call run twice (in a loop, or a helper used for each light)
    // makes one handle per call instead of failing as a duplicate.
    const call = `slider@${offset}`;
    const repeats = _entries.filter((e) => e.name === call || e.name.startsWith(`${call}#`)).length;
    const label = repeats === 0 ? call : `${call}#${repeats + 1}`;
    // The position is keyed by its place among the scene's unnamed sliders,
    // counted down the page. Typing on a line above changes the offset, and a
    // dragged fader must not jump back when it does.
    const again = repeats === 0 ? '' : `#${repeats + 1}`;
    const base = ordinal === undefined ? label : `slider ${ordinal + 1}${again}`;
    return declareSlider(label, base, min ?? 0, max ?? 1, { start: first, step: typeof step === 'number' ? step : 0 });
  };
};

function declareSlider(
  name: string,
  /** What its position is stored under beside the number in the code, or null
   *  when there is no number and the name does. */
  base: string | null,
  min: number,
  max: number,
  opts: { start?: number; step?: number },
): PatternLike {
  checkOptions(opts as Record<string, unknown>, ['start', 'step'], 'slider()');
  if (typeof name !== 'string' || name.trim() === '') {
    throw new Error('slider: needs a name, which labels it and stores its position');
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new Error(`slider("${name}"): min and max must be finite numbers`);
  }
  if (min >= max) {
    throw new Error(`slider("${name}"): min (${min}) must be below max (${max})`);
  }
  const step = opts.step ?? 0;
  if (!Number.isFinite(step) || step < 0) {
    throw new Error(`slider("${name}"): step must be a non-negative number`);
  }

  // Two sliders sharing a name would share a position and fight over it,
  // each redrawing the other's handle, so this is an error.
  if (_entries.some((e) => e.name === name)) {
    throw new Error(`slider("${name}"): already declared in this scene. Give each control its own name.`);
  }

  const initial = Math.max(min, Math.min(max, opts.start ?? min));
  // Nothing is deleted for a new number, so if this run fails the scene still
  // playing reads the same positions as before.
  const entry: ControlEntry = base === null
    ? { name, min, max, initial, step }
    : { name, min, max, initial, step, base, key: `${base}@${opts.start}` };
  _entries.push(entry);
  // First sighting sets the position; later runs leave a moved control alone.
  const key = entry.key ?? name;
  if (!_values.has(key)) _values.set(key, initial);

  // Read at query time, so dragging takes effect immediately: the tick asks
  // for the value 60 times a second and gets the handle's current position.
  // Held to this run's range, so narrowing it holds the light down at once
  // rather than when the handle is next touched.
  return liveValue(() => Math.max(min, Math.min(max, _values.get(entry.key ?? name) ?? entry.initial)));
}

/** A number read each time it is asked for, as a pattern that takes the same
 *  methods as any other once the engine has loaded. */
export function liveValue(read: () => number): PatternLike {
  if (_live !== null) return _live(read);
  return {
    queryArc() {
      return [{ value: read() }];
    },
  };
}

// ─── Colour picker ───────────────────────────────────────────────────────────

/** One picker declared by the running scene. */
export interface PickerEntry {
  name: string;
  /** Where it started, as the editor widget's hex, for the reset affordance. */
  initial: Color;
}

let _pickers: PickerEntry[] = [];

/**
 * Chosen colours, by name. Kept across runs for the same reason slider
 * positions are: a colour someone chose during a show survives an edit.
 */
const _picked = new Map<string, Color>();

/** Forget the declarations. Chosen colours are kept. Called before each run. */
export function clearPickers(): void {
  _pickers = [];
}

/** The pickers the current scene declared, in source order. */
export function getPickers(): readonly PickerEntry[] {
  return _pickers;
}

/** The colour a named picker is on, or null if it has none. */
export function getPickedColor(name: string): Color | null {
  return _picked.get(name) ?? null;
}

/** Set a picker's colour. Called by the editor widget as the wheel moves. */
export function setPickedColor(name: string, color: Color): void {
  if (!isColor(color)) return;
  _picked.set(name, color);
}

/** Forget every chosen colour. For a deliberate reset, not for a re-run. */
export function resetPickers(): void {
  _picked.clear();
}

/**
 * A colour with a wheel on it.
 *
 * Reads as a colour anywhere a colour is taken, and its three components are
 * live: the tick asks for them sixty times a second, so turning the wheel
 * moves the rig without re-running the scene, as slider() does for one value.
 *
 * @param name  what to label it, and the key its colour is stored under
 * @param opts  `start` for the opening colour, a predefined name or a mix
 *
 * @example
 *   const warm = pick('warm')
 *   wash.color(warm)
 *   bar.pixels.chase(warm)
 *
 *   const accent = pick('accent', { start: blue })
 */
export function pick(name: string, opts: { start?: Color } = {}): Color {
  if (Array.isArray(name) || Array.isArray(opts)) {
    throw new Error(
      "pick(): to choose between patterns, chain it: '<0 1>'.pick(['1 0', '0 1']). On its own, pick('name') is a colour wheel.",
    );
  }
  checkOptions(opts as Record<string, unknown>, ['start'], 'pick()');
  if (typeof name !== 'string' || name.trim() === '') {
    throw new Error('pick: needs a name, which labels it and stores its colour');
  }
  if (opts.start !== undefined && !isColor(opts.start)) {
    throw new Error(
      `pick("${name}"): start must be a colour, written without quotes, as in pick('${name}', { start: blue }).`,
    );
  }
  // Two pickers sharing a name would share a colour and fight over it.
  if (_pickers.some((p) => p.name === name)) {
    throw new Error(`pick("${name}"): already declared in this scene. Give each picker its own name.`);
  }

  const initial = opts.start ?? makeColor(1, 1, 1);
  _pickers.push({ name, initial });
  // First sighting sets the colour; later runs leave a chosen one alone.
  if (!_picked.has(name)) _picked.set(name, initial);

  const live = (component: 'r' | 'g' | 'b'): PatternLike => ({
    queryArc() {
      return [{ value: (_picked.get(name) ?? initial)[component] }];
    },
  });

  // A colour whose components are patterns. Everything that takes a colour
  // writes its components to channels, and a channel accepts a pattern, so
  // this works wherever a colour does.
  return livingColor(live('r'), live('g'), live('b'));
}
