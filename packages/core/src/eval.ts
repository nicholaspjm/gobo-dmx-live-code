/**
 * Safe eval sandbox for user-written gobo code.
 *
 * Uses new Function() to run code with a controlled set of globals.
 * Strudel pattern functions are loaded once and injected into the context.
 *
 * Example user code:
 *   ch(1, sine.slow(2))
 *   rgb(1, sine, 0, cosine.slow(3))
 *
 * Evaluation is transactional (see evalCode() below). Everything a scene can
 * change about the rig's output, meaning channel definitions, the bridge output
 * config and the tempo, is applied together once the run finishes, or dropped
 * when it throws. What ties a call to a run is when it is made, not which
 * run's context handed out the function. See `_activeBuffer` below, for
 * calls that escape the eval that bound them and for what a call does when no
 * eval is in flight.
 *
 * Two things a scene declares outlive a failed run, because they are name
 * bindings rather than output: fixture types declared with defineFixture() and
 * chain methods declared with register(). Neither drives a channel by existing.
 * The exception is a register() that replaced a body the playing scene may be
 * using, which is put back.
 * A register() *body* is scene code kept for later: it runs at query time,
 * possibly many scenes after the one that wrote it, so what it does when it
 * runs follows the rule above rather than the eval that registered it.
 */

import {
  beginStaging,
  beginCapture,
  endCapture,
  abortCapture,
  getActiveUniverses,
  getOverwrittenChannels,
  isRigLight,
  patchAt,
  rigPatched,
  stagedChannels,
  valueSoFar,
  withoutOverwriteNotice,
  applyMissingDimmers,
  commitStaging,
  unsetLevel,
  abortStaging,
  ch,
  uni,
  dim,
  rgb,
  hushDefs,
  levelOf,
  mapLightChannels,
  queryOnce,
  type PatternLike,
  type PatternOrValue,
} from './dmx.js';
import { COLORS, MORE_COLORS, colorFromToken, hueColor, isColor, makeColor, mix, toColorValue, type Color } from './colors.js';
import { setBPM } from './scheduler.js';
import { installFades } from './envelope.js';
import { exactTime } from './exact-time.js';
import { nearestName } from './nearest-name.js';
import { findSlip } from './syntax-slips.js';
import {
  danglingPatternLines, explainSyntaxError, lineOf, namedReceivers, callsAny, quotedReceivers, rewriteLooks, unrunLooks,
  type LookRewrite,
} from './looks.js';
import { countInPlainWords, setStringPatternParser, stringPattern, withoutOffsets, withPatternErrors, withSteps } from './string-patterns.js';
import {
  fixture,
  defineFixture,
  listFixtures,
  rgbStrip,
  rgbwStrip,
  monoStrip,
  group,
  clearVizRegistry,
  clearSimFixtures,
  getSimFixtures,
  keepSimFixtures,
  clearFixtureActivity,
  raiseDimmedPixels,
  raiseImpliedDimmers,
  raiseImpliedEmitters,
  openImpliedShutters,
  centreUnaimedHeads,
  spreadFinePositions,
  setStripEffectWaveforms,
  findFixtureDef,
  fixtureCommands,
  stripCommands,
  groupCommands,
} from './fixtures.js';
import {
  claimLights, sendConfig, releaseConnector, connectDirect, disconnectDirect, getOutputConfig, isBlockedAsMixedContent, isConnected,
} from './websocket.js';
import { isUsbConnected, isUsbDmxSupported, setUsbUniverse } from './usb-dmx.js';
import { midiCC, midiPad, midiPads } from './midi-in.js';
import {
  clearPatternVizRegistry,
  holdPatternViz,
  registerPatternViz,
  PATTERN_VIZ_METHOD_NAMES,
  patternVizKindOf,
} from './pattern-viz.js';
import { beginCues, registerCues, getSelectedCue, setPlayingLook } from './cues.js';
import { screen, clearScreens } from './screen.js';
import { slider, pick, clearControls, clearPickers, getControls, getPickers, holdControls, setLiveSource } from './controls.js';

// Strudel functions, loaded once via initStrudel()
const _strudelCtx: Record<string, unknown> = {};

/**
 * Load state of the pattern engine.
 *
 * One value rather than a ready/failed pair of booleans, because evalCode()
 * has to tell "still loading" apart from "never started" and from "failed",
 * and a pair leaves a window where neither flag is set. See strudelRefusal().
 */
type StrudelState = 'idle' | 'loading' | 'ready' | 'failed';
let _strudelState: StrudelState = 'idle';
// Why the pattern engine failed to load, or null if it hasn't. Written only by
// initStrudel(), always alongside the state above.
let _strudelError: string | null = null;
// Cached reference to the Strudel Pattern.prototype. Captured during
// initStrudel() so register() (below) can extend it without re-deriving
// the prototype each call.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _patternProto: any = null;

/**
 * Strudel's scales, ported to light: `.palette(colours)`.
 *
 * In Strudel `n('0 2 4').scale('C:major')` turns numbers into the notes of a
 * scale. A light has no notes, but it has colours, and a palette is the scale
 * a lighting designer picks from. So here the numbers pick colours: 0 is the
 * first in the palette, 1 the next, and past the end it wraps, as a scale
 * wraps into the next octave. A number between two blends them, so a signal
 * sweeps smoothly through the palette. The result is a colour pattern, for
 * .color() or .fill().
 *
 *   wash.color(mini('<0 1 2>').palette(warm))      one colour a bar
 *   wash.color(saw.slow(8).mul(3).palette(warm))   a slow sweep through them
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function installPalette(proto: any): void {
  proto.palette = function (this: { fmap(fn: (v: unknown) => unknown): unknown }, stops: unknown) {
    // A string of colour names is a palette too, the way Strudel names a
    // scale in a string: .palette('red amber white').
    const list0 = typeof stops === 'string'
      ? stops.split(/[\s,]+/).filter(Boolean).map((w) => colorFromToken(w, '.palette()'))
      : stops;
    const colours = Array.isArray(list0) ? list0.map((c) => toColorValue(c)) : [];
    if (colours.length === 0 || colours.some((c) => c === null)) {
      throw new Error(
        '.palette() takes a list of colours to pick from, as in .palette([red, amber, white]) or a palette of '
        + 'your own: const warm = [amber, orange, red], then .palette(warm).',
      );
    }
    const list = colours as Color[];
    const at = (i: number): Color => list[((i % list.length) + list.length) % list.length];
    return this.fmap((v: unknown) => {
      const n = levelOf(v);
      if (n === null) return v;
      const whole = Math.floor(n);
      const t = n - whole;
      return t === 0 ? at(whole) : mix(at(whole), at(whole + 1), t);
    });
  };
}

/**
 * Strudel's jux, ported from two speakers to two halves of a rig.
 *
 * `.jux(change)` plays the pattern in the left speaker and a changed copy in
 * the right. Across a group the lights are the speakers, so the left half of
 * the group runs the pattern and the right half runs it changed:
 * `rig.dim(mini('1 - 1 -').jux(rev))` mirrors a chase across the room. On a
 * single light both copies land on it and the brighter wins.
 *
 * Replaced, because Strudel's jux copies the value into an object of sound
 * controls and a plain level does not survive it.
 * juxBy's width has no meaning for two halves, so it is the same move.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function installJux(proto: any, stack: (...pats: unknown[]) => unknown, byTurns: (...pats: unknown[]) => unknown): void {
  const sided = (side: number) => (v: unknown): unknown =>
    v !== null && typeof v === 'object' ? { ...(v as object), side } : { value: v, side };
  const jux = function (this: { fmap(fn: (v: unknown) => unknown): unknown }, change: unknown) {
    if (typeof change !== 'function') {
      throw new Error('.jux() takes a change for the right half, as in .jux(rev) or .jux(fast(2)).');
    }
    return stack(this.fmap(sided(0)), (change(this) as { fmap(fn: (v: unknown) => unknown): unknown }).fmap(sided(1)));
  };
  proto.jux = jux;
  // A fan, as a desk spreads a row of heads out around a centre. The group
  // reads it (fixtures.ts, placeAcross); on one light it changes nothing.
  proto.fan = function (this: { fmap(fn: (v: unknown) => unknown): unknown }, width: unknown) {
    const w = typeof width === 'string' && width.trim() !== '' ? Number(width) : width;
    if (typeof w !== 'number' || !Number.isFinite(w)) {
      throw new Error('.fan() takes how wide to spread across the group, as in heads.pan(sine.slow(8).fan(0.4)), or heads.pan(\'0.5\'.fan(0.4)) to hold still.');
    }
    return this.fmap((v: unknown) => (v !== null && typeof v === 'object' ? { ...(v as object), fan: w } : { value: v, fan: w }));
  };
  proto.juxBy = function (this: unknown, _width: unknown, change: unknown) {
    return jux.call(this as { fmap(fn: (v: unknown) => unknown): unknown }, change);
  };
  // The halves trade places every bar.
  const flux = function (this: { fmap(fn: (v: unknown) => unknown): unknown }, change: unknown) {
    const here = jux.call(this, change) as { fmap(fn: (v: { side: number }) => unknown): unknown };
    return byTurns(here, here.fmap((v) => ({ ...v, side: 1 - v.side })));
  };
  for (const name of ['juxFlip', 'juxflip', 'flux']) proto[name] = flux;
  for (const name of ['juxFlipBy', 'juxflipby', 'fluxBy', 'fluxby']) {
    proto[name] = function (this: { fmap(fn: (v: unknown) => unknown): unknown }, _width: unknown, change: unknown) {
      return flux.call(this, change);
    };
  }
}

/**
 * Strudel's smooth(): each step glides to the next, where a step would jump.
 * Strudel's own reads numbers. Here it also crosses from one colour to the
 * next, which is the same move on three numbers at once.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function installSmooth(proto: any, Pattern: any): void {
  const numbers = proto.smooth;
  if (typeof numbers !== 'function') return;
  const isShade = (v: unknown): boolean => isColor(v) || (typeof v === 'string' && !Number.isFinite(Number(v)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  proto.smooth = function (this: any) {
    const plain = numbers.call(this);
    const shade = (v: unknown): Color => (isColor(v) ? v : colorFromToken(String(v), 'smooth()'));
    const [r, g, b] = (['r', 'g', 'b'] as const).map((part) => numbers.call(this.fmap((v: unknown) => shade(v)[part])));
    return new Pattern((state: unknown) => {
      if (!this.query(state).some((hap: { value: unknown }) => isShade(hap.value))) return plain.query(state);
      const greens = g.query(state);
      const blues = b.query(state);
      return r.query(state).map((hap: { value: number; withValue(fn: (v: number) => unknown): unknown }, i: number) =>
        hap.withValue((red) => makeColor(red, greens[i].value, blues[i].value)));
    });
  };
}

/**
 * all(change): Strudel's global transform, ported to light as the grand
 * master.
 *
 * In Strudel all() applies a change to every pattern that is playing. Here it
 * applies to every channel that makes light, which is what a lighting desk's
 * grand master fader does: all(mul(slider(1))) puts the whole rig's
 * brightness on one handle. "Makes light" is decided by the patch (see
 * mapLightChannels in dmx.ts): a fixture's master dimmer if it has one, its
 * emitters if not, every channel of a strip. Pan, tilt and wheels are left
 * alone, so a master never moves a head.
 */
let _allChanges: Array<(pattern: unknown) => unknown> = [];

function all(change: unknown): void {
  if (typeof change !== 'function') {
    throw new Error('all() takes a change for every light, as in all(mul(slider(1))) for a grand master, or all(fast(2)).');
  }
  _allChanges.push(change as (pattern: unknown) => unknown);
}

/** A channel's value as a Strudel pattern a change can be applied to. */
function asStrudelPattern(value: unknown): unknown {
  if (typeof value === 'number') {
    const pure = _strudelCtx.pure as (v: number) => unknown;
    // A raw DMX number reads as its level, so a master halves 200 rather than
    // turning it into a pattern value of 100 that clamps to full.
    return pure(value > 1 ? value / 255 : value);
  }
  const v = value as { fmap?: unknown; queryArc?: (b: number, e: number) => Array<Record<string, unknown>> };
  if (typeof v.fmap === 'function') {
    // A step can carry its level inside an object: .across(), .jux(), .gain()
    // and .echo() all leave one. Strudel does no arithmetic on those, so a
    // master would leave the light at full. The level comes out first.
    return (v.fmap as (fn: (x: unknown) => unknown) => unknown)((x) => (x !== null && typeof x === 'object' ? levelOf(x) ?? x : x));
  }
  // A colour component is a value source rather than a Strudel pattern; wrap
  // it in one so the change has methods to call.
  const kit = _patternKit;
  if (kit === null || typeof v.queryArc !== 'function') return value;
  const source = v.queryArc.bind(v);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new kit.Pattern((state: any) => source(state.span.begin.valueOf(), state.span.end.valueOf())
    .map((h) => new kit.Hap(h.whole, h.part ?? state.span, h.value, h.context)));
}

function applyAllChanges(): void {
  if (_allChanges.length === 0) return;
  const changes = _allChanges;
  mapLightChannels((value) => changes.reduce<unknown>((acc, change) => {
    const made = change(asStrudelPattern(acc));
    if (typeof made !== 'number' && !isQueryable(made)) {
      throw new Error('all(): that change gives no pattern back, which would put every light out. Write it as in all(mul(0.5)).');
    }
    return made;
  }, value) as PatternOrValue);
}

/**
 * Let an error inside a pattern reach the tick.
 *
 * Strudel's queryArc() catches whatever the pattern throws, logs it and
 * answers with no steps, so the light goes dark and nothing says which one or
 * why. The tick has a guard of its own that reports the channel, and every
 * other reader here has one too, so the error is passed on to them.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function installThrowingQuery(proto: any, State: any, TimeSpan: any): void {
  if (typeof State !== 'function' || typeof TimeSpan !== 'function') return;
  const exact = (time: unknown): unknown => (typeof time === 'number' && Number.isFinite(time) ? exactTime(time) : time);
  // A frame asks every channel about the same moment, so its span is made once.
  let last: { begin: unknown; end: unknown; span: unknown } | null = null;
  proto.queryArc = function (this: { query(state: unknown): unknown[] }, begin: number, end: number, controls = {}) {
    if (last === null || last.begin !== begin || last.end !== end) {
      last = { begin, end, span: new TimeSpan(exact(begin), exact(end)) };
    }
    // Strudel's stack() swallows an error in one part and plays the rest. Here
    // the tick reports it against its channel, so it has to come through.
    return this.query(new State(last.span, { propagateExceptions: true, ...controls }));
  };
}

/** Strudel's Pattern and Hap, kept once the engine loads, for asStrudelPattern(). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _patternKit: { Pattern: any; Hap: any } | null = null;

/** Call once (async) before first eval to load @strudel/core waveforms. */
export async function initStrudel(): Promise<void> {
  if (_strudelState === 'ready') return;
  // Enter 'loading' before the first await, not after it. evalCode() reads
  // this synchronously and must see the in-flight state for the whole of it.
  _strudelState = 'loading';
  _strudelError = null;
  try {
    // Dynamic import keeps build working even if Strudel isn't installed yet
    const core = await import('@strudel/core');

    // Strudel's signals are patterns, written bare: sine.slow(4). gobo scenes
    // and docs write them called: sine().slow(4). Both work, so a pattern
    // pasted from Strudel's docs does not fail on its first word ("sine.slow
    // is not a function").
    //
    // So each signal becomes a callable pattern: a function that returns the
    // pattern, whose prototype is the pattern. Calling it gives the pattern;
    // reading anything off it (.slow, .range, .queryArc) reads through to the
    // pattern, so the bare name is usable anywhere a pattern is, including as
    // a channel's value. An arrow function, because a plain function would
    // carry a `prototype` property of its own in front of the pattern's.
    function wrap(exported: unknown): (...args: unknown[]) => PatternLike {
      if (typeof exported === 'function') {
        return exported as (...args: unknown[]) => PatternLike;
      }
      const pattern = exported as PatternLike;
      const signal = (): PatternLike => pattern;
      Object.setPrototypeOf(signal, pattern as object);
      return signal;
    }

    _strudelCtx.sine = wrap(core.sine);
    _strudelCtx.cosine = wrap(core.cosine);
    _strudelCtx.square = wrap(core.square);
    _strudelCtx.saw = wrap(core.saw);
    _strudelCtx.rand = wrap(core.rand);
    _strudelCtx.sequence = core.sequence;
    _strudelCtx.cat = core.cat;
    _strudelCtx.stack = core.stack;

    // ── Named moves ────────────────────────────────────────────────────
    //
    // Four gestures a lighting desk has a button for, each a Strudel
    // expression you would otherwise have to know to write. They are patterns
    // built from the primitives above, so they chain and stack like anything
    // else: `wash.dim(flash().mul(0.7))` and `stack(pulse(8), flash())` both
    // work.
    //
    // flash() relies on a negative floor: a channel clamps below zero, so
    // pushing most of a wave under the line leaves only its tip above, which
    // makes a sharp hit out of a linear ramp.

    /** A slow swell on any channel: one sine wave every `cycles` cycles. */
    _strudelCtx.pulse = (cycles = 4): PatternLike =>
      (core.sine as PatternLike & { slow(n: number): PatternLike }).slow(cycles);

    /** Hard on/off, `per` times a cycle. A software strobe for fixtures that
     *  have no strobe channel of their own. */
    _strudelCtx.strobe = (per = 8): PatternLike =>
      (core.square as PatternLike & { fast(n: number): PatternLike }).fast(per);

    /**
     * Sharp hit, quick decay: the move you make on a kick.
     *
     * `tail` is how much of each beat it stays lit, so 0.3 is a snap and 0.9
     * is nearly a sawtooth. isaw falls 1 to 0 across a cycle, and dropping the
     * floor to 1 - 1/tail puts everything past that fraction below zero.
     */
    _strudelCtx.flash = (per = 1, tail = 0.3): PatternLike => {
      const t = Math.min(1, Math.max(0.01, tail));
      const isaw = _strudelCtx.isaw as (() => PatternLike) | undefined;
      const base = isaw ? isaw() : (core.saw as PatternLike);
      return (base as PatternLike & { fast(n: number): { range(lo: number, hi: number): PatternLike } })
        .fast(per).range(1 - 1 / t, 1);
    };

    /** A candle, a fire or a failing lamp: wanders below full by up to `amount`. */
    _strudelCtx.flicker = (amount = 0.3): PatternLike => {
      const a = Math.min(1, Math.max(0, amount));
      const perlin = _strudelCtx.perlin as (() => PatternLike) | undefined;
      const base = perlin ? perlin() : (core.rand as PatternLike);
      return (base as PatternLike & { range(lo: number, hi: number): PatternLike }).range(1 - a, 1);
    };

    /**
     * An envelope to put over anything, once per cycle.
     *
     * Multiply it onto an effect and the effect gets a shape:
     * `wash.dim(flicker().mul(adsr(0.1, 0.1, 0.7, 0.2)))`. The four numbers are
     * fractions of a cycle for attack, decay and release, with sustain the
     * level held in between, which is how every synth spells it.
     *
     * Built on fmap over a ramp rather than out of range/add arithmetic,
     * because an envelope is piecewise and arithmetic on a single wave cannot
     * be. Falls back to a plain ramp where fmap is missing, so a scene using
     * it still runs.
     */
    _strudelCtx.adsr = (attack = 0.05, decay = 0.1, sustain = 0.7, release = 0.2): PatternLike => {
      const a = Math.max(0, attack);
      const d = Math.max(0, decay);
      const s = Math.min(1, Math.max(0, sustain));
      const r = Math.max(0, release);
      const at = (t: number): number => {
        if (a > 0 && t < a) return t / a;                        // rising
        if (d > 0 && t < a + d) return 1 - (1 - s) * ((t - a) / d); // falling to sustain
        const relStart = 1 - r;
        if (r > 0 && t >= relStart) return s * (1 - (t - relStart) / r); // letting go
        return s;                                                 // holding
      };
      const ramp = core.saw as PatternLike & { fmap?(fn: (v: number) => number): PatternLike };
      if (typeof ramp.fmap === 'function') return ramp.fmap(at);
      console.warn('[gobo] adsr(): this Strudel build has no fmap, falling back to a plain ramp');
      return ramp;
    };

    // The rest of the pattern vocabulary, under the names Strudel gives them.
    //
    // Chain methods (.euclid, .degradeBy, .sometimesBy …) arrive on the
    // Pattern prototype; this list hands the sandbox the top-level functions
    // and the remaining signals from @strudel/core.
    //
    // The names are Strudel's, so a pattern copied out of the Strudel docs
    // runs.
    const passthrough = [
      // signals
      'tri', 'isaw', 'perlin',
      // randomness
      'irand', 'brand', 'brandBy', 'choose', 'wchoose', 'chooseCycles',
      'randcat', 'wrandcat', 'shuffle', 'scramble',
      // structure
      'polymeter', 'polyrhythm', 'pm', 'pr',
      'slowcat', 'fastcat', 'timeCat', 'stepcat', 'run', 'pure', 'silence',
      // choosing between whole patterns with a pattern of indices. This is
      // how a live coder switches between looks: the change is written into
      // the pattern rather than performed on a button, so the document still
      // says everything about what the rig will do.
      //
      // The method forms, mini('<0 1>').pick([verse, chorus]), come from
      // Strudel's register(), which puts them on the Pattern prototype that
      // gobo shares.
      //
      // 'pick' itself is not here: the bare pick() is gobo's colour-wheel
      // picker, and the method .pick() is Strudel's chooser, which is the form
      // Strudel's own docs use.
      'pickmod', 'pickF', 'pickmodF', 'pickOut', 'pickRestart', 'pickReset',
      'pickSqueeze', 'inhabit', 'squeeze',
      // More of Strudel's own vocabulary, so pasted code runs. seq is Strudel's
      // usual spelling of sequence; arrange lays out a set; xfade crossfades
      // two patterns. The bipolar signals run -1..1, which a level channel
      // clamps at 0, and are here for paste rather than for dimmers. mouseX and
      // mouseY follow the pointer across the window, 0..1: an XY pad for a
      // moving head. Names a scene is likely to use for its own variables (n,
      // s, note, ref, time, seed) are left out, because binding one would stop
      // every scene that declares it.
      'seq', 'arrange', 'xfade', 'randrun', 'wchooseCycles', 'keyDown',
      'sine2', 'cosine2', 'saw2', 'square2', 'tri2', 'isaw2', 'rand2', 'itri', 'berlin',
      'mouseX', 'mouseY',
      // Transforms as values, so a conditional takes one without writing a
      // function: .every(4, fast(2)), .chunk(4, mul(0.2)), .off(0.25,
      // mul(0.4)). Strudel curries these: fast(2) with no pattern is the
      // change "twice as fast", waiting for the pattern to apply it to. The
      // ones that take nothing but the pattern (rev, palindrome, brak, press)
      // are passed bare, as in .every(4, rev).
      'fast', 'slow', 'early', 'late', 'rev', 'palindrome', 'iter', 'ply', 'linger',
      'degradeBy', 'segment', 'mul', 'add', 'sub', 'brak', 'press', 'fastGap', 'hurry', 'range',
      // The rest of Strudel's curried changes, so .every(2, struct('x ~'))
      // and .sometimes(chunk(4, rev)) read as they do there. Names a scene is
      // likely to give a look or a light (off, when, layer, mask, echo) are in
      // OPTIONAL_CHANGES, where a scene can still declare them.
      'every', 'sometimes', 'often', 'rarely', 'almostNever', 'almostAlways', 'someCycles',
      'sometimesBy', 'someCyclesBy', 'struct', 'swingBy', 'swing', 'euclid', 'euclidRot',
      'euclidLegato', 'superimpose', 'chunk', 'inside', 'outside', 'firstOf', 'lastOf', 'stut',
      'degrade', 'inv', 'bite', 'ribbon', 'compress',
    ] as const;
    // Signals are exported as Pattern instances; wrap() makes them callable so
    // scene code says tri() the way it says sine(). Everything else is already
    // a function, or is meant to be used bare.
    //
    // silence is left out: Strudel writes it without parens
    // (`wash.red(silence)`), and wrapping it would hand the channel a
    // function, which is a rejected value.
    const signals = new Set([
      'tri', 'isaw', 'perlin',
      'sine2', 'cosine2', 'saw2', 'square2', 'tri2', 'isaw2', 'rand2', 'itri', 'berlin',
      'mouseX', 'mouseY',
    ]);
    for (const name of passthrough) {
      // Each read is guarded on its own, so a missing name costs only that
      // name: reading an absent export off a module namespace can throw rather
      // than give undefined, and an escape from here lands in the outer catch,
      // which marks the whole engine failed and makes evalCode refuse every
      // scene.
      try {
        const exported = (core as Record<string, unknown>)[name];
        if (exported === undefined) continue;
        _strudelCtx[name] = signals.has(name) ? wrap(exported) : exported;
      } catch {
        // This Strudel build does not have it; the rest still load.
      }
    }

    const exportOf = (name: string): unknown => {
      try {
        return (core as Record<string, unknown>)[name];
      } catch {
        return undefined;
      }
    };
    for (const name of OPTIONAL_CHANGES) {
      const exported = exportOf(name);
      _optionalCtx[name] = typeof exported === 'function' ? exported : changeOf(name);
    }
    // Through the method, which is the one that also takes colours.
    const reify = exportOf('reify') as ((v: unknown) => { smooth(): unknown }) | undefined;
    if (reify !== undefined) {
      _optionalCtx.smooth = (pattern: unknown) => reify(pattern).smooth();
    }
    for (const name of [...OPTIONAL_VALUES, ...OPTIONAL_SIGNALS]) {
      const exported = exportOf(name);
      if (exported === undefined) continue;
      // open, close, time and the lengths count in Strudel's fractions, which
      // are not levels until they are numbers.
      _optionalCtx[name] = (OPTIONAL_SIGNALS as readonly string[]).includes(name)
        ? wrap((exported as { fmap(f: (v: unknown) => unknown): unknown }).fmap(Number))
        : exported;
    }

    // Mini-notation lives in a separate @strudel/mini package and is not
    // re-exported from core. Import it so users can write mini('1 - 1 -') as
    // Strudel's docs do. If the mini package is missing, fall back to a thin
    // sequence-based shim covering space-separated tokens, without brackets,
    // repeats or alternation.
    try {
      const miniMod = await import('@strudel/mini');
      const parseMini = withSteps(withPatternErrors(withoutOffsets(miniMod.mini as (...strings: unknown[]) => unknown) as (s: string) => PatternLike));
      _strudelCtx.mini = parseMini;
      // m() is what the editor turns a quoted setter argument into, for its
      // outlines. The source rides along on the pattern, so a wheel slot whose
      // name has a space in it ('light blue') still finds its slot rather than
      // being read as two steps. See resolveSlots in fixtures.ts.
      const rawM = withSteps(withPatternErrors((miniMod.m ?? miniMod.mini) as (src: string, ...rest: unknown[]) => Record<string, unknown>));
      _strudelCtx.m = (src: string, ...rest: unknown[]) => {
        const p = rawM(src, ...rest);
        if (p && typeof p === 'object' && typeof src === 'string') p._goboSource = src;
        return p;
      };
      // Strudel's own switch: a string anywhere Strudel takes a pattern is
      // mini-notation, so .fast('<1 2>') and stack('1 0', '0 1') read the way
      // they do in strudel. Only with the real parser; the shim below is not
      // one Strudel should hand every string to.
      try {
        (core.setStringParser as ((p: unknown) => void) | undefined)?.(parseMini);
      } catch {
        // An older Strudel without the hook: strings stay plain values there.
      }
      // Some read their arguments before Strudel reifies them: arrange calls
      // .fast on each section, polymeter, zip and stepcat count steps, which a plain
      // string has none of, and squeeze calls .fmap. Strings are parsed first,
      // as they would be anywhere else.
      const asPattern = (x: unknown): unknown => (typeof x === 'string' ? parseMini(x) : x);
      for (const [ctx, name] of [
        [_strudelCtx, 'polymeter'], [_strudelCtx, 'pm'], [_strudelCtx, 'polyrhythm'], [_strudelCtx, 'pr'],
        [_optionalCtx, 'zip'], [_optionalCtx, 'smooth'],
        [_optionalCtx, 'stackLeft'], [_optionalCtx, 'stackRight'], [_optionalCtx, 'stackCenter'],
        [_optionalCtx, 'stackCentre'], [_optionalCtx, 'stackRepeat'],
      ] as const) {
        const fn = ctx[name];
        if (typeof fn === 'function') {
          ctx[name] = (...args: unknown[]) => (fn as (...a: unknown[]) => unknown)(...args.map(asPattern));
        }
      }
      const weighted = (s: unknown): unknown =>
        (Array.isArray(s) ? s.map((x, i) => (i === 0 ? x : asPattern(x))) : asPattern(s));
      for (const [ctx, name] of [
        [_strudelCtx, 'arrange'], [_strudelCtx, 'stepcat'], [_strudelCtx, 'timeCat'],
        [_optionalCtx, 'timecat'], [_optionalCtx, 's_cat'],
      ] as const) {
        const fn = ctx[name];
        if (typeof fn === 'function') {
          ctx[name] = (...sections: unknown[]) => (fn as (...a: unknown[]) => unknown)(...sections.map(weighted));
        }
      }
      for (const name of ['chooseWith', 'chooseInWith', 'chooseIn'] as const) {
        const fn = _optionalCtx[name];
        if (typeof fn === 'function') {
          _optionalCtx[name] = (...args: unknown[]) =>
            (fn as (...a: unknown[]) => unknown)(...args.map((x) => (Array.isArray(x) ? x.map(asPattern) : asPattern(x))));
        }
      }
      const squeeze = _strudelCtx.squeeze;
      if (typeof squeeze === 'function') {
        _strudelCtx.squeeze = (chooser: unknown, choices: unknown) => (squeeze as (...a: unknown[]) => unknown)(
          asPattern(chooser),
          Array.isArray(choices) ? choices.map(asPattern) : choices,
        );
      }
    } catch {
      console.warn('[gobo] @strudel/mini unavailable, falling back to sequence()');
      const seq = core.sequence as (...args: unknown[]) => PatternLike;
      const shim = (str: string): PatternLike => {
        const tokens = str.trim().split(/\s+/).map((t) => {
          if (t === '-' || t === '~') return 0;
          const n = Number(t);
          // A token that is not a number passes through as itself, so a
          // colour name still reaches whatever consumes it; mapped to 0, every
          // colour token would be black. Passing a string on is safe: the hook
          // that parses one into a pattern is installed by @strudel/mini, which
          // is not loaded here.
          return Number.isFinite(n) ? n : t;
        });
        return seq(...tokens);
      };
      _strudelCtx.mini = shim;
      _strudelCtx.m = shim;
    }
    // A quoted string anywhere a pattern or a colour is taken reads as
    // mini-notation, as in strudel. See string-patterns.ts.
    setStringPatternParser(_strudelCtx.mini as (s: string) => PatternLike);
    // Sliders as real patterns, read live. See controls.ts.
    // Read in its own guard: a module namespace can throw on an absent export
    // rather than give undefined, and a missing extra must not take the whole
    // engine down with it.
    let signal: ((fn: () => number) => PatternLike) | undefined;
    try {
      signal = core.signal as typeof signal;
    } catch {
      signal = undefined;
    }
    setLiveSource(typeof signal === 'function' ? (read) => (signal as (fn: () => number) => PatternLike)(() => read()) : null);

    // Teach every Strudel Pattern `.flash() / .glow() / .wave()` via a one-time
    // prototype patch. Cheaper than wrapping every pattern in a Proxy, and the
    // methods stay attached through .slow() / .fast() / .add() / etc. chains
    // because those all return the same Pattern class.
    try {
      const sample = typeof core.sine === 'function' ? (core.sine as () => PatternLike)() : core.sine as PatternLike;
      const proto = sample ? Object.getPrototypeOf(sample) : null;
      if (proto && !proto.flash) {
        // Each returns the pattern unchanged, so a decoration never alters
        // what reaches the wire and any number of them can be chained: two
        // calls put two widgets on the line.
        for (const name of PATTERN_VIZ_METHOD_NAMES) {
          const kind = patternVizKindOf(name);
          if (kind === null) continue;
          // The optional argument is a source offset the editor writes in on
          // the way to eval, so a widget can be placed on the line the call
          // was written on rather than by counting call sites. Nothing else
          // passes it, and an absent one is not an error: the UI falls back to
          // counting. See pattern-viz.ts.
          // Strudel's aliases can be handed an options object, which is read
          // as no offset and otherwise ignored.
          proto[name] = function (this: PatternLike, at?: number) {
            registerPatternViz(this, kind, typeof at === 'number' ? at : undefined);
            return this;
          };
        }
      }
      // Stash the prototype for register() (further down) to extend on demand.
      _patternProto = proto;
      // Per-step fades, and Strudel's envelope names reading as light. See
      // envelope.ts.
      if (proto) installFades({ Pattern: core.Pattern, Hap: core.Hap, TimeSpan: core.TimeSpan, Fraction: core.Fraction }, proto);
      if (proto) {
        // That module also exports changes that are not controls, .hurry() and
        // .echo() among them, and those do act on a light.
        const isControl = exportOf('isControlName') as ((name: string) => boolean) | undefined;
        const controls = Object.keys((exportOf('controls') as object | undefined) ?? {});
        installSoundNotes(proto, controls.filter((name) => isControl?.(name) ?? true));
      }
      if (proto) installLog(core.Pattern, proto);
      if (proto) installPalette(proto);
      _patternKit = { Pattern: core.Pattern, Hap: core.Hap };
      _strudelRegister = typeof core.register === 'function' ? core.register : null;
      if (proto) installThrowingQuery(proto, core.State, core.TimeSpan);
      if (proto) {
        installJux(
          proto, core.stack as (...pats: unknown[]) => unknown, core.slowcatPrime as (...pats: unknown[]) => unknown,
        );
        installSmooth(proto, core.Pattern);
      }
    } catch {
      // Strudel's internals changed shape, or sample failed. Audio reactives
      // still get viz methods attached directly.
    }

    _strudelState = 'ready';
    // Hand the waveform factories to fixtures.ts so strip.rainbowChase()
    // can build patterns at eval time without importing Strudel itself.
    setStripEffectWaveforms(
      _strudelCtx.sine as () => unknown,
      _strudelCtx.cosine as () => unknown,
    );
    console.log('[gobo] Strudel core loaded');
  } catch (err) {
    // No fallback waveforms. A hand-rolled stand-in engine looks identical from
    // user code but resolves different values, so a show would run on the wrong
    // patterns with nothing to indicate it. Record the failure instead and let
    // evalCode() refuse to run: an operator who knows the pattern engine is
    // down can reload or fall back to a console. State and message are written
    // together, so a caller can never read 'failed' without a reason or a
    // reason without 'failed'.
    _strudelState = 'failed';
    _strudelError = errorMessage(err);
    console.error(
      `[gobo] pattern engine (@strudel/core) failed to load; evaluation is disabled: ${_strudelError}`,
    );
  }
}

/** True once the Strudel pattern engine is loaded and scenes can be evaluated. */
export function isStrudelReady(): boolean {
  return _strudelState === 'ready';
}

/** Why the pattern engine failed to load, or null if it hasn't failed. */
export function getStrudelError(): string | null {
  return _strudelError;
}

/**
 * The reason evaluation must not run right now, or null to proceed.
 *
 * Refuses while the engine is loading as well as after it has failed.
 * initStrudel() clears the previous error before it awaits the import, so a
 * gate that only looked at the error would let every run during app start, and
 * every retry after a failure, through with an empty context, and the scene
 * would die on "sine is not defined" instead of reporting the engine.
 *
 * 'idle' (initStrudel() never called) proceeds: scenes made of plain numbers
 * are a supported way to drive the DMX layer without a pattern engine. The browser app calls initStrudel()
 * during startup, before a run can be triggered by anything, so 'idle' is not
 * a state it evaluates in.
 */
function strudelRefusal(): string | null {
  if (_strudelState === 'failed') {
    return `pattern engine unavailable; evaluation is disabled (${_strudelError}). Reload the page.`;
  }
  if (_strudelState === 'loading') {
    return 'pattern engine still loading; evaluation is disabled until it is ready.';
  }
  return null;
}

// ─── Bridge config helpers (called from user code) ───────────────────────────
//
// These build a config payload; they do not send it. sendConfig() puts a frame
// on the wire the moment it is called, which would let a scene that throws on a
// later line switch the bridge over permanently: the rolled-back scene is gone,
// but the previous scene's output now goes somewhere else. The sandbox gets
// stand-ins that route through the eval in flight (stageConfig, below), and the
// send happens only after a clean run has committed.

type BridgeConfig = Record<string, unknown>;

function artnetConfig(host = '127.0.0.1', port = 6454): BridgeConfig {
  return { mode: 'artnet', artnet: { host, port } };
}

function sacnConfig(universe = 1, priority = 100, network?: string): BridgeConfig {
  return { mode: 'sacn', sacn: { universe, priority, ...(network === undefined ? {} : { network }) } };
}

function oscConfig(host = '127.0.0.1', port = 9000): BridgeConfig {
  return { mode: 'osc', osc: { host, port } };
}

function mockConfig(): BridgeConfig {
  return { mode: 'mock' };
}

/**
 * Why each bridge output needs a program running on this machine.
 *
 * A scene that calls artnet() in a plain browser with nothing listening runs
 * clean and lights nothing. Otherwise the only sign is the status line
 * reporting some seconds later that the target "is not getting through", which
 * reads as a fault in the rig. So the run that asked for the output says why,
 * and points at the connector.
 *
 * Keyed by the `mode` of the config each helper builds, so a mode with no entry
 * (there is none today) produces no warning rather than a wrong one.
 */
const OUTPUT_NEEDS_CONNECTOR: Record<string, string> = {
  artnet:
    'artnet() sends Art-Net as network packets, and a web page is not allowed to put packets on the network by itself.',
  sacn:
    'sacn() sends sACN as network packets, and a web page is not allowed to put packets on the network by itself.',
  osc:
    'osc() sends OSC as network packets, the same kind Art-Net uses, so it needs the connector too.',
  mock:
    'mock() prints the live channels from inside the connector, so it needs the connector as much as the real outputs do.',
};

/**
 * What to do about it. One shared tail so the four messages stay identical
 * where they say the same thing.
 *
 * Names the app and the connector. Both end in the same place, a bridge on this machine, which is what isConnected()
 * below reports on.
 */
const CONNECTOR_FIX =
  'Nothing is listening on this machine right now. The gobo app for Mac and Windows sends it by itself (gobolive.cc/download). '
  + 'Or run the connector and press ctrl+enter again. For a USB DMX box instead, open the outputs panel from the connection light and pick usb, '
  + 'which needs nothing installed.';

/**
 * The plain-language reason a staged output is reaching nothing, or null when
 * it is arriving (or when the mode does not need the connector).
 *
 * A warning only, so the calls that produce it still succeed. The bridge
 * socket reconnects on a timer, so "not connected at this instant" also
 * describes a connector that is three seconds from being up, and blacking out
 * a scene over that would be worse than the silence it replaces.
 */
function unreachableOutputWarning(config: BridgeConfig): string | null {
  const mode = typeof config.mode === 'string' ? config.mode : null;
  if (mode === null) return null;
  const cause = OUTPUT_NEEDS_CONNECTOR[mode];
  if (cause === undefined) return null;
  if (isConnected()) return null;
  return `${cause} ${CONNECTOR_FIX}`;
}

/**
 * One run's output-changing calls, held until the run is known to have
 * finished. The last call of each kind wins, matching the immediate sends these
 * stand in for, where the last one on the wire is the one that sticks.
 */
interface SideEffectBuffer {
  config: BridgeConfig | null;
  bpm: number | null;
  direct: { host: string; port: number } | null;
  /** The universe usb() asked for, null inside to follow the scene. */
  usb: { universe: number | null } | null;
}

/**
 * The buffer belonging to the eval currently in flight, or null when there is
 * none. stageConfig()/stageBPM() below resolve it at call time.
 *
 * A module-level slot rather than a per-run closure, because the functions a
 * scene calls are not all the running eval's own. register() writes its body
 * onto the shared Pattern prototype, which survives across evals on purpose.
 * That body closes over the sandbox bindings of the eval that defined it, and
 * runs lazily, when a pattern chain is queried: a later scene's eval, or a
 * tick() long after every eval has finished. Bound by closure, such a call
 * would find its defining eval's buffer already settled and apply immediately,
 * outside the running eval's transaction. The new scene's channel defs could
 * then roll back while the tempo and output host its register() body set did
 * not, leaving the rig on the previous scene's defs at the new scene's tempo,
 * pointed at a new host: the state evalCode()'s flush ordering exists to
 * prevent.
 *
 * Resolved through this slot, a call belongs to whichever eval is in flight
 * when it is made, whoever handed out the function.
 *
 * One slot is enough: evalCode() runs user code synchronously, so no second
 * eval and no tick can start while one is in flight.
 */
let _activeBuffer: SideEffectBuffer | null = null;

/**
 * Route a bridge config into the running eval's transaction.
 *
 * With no eval in flight the call applies immediately, deliberately. A call
 * from a timer, or from a register() body that a tick invoked, has no run to be
 * committed or rolled back with, and parking it for whatever eval comes next
 * would fire it at a moment no scene asked for.
 */
function stageConfig(config: BridgeConfig): void {
  const buffer = _activeBuffer;
  if (buffer === null) {
    sendConfig(config);
    return;
  }
  buffer.config = config;
}

/** The address an output call was given, or an error when it is not text. */
function addressOf(host: unknown, call: string, example = '192.168.0.50'): string | undefined {
  if (host === undefined || typeof host === 'string') return host;
  throw new Error(`${call}() takes an address in quotes, as in ${call}('${example}').`);
}

/** Route a tempo change into the running eval's transaction. See stageConfig(). */
function stageBPM(value: number): void {
  const buffer = _activeBuffer;
  if (buffer === null) {
    setBPM(value);
    return;
  }
  // setBPM() ignores non-finite input and keeps the last good tempo. Filter
  // the same values here so a typo on a later line does not become "the last
  // call" and quietly throw away a good setBPM() from an earlier one.
  if (!Number.isFinite(value)) return;
  buffer.bpm = value;
}

/**
 * Sandbox stand-ins for artnet/sacn/osc/mock/setBPM.
 *
 * One shared set for every eval rather than a fresh set per run: they hold no
 * per-run state, since the run is resolved at call time, and a scene can hold
 * on to one past its own eval. Signatures and defaults match the functions
 * they stand in for.
 */
const sandboxOutputBindings: Record<string, unknown> = {
  artnet: (host?: string, port?: number): void => stageConfig(artnetConfig(addressOf(host, 'artnet'), port)),
  sacn: (universe?: number, priority?: number, network?: string): void => {
    if (typeof universe === 'string') {
      throw new Error('sacn() takes a universe number, as in sacn(1), and sends to the whole network. '
        + "One address is artnet('192.168.0.50').");
    }
    stageConfig(sacnConfig(universe, priority, network));
  },
  osc: (host?: string, port?: number): void => stageConfig(oscConfig(addressOf(host, 'osc'), port)),
  mock: (): void => stageConfig(mockConfig()),
  td: (host?: string, port?: number): void => stageDirect(addressOf(host, 'td', 'localhost'), port),
  usb: (universe?: number): void => requireUsb(universe),
  // A quoted tempo, setBPM('140'), is read as the number it spells rather than
  // dropped with the non-finite values stageBPM() filters out.
  setBPM: (value: unknown): void => stageBPM(tempoOf(value, 'setBPM(124)')),
};

/**
 * The number a tempo call was given, or an error naming the form it takes.
 *
 * A pattern of tempos, setcpm('<30 60>'), works in Strudel. The tempo here is
 * the clock the whole rig runs on, so it is one number at a time.
 */
function tempoOf(value: unknown, example: string): number {
  if (typeof value === 'number') return value;
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (Number.isFinite(n)) return n;
  throw new Error(`${example.replace(/\(.*/, '()')} takes one number, as in ${example}. A pattern of tempos is not something it can follow.`);
}

const setcps = (cps: unknown): void => stageBPM(tempoOf(cps, 'setcps(0.5)') * 4 * 60);
const setcpm = (cpm: unknown): void => stageBPM(tempoOf(cpm, 'setcpm(30)') * 4);

/**
 * Direct output to a WebSocket receiver, usually TouchDesigner.
 *
 * Unlike the other output calls this one does not go through the bridge: the
 * page opens the socket itself. The scene's frames land in TD, and TD puts
 * Art-Net on the wire, so the hosted build drives a rig with no gobo process
 * running. Connecting is a side effect like any other, so it is held with the
 * eval and only opened once the run commits.
 */
function stageDirect(host = 'localhost', port = 9980): void {
  // Refuse a host the browser will not allow here, at call time, rather than
  // leaving it to applyDirect() at flush time. The flush runs from evalCode()'s
  // finally, after the scene has been committed, so a throw there leaves
  // evalCode by exception instead of returning a failed result: the caller gets
  // no error to show and the half-configured scene is already live. Checked
  // here it is an ordinary scene error, rolled back with everything else.
  if (isBlockedAsMixedContent(host)) throw new Error(mixedContentMessage(host));
  const buffer = _activeBuffer;
  if (buffer === null) {
    applyDirect(host, port);
    return;
  }
  buffer.direct = { host, port };
}

/**
 * Select an already-connected USB DMX interface as the output.
 *
 * Choosing the device needs a user gesture, which scene code is not, so the UI
 * owns connecting and this call only asserts that it happened. Failing here is
 * clearer than a scene that looks like it runs while nothing is driven.
 */
function requireUsb(universe?: number): void {
  // Checked before the connection, so a scene naming an impossible universe is
  // told which mistake it made rather than being sent to plug something in.
  if (universe !== undefined) {
    if (!Number.isInteger(universe) || universe < 0) {
      throw new Error(`usb(${String(universe)}): a universe is a whole number from 0 up. Leave it out to send whichever universe the scene drives.`);
    }
  }
  if (isUsbConnected()) {
    // Every run states the output again, so leaving the argument out is what
    // lets a scene go back to following itself.
    if (_activeBuffer === null) applyUsb(universe ?? null);
    else _activeBuffer.usb = { universe: universe ?? null };
    return;
  }
  if (!isUsbDmxSupported()) {
    throw new Error('usb() needs WebSerial, which Chrome and Edge have but Firefox and Safari do not.');
  }
  throw new Error('No USB DMX interface connected. Open the outputs panel from the connection light, choose usb and pick the interface, then run again.');
}

/**
 * Chrome allows ws:// to localhost from an https page but blocks every other
 * host. The message says so; otherwise the socket never opens and it looks as
 * if the receiver is down, which restarting TouchDesigner will not fix.
 */
function mixedContentMessage(host: string): string {
  return (
    `td('${host}') is blocked: this page is served over https, and browsers only allow an insecure ` +
    `WebSocket to localhost. Run TouchDesigner on this machine and use td('localhost'), or serve gobo over http.`
  );
}

function applyDirect(host: string, port: number): void {
  // Also checked in stageDirect(), which is where a scene's call lands. This
  // one covers the path with no eval in flight, where there is no staging step
  // to have caught it.
  if (isBlockedAsMixedContent(host)) throw new Error(mixedContentMessage(host));
  connectDirect(host, port);
}

function applyUsb(universe: number | null): void {
  setUsbUniverse(universe);
  _usbNamed = true;
}

let _usbNamed = false;

let _outputNamed = false;

/** Whether the scene on the rig names an output, or uses the one it was left. */
export function isOutputNamed(): boolean {
  return _outputNamed;
}

/**
 * Whether the scene's output is usb(), as opposed to a box that is only
 * plugged in. Tells the status line whether an unplugged interface matters.
 */
export function isUsbNamed(): boolean {
  return _usbNamed;
}

/** The tempo the last run asked for. See setSceneTempo(). */
let _sceneBpm: number | null = null;

/** Another scene is in the editor, so the tempo it asks for is new. */
export function forgetSceneTempo(): void {
  _sceneBpm = null;
}

/**
 * Set the tempo a run asks for, if it is not the one the last run asked for.
 *
 * A tempo tapped or typed at the top belongs to the music in the room, and the
 * number in the code is only where the scene started. Every ctrl+enter and
 * every change of look runs the scene again, so taking the number each time
 * threw the tap away at the next edit. The same rule as slider(): the code
 * wins when the number written there changes.
 */
function setSceneTempo(bpm: number): void {
  const same = bpm === _sceneBpm;
  _sceneBpm = bpm;
  if (!same) setBPM(bpm);
}

/** Apply a run's buffered calls. Call after the staged defs are committed. */
function flushSideEffects(buffer: SideEffectBuffer): void {
  _outputNamed = buffer.config !== null || buffer.direct !== null || buffer.usb !== null;
  // Outputs the last scene used and this one does not are darkened and let go,
  // so changing the output line moves the show instead of leaving the old rig
  // on its last look. A run that names no output keeps the ones it has.
  if (buffer.config !== null || buffer.direct !== null || buffer.usb !== null) {
    if (buffer.config === null) releaseConnector();
    if (buffer.direct === null) disconnectDirect();
    if (buffer.usb === null) _usbNamed = false;
  }
  if (buffer.config !== null) sendConfig(buffer.config);
  if (buffer.bpm !== null) setSceneTempo(buffer.bpm);
  if (buffer.direct !== null) applyDirect(buffer.direct.host, buffer.direct.port);
  if (buffer.usb !== null) applyUsb(buffer.usb.universe);
}

/**
 * Two scene universes that sacn() puts on one wire universe, or null.
 *
 * sACN numbers universes from 1 and a scene from 0, so the connector sends
 * scene universe 0 on the base sacn() names, 1 unless told otherwise. A second
 * universe patched on that same number shares the wire with it, and the two
 * overwrite each other every frame, which on a rig is a flicker.
 */
function sacnCollisionNote(): string | null {
  const config = getOutputConfig()?.config as { mode?: string; sacn?: { universe?: number } } | undefined;
  if (config?.mode !== 'sacn') return null;
  // The connector reads a base it cannot use as 1.
  const asked = config.sacn?.universe ?? 1;
  const base = Number.isInteger(asked) && asked >= 1 && asked <= 63999 ? asked : 1;
  const used = getActiveUniverses();
  if (!used.includes(0) || !used.includes(base)) return null;
  let free = base + 1;
  while (used.includes(free)) free++;
  return `universes 0 and ${base} both go out as sACN universe ${base} and overwrite each other. `
    + `Move what is on universe ${base} to ${free}, as in uni(${free}, …) or fixture(1, '…', ${free}).`;
}

// ─── register: extend Pattern with a custom chain method ───────────────────
// Mirrors Strudel's `register(name, fn)`: `fn` takes a pattern and returns a
// transformed one. After registration the name is callable as a method on
// any pattern, surviving .slow()/.fast()/.add() chains since those all
// return the same Pattern class.
//
//   register('punch', range(-4, 1))
//   spot.white('1 - - -'.punch())
//
// With arguments, as Strudel writes it, the pattern comes last:
//
//   register('dip', (amount, pat) => pat.mul(amount))
//   spot.white('1 0'.dip(0.5))
//
// Idempotent: re-registering overwrites the previous body so re-evaluating
// a scene with edited register() bodies picks up the new code. Names persist
// across evals (we can't tell which were "removed" without diffing the doc),
// which matches Strudel's behaviour.
//
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function register(name: string | string[], fn: (...args: any[]) => any): unknown {
  // Strudel's own register() takes the arguments, patterned ones included, and
  // hands back the change, so .every(2, dip(0.5)) works. A change made by
  // another call, mul(0.5), is itself a function of the pattern alone.
  for (const n of [name].flat()) keepRegistered(n);
  const strudels = _strudelRegister;
  if (strudels !== null && typeof fn === 'function' && fn.length > 1) {
    const made = strudels(name, fn);
    for (const n of [name].flat()) _registered.set(n, Array.isArray(name) ? (made as Record<string, unknown>)[n] : made);
    return made;
  }
  if (Array.isArray(name)) {
    for (const n of name) register(n, fn);
    return fn;
  }
  if (typeof name === 'string') _registered.set(name, fn);
  if (_patternProto && typeof name === 'string' && name.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias, @typescript-eslint/no-explicit-any
    _patternProto[name] = function (this: any): any {
      return fn(this);
    };
  } else if (!_patternProto) {
    // Strudel hasn't initialised yet. Surface a hint rather than silently
    // swallowing the registration.
    console.warn(`[gobo] register("${name}") called before Strudel loaded; await initStrudel() first`);
  }
  return fn;
}

/** What register() replaced in the run under way, to put back if it fails. */
let _replacedNames: Array<() => void> = [];

function keepRegistered(name: unknown): void {
  if (typeof name !== 'string') return;
  const proto = _patternProto as Record<string, unknown> | null;
  // Strudel keeps a second method, with an underscore, for plain arguments.
  for (const method of [name, `_${name}`]) {
    if (proto === null || !Object.hasOwn(proto, method)) continue;
    const was = proto[method];
    _replacedNames.push(() => { proto[method] = was; });
  }
  if (_registered.has(name)) {
    const was = _registered.get(name);
    _replacedNames.push(() => { _registered.set(name, was); });
  }
}

/**
 * Start noting what register() replaces, and hand back the way to undo it.
 *
 * The scene still playing calls these methods by name as its patterns are read
 * ('1 0'.sometimes(dip)), so a failed run that left its own body behind would
 * change the light. A name the failed run added stays: nothing playing uses it.
 */
function holdRegistered(): () => void {
  _replacedNames = [];
  return () => { for (const undo of _replacedNames.reverse()) undo(); };
}

/** Strudel's register(), once it has loaded. */
let _strudelRegister: ((name: string | string[], fn: unknown) => unknown) | null = null;

/** The change behind each registered name, for a scene that uses it as a value. */
const _registered = new Map<string, unknown>();

export interface EvalResult {
  success: boolean;
  error?: string;
  /** The scene could not be read, so none of it ran. */
  unread?: boolean;
  /**
   * Set on a run that succeeded but whose output is reaching nothing, with the
   * reason and the fix in plain language. Separate from `error` because the
   * scene did run: the patterns are live, the visualizer moves, and only the
   * wire is silent.
   */
  warning?: string;
}

/**
 * Names a scene cannot bind, because the sandbox already binds them.
 *
 * JavaScript reports this as "Identifier 'red' has already been declared",
 * which says nothing about where the other declaration is or why it is
 * unmovable. It matters most for colours: `red`, `green`, `blue` and `white`
 * are plausible names for a scene's own variables, where `sine` and `fixture`
 * are not.
 */
export function reservedNameHint(message: string, reserved: Iterable<string>): string {
  const m = /Identifier '([^']+)' has already been declared/.exec(message);
  if (!m) return message;
  const name = m[1];
  const names = new Set(reserved);
  if (!names.has(name)) return message;
  // JavaScript's message has no full stop, so one is added rather than running
  // the two sentences together.
  //
  // The message suggests a rename and leads with what the name already is:
  // "strobe" reads as a clash out of nowhere until you know gobo has a
  // strobe() of its own.
  //
  // Two suffixes, because a scene uses a colliding name for one of two things,
  // a light called strobe or a look called strobe, and neither suggestion fits
  // both.
  const Title = `${name[0].toUpperCase()}${name.slice(1)}`;
  // A colour is a value rather than something to call, so the advice above
  // would send someone to write red(…), which fails in its own way.
  if (name in COLORS) {
    return (
      `${message.replace(/\s*$/, '')}. "${name}" is already one of gobo's colours `
      + `(wash.color(${name}) works in any scene), so this scene cannot declare it as well. `
      + `Pick another name: my${Title}, or ${name}Level for a slider.`
    );
  }
  return (
    `${message.replace(/\s*$/, '')}. "${name}" is already one of gobo's own (you can call `
    + `${name}(…) in any scene), so this scene cannot declare it as well. Pick another name: `
    + `my${Title} for a light, or ${name}Look for a look, as in ${name}Look: { … }.`
  );
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Where user code starts inside the function the sandbox compiles.
 *
 * A stack frame from a scene reports its position in the compiled function,
 * not in the document: the parameter list and the "use strict" prologue sit
 * above line 1 of the scene. The size of that preamble is an engine detail
 * and not something to hardcode, so it is measured once by compiling a probe
 * that throws from a line we already know.
 *
 * null means the measurement did not work, in which case no line is reported
 * at all. A wrong line number in a thousand-line performance file is worse
 * than none: it sends you to the wrong look.
 */
let _lineOffset: number | null | undefined;

/**
 * The 1-based line a stack frame points at, or null if none can be read.
 *
 * Both patterns are anchored on the marker an engine uses for code that came
 * from new Function, and nothing looser. A general "url:line:col" would also
 * match the URL of the module that did the compiling: under Vite that is a
 * path containing "@fs/", which reads as a Firefox frame and gives the line
 * number of this file instead of the scene's. A wrong line is worse than none.
 */
function frameLine(stack: string | undefined): number | null {
  if (!stack) return null;
  // V8 (Chrome, Edge, Node): "at eval (…, <anonymous>:LINE:COL)".
  const v8 = /<anonymous>:(\d+):(\d+)/.exec(stack);
  if (v8) return Number(v8[1]);
  // Firefox: "anonymous@http://host/ line 12 > Function:LINE:COL".
  const gecko = /> Function:(\d+):(\d+)/.exec(stack);
  if (gecko) return Number(gecko[1]);
  // Anything else reports no line rather than a guessed one.
  return null;
}

function lineOffset(): number | null {
  if (_lineOffset !== undefined) return _lineOffset;
  _lineOffset = null;
  try {
    // Compiled the way a scene is, with the same "use strict" prologue in
    // front of the same kind of body, so the probe measures the mechanism
    // itself. The throw stands where line 1 of a scene
    // stands, so the frame it reports minus 1 is everything above line 1.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    (new Function('"use strict";\nthrow new Error("probe");'))();
  } catch (err) {
    const at = frameLine(err instanceof Error ? err.stack : undefined);
    if (at !== null && at >= 1) _lineOffset = at - 1;
  }
  return _lineOffset;
}

/**
 * The scene line a thrown error came from, or null.
 *
 * Only the first frame is read, and only when it falls inside the document.
 * An error thrown from inside the engine, or from a callback the engine calls
 * later, has a first frame that is not the scene at all, and pointing at a
 * line the user did not write is the failure this is guarding against.
 */
function sceneLine(err: unknown, code: string, below = 0): number | null {
  if (!(err instanceof Error)) return null;
  const off = lineOffset();
  if (off === null) return null;
  const at = frameLine(err.stack);
  if (at === null) return null;
  const line = at - off - below;
  const lines = code.split('\n').length;
  return line >= 1 && line <= lines ? line : null;
}

/** Dimmers this run raised because a colour implied it. Reported, never silent. */
let _implied: string[] = [];
/** Emitters raised because a master was driven and nothing under it was. */
let _impliedColour: string[] = [];
/** Shutters this run opened because the light behind them was lit. */
let _opened: string[] = [];

/** Things cue() noticed during this run, to report as warnings rather than errors. */
let _cueNotes: string[] = [];

/**
 * Strudel's controls that shape sound and have nothing to act on in a light.
 * Pasted onto a pattern they are accepted and change nothing, so a run that
 * uses one says so in its status line. These are the common ones; Strudel's own
 * list of several hundred is added to them when it loads.
 */
const SOUND_CONTROLS = [
  's', 'sound', 'n', 'note', 'bank', 'lpf', 'cutoff', 'lpq', 'resonance', 'hpf', 'hcutoff', 'hpq',
  'bpf', 'bandf', 'bpq', 'vowel', 'room', 'roomsize', 'size', 'delay', 'delaytime', 'delayfeedback',
  'dry', 'crush', 'coarse', 'shape', 'distort', 'orbit', 'phaser', 'tremolo', 'vib', 'fm', 'squiz',
  'postgain', 'detune', 'chop', 'striate', 'slice', 'splice', 'loopAt', 'loopat', 'fit', 'scrub',
] as const;

/** The controls among Strudel's that a light does answer to, short names included. */
const LIGHT_CONTROLS = new Set([
  'gain', 'velocity', 'vel', 'pan', 'clip', 'legato', 'color', 'colour', 'adsr',
  'attack', 'att', 'decay', 'dec', 'sustain', 'sus', 'release', 'rel',
]);

/** Every sound method there is, filled in from Strudel's own list once it loads. */
const _soundNames = new Set<string>();

/** Names in a sentence: "a", "a and b", "a, b and c". */
function listOf(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The sound controls this run called, for its status line. */
let _soundNotes = new Set<string>();

function installSoundNotes(proto: Record<string, unknown>, controls: Iterable<string>): void {
  for (const name of new Set([...SOUND_CONTROLS, ...controls])) {
    const own = proto[name];
    if (typeof own !== 'function' || LIGHT_CONTROLS.has(name)) continue;
    _soundNames.add(name);
    proto[name] = function (this: unknown, ...args: unknown[]) {
      _soundNotes.add(name);
      return (own as (...a: unknown[]) => unknown).apply(this, args);
    };
  }
}

/**
 * Strudel's .log(): each step's value in the log as it starts, once per step
 * however many channels read the pattern. The pattern itself passes through.
 */
function installLog(Pattern: new (query: (state: unknown) => unknown[]) => unknown, proto: Record<string, unknown>): void {
  const show = (v: unknown): string => {
    if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
    if (typeof v === 'string') return v;
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  };
  proto.log = function (this: { query(state: unknown): unknown[] }) {
    const src = this;
    let last = -Infinity;
    return new Pattern((state: unknown) => {
      const haps = src.query(state) as Array<{ whole?: { begin: { valueOf(): number }; end: { valueOf(): number } }; value: unknown }>;
      const t = (state as { span: { begin: { valueOf(): number } } }).span.begin.valueOf();
      for (const hap of haps) {
        if (!hap.whole) continue;
        const begin = hap.whole.begin.valueOf();
        // The step that is on now and has not been logged: a wide query (an
        // inline picture drawing the bar) sees steps ahead and logs none.
        if (begin > last && begin <= t + 1e-3 && t < hap.whole.end.valueOf()) {
          last = begin;
          console.log(`[gobo] ${show(hap.value)}`);
        }
      }
      return haps;
    });
  };
  // Strudel's print() puts the same thing in the same place.
  proto.print = proto.log;
  proto._print = proto.log;
}
/** The looks this scene mutes, which a cue pattern may name on purpose. */
let _mutedLooks = new Set<string>();

/**
 * Offer a set of looks and run whichever one is selected.
 *
 *   verse: { wash.color(blue) }
 *   chorus: { wash.color(red); bar.chase(white) }
 *   cue(verse, chorus)
 *
 * Each look is named after its block, so the label on the button and the name
 * in the code cannot drift apart. The object form, cue({ verse, chorus }),
 * works too, and can give a look an explicit name when it reads better as
 * something else: `cue({ 'big hit': chorus })`.
 *
 * It calls the selected look rather than returning it, so a scene has one
 * line that means "run whichever look is up"; handing back a function to be
 * invoked separately would add a second half to forget.
 *
 * With a selector after the looks, the choice is written instead of pressed:
 *
 *   cue(verse, chorus, '<verse chorus chorus verse>')
 *   cue(verse, chorus, slider('which', 0, 1, { step: 1 }))
 *
 * That form reads the selector at query time, so the look changes without the
 * document being evaluated again, and the cue is part of the pattern instead
 * of something performed. The chips, the number keys and a MIDI program change
 * still work without it.
 *
 * Returns the name it ran, for a console.log during a rehearsal.
 */
function cue(...args: unknown[]): string | null {
  const [given, selector] = cueArgs(args);
  if (isQueryable(given)) {
    throw new Error(
      'cue(): the looks come first, then the pattern that chooses between them by name, as in '
      + "cue(verse, chorus, '<verse chorus>'). cat(verse, chorus) is written as that quoted pattern.",
    );
  }
  if (given === null || typeof given !== 'object' || Array.isArray(given)) {
    throw new Error(
      'cue(): give it the looks to choose between, as in cue(verse, chorus), where each is a block '
      + 'with a name: verse: { wash.color(blue) }.',
    );
  }
  const looks = given as Record<string, unknown>;
  const names = Object.keys(looks);
  if (names.length === 0) {
    throw new Error('cue(): needs at least one look, as in cue(verse, chorus).');
  }
  for (const name of names) {
    if (typeof looks[name] !== 'function') {
      throw new Error(
        `cue(): "${name}" is not a look. A look is a block with a name, as in `
        + `${name}: { wash.color(blue) }.`,
      );
    }
  }
  registerCues(names, selector !== undefined);
  // A quoted selector is mini-notation, as a string is everywhere else,
  // unless it is the name of one of the looks.
  let chooser = selector;
  if (typeof chooser === 'string' && !(chooser in looks)) chooser = stringPattern(chooser, 'cue()') ?? chooser;
  if (isQueryable(chooser)) {
    // A name the looks do not have picks nothing, and the rig goes dark on
    // those steps. A muted look is the one case that is meant; anything else
    // is usually a typo, so it is said.
    const unknown = new Set<string>();
    try {
      for (const hap of chooser.queryArc(0, 8)) {
        const v = (hap as { value: unknown }).value;
        if (typeof v === 'string' && !(v in looks) && !_mutedLooks.has(v)) unknown.add(v);
      }
    } catch {
      // A selector that throws is the tick's to report.
    }
    if (unknown.size > 0) {
      _cueNotes.push(
        `cue(): ${[...unknown].map((n) => `"${n}"`).join(', ')} ${unknown.size === 1 ? 'is not one of the looks' : 'are not looks'} `
        + `given to it (${names.join(', ')}), so the rig is dark there.`,
      );
    }
  }
  if (chooser !== undefined) return cueBySelector(looks, names, chooser);
  const selected = getSelectedCue();
  if (selected === null) return null;
  (looks[selected] as () => void)();
  return selected;
}

/**
 * cue()'s arguments as looks and a selector, in either spelling.
 *
 * cue(verse, chorus) passes the looks themselves, named by the blocks that
 * made them (looks.ts); a selector, if there is one, comes after them. The
 * object form, cue({ verse, chorus }, selector), works too. A signal is a
 * callable pattern (sine), so a function that is also a pattern is the
 * selector, not a look.
 */
function cueArgs(given: unknown[]): [unknown, unknown] {
  // A muted look (_chorus: { … }) is declared as null: left out, not an error.
  const args = given.filter((a) => a !== null);
  const isLook = (v: unknown): v is (() => void) =>
    typeof v === 'function' && typeof (v as { queryArc?: unknown }).queryArc !== 'function';
  if (!isLook(args[0])) return [args[0], args[1]];
  const looks: Record<string, unknown> = {};
  let k = 0;
  for (; k < args.length && isLook(args[k]); k++) {
    const look = args[k] as () => void;
    const name = look.name;
    if (!name) {
      throw new Error('cue(): a look needs a name. Write it as a block, verse: { wash.color(blue) }, and pass verse.');
    }
    if (name in looks) throw new Error(`cue(): "${name}" is given twice.`);
    looks[name] = look;
  }
  if (args.length > k + 1) {
    throw new Error('cue(): the looks come first and the one thing after them is what chooses, as in cue(verse, chorus, \'<verse chorus>\').');
  }
  return [looks, args[k]];
}

/**
 * What a capture hands back, per channel.
 *
 * Described here rather than imported: dmx.ts keeps its channel definition
 * private, and fixtures.ts exports a ChannelDef that means something else, a
 * channel in a fixture's layout rather than one write to the rig. Only the
 * three fields this needs are named.
 */
interface CapturedChannel {
  universe: number;
  channel: number;
  value: unknown;
}

/**
 * cue() with the choice written into the scene rather than pressed.
 *
 * Every look is run into a capture of its own, and then one value is written
 * per channel any of them drives. That value reads the selector when the frame
 * asks for it and resolves whichever look it names, so the switch is a pattern
 * like any other. `cue(looks, mini('<verse chorus>'))` alternates per cycle,
 * `cue(looks, slider('which'))` puts it under a fader, and neither re-runs the
 * document.
 *
 * What reaches the staging map is ordinary channel values. The merge happens
 * here, before anything is staged, so the engine never sees a partial picture
 * and the commit, the rollback and hush() work unchanged.
 *
 * A channel a look does not drive goes back to what the scene around the looks
 * set it to, or to zero, so switching replaces one look with the next instead
 * of layering them, the same as pressing its button.
 */
function cueBySelector(
  looks: Record<string, unknown>,
  names: string[],
  selector: unknown,
): string | null {
  const captured: Array<Map<string, CapturedChannel>> = [];
  for (const name of names) {
    beginCapture();
    try {
      (looks[name] as () => void)();
      // Inside the capture, so each look gets the brightness it would have if
      // its button were pressed. Worked out over the merged looks instead, one
      // look setting a dimmer would leave it at zero in all the others.
      _impliedColour.push(...raiseDimmedPixels());
      _implied.push(...raiseImpliedDimmers());
      _impliedColour.push(...raiseImpliedEmitters());
      _opened.push(...openImpliedShutters());
      centreUnaimedHeads();
    } catch (err) {
      // The redirect must not outlive the look that threw, or every later
      // write in the run lands in a map nobody reads and the scene commits
      // empty. The error still propagates and rolls the whole run back.
      abortCapture();
      throw err;
    }
    captured.push(endCapture());
  }

  // One entry per channel any look drives. A look that leaves a channel alone
  // contributes nothing to it, and reads as what the scene set around the looks
  // when it is the one selected.
  const channels = new Map<string, { universe: number; channel: number }>();
  for (const map of captured) {
    for (const [k, def] of map) channels.set(k, { universe: def.universe, channel: def.channel });
  }

  for (const [k, where] of channels) {
    const around = valueSoFar(where.universe, where.channel);
    const perLook = captured.map((map) => (map.has(k) ? map.get(k)!.value : around));
    // Nothing is lost here, so it is not a channel set twice.
    withoutOverwriteNotice(() => uni(where.universe, where.channel, {
      queryArc(begin: number, end: number) {
        const pick = selectedIndex(selector, names, begin, end);
        const value = pick === null ? undefined : perLook[pick];
        if (value === undefined) return [{ value: unsetLevel(where.universe) }];
        // A pattern's own haps are passed straight through, so anything
        // riding on them (the source locations the editor outlines, a gain
        // from a Strudel control object) survives the choice.
        if (isQueryable(value)) return value.queryArc(begin, end);
        return [{ value }];
      },
    }));
  }

  // No single name to report: the scene is choosing, and what it chooses
  // changes between one frame and the next. The bar asks as it goes.
  setPlayingLook((cycle) => {
    try {
      return names[selectedIndex(selector, names, cycle, cycle) ?? -1] ?? null;
    } catch {
      return null;   // the channels report a selector that throws
    }
  });
  return null;
}

/** Whether a captured value is a pattern to be queried rather than a number. */
function isQueryable(value: unknown): value is PatternLike {
  // A bare signal (sine) is a function that is also a pattern, so the type of
  // the value is not the test: having queryArc is.
  return (typeof value === 'object' || typeof value === 'function') && value !== null
    && typeof (value as PatternLike).queryArc === 'function';
}

/**
 * Which look a selector names for this instant, or null for none.
 *
 * Accepts what a scene would reach for: a pattern of indices, a pattern of
 * names, a live control, or a bare number or name. An index is wrapped rather
 * than clamped so a counter keeps cycling, and a name that matches nothing
 * selects nothing: that channel reads zero rather than guessing at a look.
 */
function selectedIndex(selector: unknown, names: string[], begin: number, end: number): number | null {
  let raw: unknown = selector;
  if (isQueryable(selector)) {
    // Every channel a look drives asks which look is up; the answer is read
    // once per frame and shared.
    const haps = queryOnce(selector, begin, end);
    if (!haps || haps.length === 0) return null;
    raw = haps[haps.length - 1]?.value;
  }
  // A Strudel control object carries its value under a key rather than bare.
  if (typeof raw === 'object' && raw !== null && 'value' in (raw as Record<string, unknown>)) {
    raw = (raw as Record<string, unknown>).value;
  }
  if (typeof raw === 'string') {
    const at = names.indexOf(raw);
    return at === -1 ? null : at;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Always an index, never a fader position scaled across the set. Telling
    // the two apart by whether the number is whole cannot work: a fader at the
    // top reads 1.0, which as an index picks the second look instead of the
    // last. A fader that should sweep the set says so with
    // slider('look', 0, 2, { step: 1 }).
    const index = Math.floor(raw);
    return ((index % names.length) + names.length) % names.length;
  }
  return null;
}

/** How many collided channels to name before saying "and N more". */
const OVERWRITE_NAMES = 4;

/**
 * What to say about channels the run set more than once, or null.
 *
 * Named by the light patched over them where there is one, because "wash" is
 * what the operator is looking at and "universe 1 channel 3" is what they
 * would have to work out. A light appears once however many of its channels
 * collided: the answer is the same for all of them and a list of eight
 * channels from one fixture buries it.
 */
function overwrittenNote(): string | null {
  const hits = getOverwrittenChannels();
  if (hits.length === 0) return null;
  const seen: string[] = [];
  for (const hit of hits) {
    const patch = patchAt(hit.universe, hit.channel);
    // The address goes in either way: the label is the constructor as written,
    // so two strips are both "rgbStrip()", and the address is both what tells
    // them apart and what the operator can find on the rig.
    const named = patch === null
      ? `universe ${hit.universe} channel ${hit.channel}`
      : `${patch.label} at ${patch.start}`;
    if (!seen.includes(named)) seen.push(named);
  }
  const shown = seen.slice(0, OVERWRITE_NAMES).join(', ');
  const rest = seen.length > OVERWRITE_NAMES ? ` and ${seen.length - OVERWRITE_NAMES} more` : '';
  return (
    `set more than once: ${shown}${rest}. The last call wins: two values on one channel `
    + 'are not mixed, so an earlier look is replaced rather than added to. '
    + 'Combine them in one call if you meant both.'
  );
}

/**
 * Light-makers. Calling a method on one of these is a missing pair of
 * brackets: the name is the factory, and the light is what it returns.
 */
const FACTORY_NAMES = new Set([
  'screen', 'fixture', 'rgbStrip', 'rgbwStrip', 'monoStrip', 'group',
]);

/**
 * Methods a scene reaches for on a light that no light has.
 *
 * Each one is a mistake scenes make. `.white()` is one of the first words
 * anyone tries on a colour strip, and a strip has no white emitter: white is
 * the three together.
 *
 * LIGHT stands for the name the scene called it on.
 */
const METHOD_HINTS: Record<string, string> = {
  dim: ".dim() is the brightness of a light, so it goes on the light itself, ahead of a chase: strip.dim(0.5).chase(red).",
  each: '.each() belongs to a group or a strip, and runs a pattern along it. group(LIGHT).each(0.5) puts a level on one light.',
  brightness: 'brightness is spelled .dim(), as in LIGHT.dim(0.5).',
  blink: "on and off is a pattern: LIGHT.dim('1 0 1 0').",
  intensity: 'intensity is spelled .dim(), as in LIGHT.dim(0.5).',
  level: 'a level is .dim(), as in LIGHT.dim(0.5).',
  white:
    '.white() drives a dedicated white emitter, which an rgb strip does not have. '
    + '.mono(v) is white on one: all three emitters at the same level.',
  scale: "a light has no notes to put in a key. .palette([amber, orange, red]) is the lighting form: the numbers in a pattern pick colours from it, as in '0 1 2'.palette(warm).",
  fade: 'there is no .fade(): .fadeIn(beats) brings each step up, .fadeOut(beats) lets it glow after it ends, and a slow swell is a pattern, as in .dim(sine.slow(4)).',
  reverse: "a pattern runs backwards with .rev(), as in '1 0 0'.rev().",
  on: '.full() turns a light on at full, and .dim(1) sets its dimmer.',
  blackout: '.off() turns one light off, and hush() stops every light.',
  gain: 'on a light the level is .dim(). On a pattern it is .gain() or .mul().',
  velocity: 'on a light the level is .dim(). On a pattern it is .velocity() or .mul().',
  hue: 'hue() is a colour, so it goes in .color(): LIGHT.color(hue(saw.slow(8))) goes round the colour wheel once in eight bars.',
  rainbow: 'LIGHT.color(hue(saw.slow(8))) goes round the colour wheel, and on a strip .rainbowChase() sends it along the pixels.',
  rgb: 'the three numbers go straight in .color(), as in LIGHT.color(1, 0, 0.5).',
  move: 'a moving head is aimed with .pan() and .tilt(), each from 0 to 1.',
  position: 'a moving head is aimed with .pan() and .tilt(), each from 0 to 1.',
  aim: 'a moving head is aimed with .pan() and .tilt(), each from 0 to 1.',
  play: 'a scene has no .play(). Ctrl+Enter runs it and Ctrl+. stops it.',
  // Strudel names that describe music. The lighting word is offered instead
  // of an alias, so the code a scene keeps says what it does to light.
  pianoroll: "a lighting channel has levels, not notes, so gobo calls this .roll(): the level drawn across the cycle, beside the line.",
  _pianoroll: "a lighting channel has levels, not notes, so gobo calls this .roll(): the level drawn across the cycle, beside the line.",
  _pitchwheel: 'a lighting channel has no pitch. .spiral() draws the level around the cycle, which is the closest picture.',
};

/**
 * Strudel's names for sound, which a scene pasted from its docs starts with and
 * which have no meaning for a light. Answered in lighting terms rather than
 * bound: an alias would let a scene keep saying `note` about a dimmer, and
 * the spelling-suggestion fallback would offer something unrelated (`s` is one
 * letter from `m`).
 *
 * The names of its inputs and visuals are here too: what gobo has for the same
 * job, or that it has none.
 */
const MUSIC_NAMES: Record<string, string> = {
  s: 's() plays a sound, and a light has none to play. A channel takes a level: wash.dim(\'1 - 1 -\') is the lighting form of a drum pattern.',
  sound: 'sound() plays a sample, and a light has none to play. A channel takes a level: wash.dim(\'1 - 1 -\').',
  note: 'note() is a pitch, and a light has none. A channel takes a level from 0 to 1: \'0 0.5 1\', or .range(0, 1) on any pattern.',
  n: 'n() picks notes from a scale, and a light has none. A channel takes a level from 0 to 1: \'0 0.5 1\'.',
  samples: 'samples() loads sounds, which a light does not use. Fixtures are what a scene loads: fixture(1, \'rgb\'), or defineFixture() for your own.',
  cc: 'a MIDI fader is midi(number) here, on any device: wash.dim(midi(1)).',
  blackout: 'hush() turns every light off from inside a scene, and the stop button does it from outside.',
  bpm: 'setBPM(120) sets the tempo, and so does setcpm(30): 30 bars a minute.',
  hsl: 'a place on the colour wheel is hue(), from 0 to 1: wash.color(hue(0.6)), and .dim() is how bright.',
  hsv: 'a place on the colour wheel is hue(), from 0 to 1: wash.color(hue(0.6)), and .dim() is how bright.',
  rainbow: 'wash.color(hue(saw.slow(8))) goes round the colour wheel, and strip.rainbowChase() sends it along a strip.',
  midin: 'a MIDI fader is midi(number) here, on any device: wash.dim(midi(1)).',
  midikeys: 'a MIDI pad or key is pad(number) here, on any device: strb.strobe(pad(36)) is lit while it is held.',
  gamepad: 'gobo does not read a gamepad. What it does read is slider(), midi(number), pad(number), mouseX, mouseY and keyDown().',
  enableMotion: 'gobo does not read the motion of a phone. What it does read is slider(), midi(number), pad(number), mouseX, mouseY and keyDown().',
  initHydra: 'gobo has no Hydra visuals. screen() paints the page behind the code from a pattern, as a light would.',
};

/** What a scene names for itself, for messages about a name. */
export interface SceneNames {
  /** Everything it declares, looks included. */
  declared: Iterable<string>;
  /** The names it gave to lights. */
  lights: Iterable<string>;
}

function sceneNames(code: string, looks: readonly string[]): SceneNames {
  const declared = [...code.matchAll(/(?<![\p{ID_Continue}$.])(?:const|let|var|function)\s+([\p{ID_Continue}$]+)/gu)].map((m) => m[1]);
  const lights = [...code.matchAll(
    /(?<![\p{ID_Continue}$.])(?:const|let|var)\s+([\p{ID_Continue}$]+)\s*=\s*(?:fixture|rgbStrip|rgbwStrip|monoStrip|group|screen)\s*\(/gu,
  )].map((m) => m[1]);
  return { declared: [...declared, ...looks], lights };
}

/** Whether a pattern answers to a method. */
function patternHas(name: string): boolean {
  const pure = _strudelCtx.pure as ((v: unknown) => Record<string, unknown>) | undefined;
  return typeof pure === 'function' && typeof pure(0)[name] === 'function';
}

/** Brackets after something that takes none: wash('1 0'), red(1), wash.color(red)('1 0'). */
function calledHint(message: string, scene: SceneNames): string {
  const called = /^(.+) is not a function$/.exec(message)?.[1];
  if (called === undefined) return message;
  if (/^"[^"]*"$/.test(called)) {
    return `a pattern takes no brackets of its own. Put a full stop and a name before them, as in '1 0'.fast(2).`;
  }
  if (called.endsWith('(...)')) {
    return `${message}. Two pairs of brackets in a row need a full stop and a name between them, as in wash.color(red).dim(1).`;
  }
  if (new Set(scene.lights).has(called)) return `${message}. ${called} is a light, so say what to set on it: ${called}.dim(1).`;
  if (Object.hasOwn(COLORS, called)) return `${message}. ${called} is a colour and takes no brackets: wash.color(${called}).`;
  if (new Set(scene.declared).has(called)) return `${message}. ${called} is a value and takes no brackets: write ${called} on its own.`;
  return message;
}

/**
 * Turn "x.y is not a function" into something that says what to write.
 *
 * JavaScript's own message names the variable and the method and stops there,
 * which is the least useful half: the scene already knows what it typed. Three
 * kinds of mistake arrive through this one message, and each has a different
 * answer: a missing pair of brackets on a factory, a gobo function used as a
 * method, and a channel this light does not have.
 *
 * `globals` is the sandbox's own binding list rather than a second hardcoded
 * copy of it, so a function added to a scene's vocabulary is covered here the
 * day it is added.
 */
export function methodHint(
  message: string,
  globals: Iterable<string>,
  methods: Iterable<string> = [],
  looks: Iterable<string> = [],
  scene: SceneNames = { declared: [], lights: [] },
): string {
  // The call gobo puts around a name that holds text is not the scene's.
  message = message.replace(/\$text\(\.\.\.\)/g, 'mini(...)');
  const count = countInPlainWords(message);
  if (count !== null) return count;
  // A name that is nothing at all, which under pressure is nearly always a
  // typo: `sinee()` rather than `sine()`.
  const undefinedName = /^([\p{ID_Continue}$]+) is not defined$/u.exec(message);
  if (undefinedName) {
    const name = undefinedName[1];
    const music = MUSIC_NAMES[name];
    if (music) return `${message}. ${music}`;
    // wash,dim(1): a comma for a full stop, or no light at all.
    if (lightMethodNames().has(name) && nearestName(name, scene.declared) === null) {
      return `${message}. ${name}() goes on a light, after a full stop: ${[...scene.lights][0] ?? 'wash'}.${name}(…).`;
    }
    const near = nearestName(name, [...scene.declared, ...globals]);
    return near ? `${message}. Did you mean ${near}?` : message;
  }

  // A setter on a light hands the light back. ch(), cue() and setcpm() hand
  // back nothing, and neither does a name that is not there.
  const chainedOff = /^Cannot read properties of (?:undefined|null) \(reading '([\w$]+)'\)$/.exec(message);
  if (chainedOff) {
    const name = chainedOff[1];
    if (lightMethodNames().has(name)) {
      return `.${name}() has no light in front of it. Check that name is spelt the way it was declared. `
        + 'One pixel of a strip is strip.pixel(0, red), and a light in a group answers to its own name.';
    }
    if (!patternHas(name)) {
      return `${message}. What comes before .${name} is nothing: check that name is spelt the way it was declared, and that this light has it.`;
    }
    return (
      `${message}. What comes before .${name}() hands nothing back to chain onto. A change to a pattern `
      + `goes inside the call, on the pattern: ch(1, '1 0'.${name}(…)).`
    );
  }

  // A name used above the line that makes it. With looks this is nearly
  // always cue(verse) written before the verse: { … } block it picks.
  const early = /^Cannot access '([\p{ID_Continue}$]+)' before initialization$/u.exec(message);
  if (early) {
    const name = early[1];
    const where = new Set(looks).has(name) ? `the ${name}: { … } block` : `const ${name} = …`;
    return `${message}. ${name} is used above the line that makes it: move this line below ${where}, since a scene runs top to bottom.`;
  }

  // A hint with the scene's own name for the light, or `par` for an expression.
  // wash.color(...) is still wash.
  const light = (hint: string, name: string): string => {
    const base = /^[\w$]+/.exec(name)?.[0] ?? '';
    return hint.replaceAll('LIGHT', base === name || new Set(scene.lights).has(base) ? base : 'par');
  };

  // A quoted pattern reaches the engine as m('…', offset) or mini('…'), and
  // the engine's message quotes that rewrite. The scene said '…'.method(),
  // and a method no pattern has is not rewritten at all.
  const onPattern = /^(?:(?:m|mini)\(\.\.\.\)|"[^"]*")\.([\p{ID_Continue}$]+) is not a function$/u.exec(message);
  if (onPattern) {
    const name = onPattern[1];
    const head = `a pattern has no .${name}()`;
    const specific = METHOD_HINTS[name];
    if (specific) return `${head}. ${light(specific, 'par')}`;
    const near = nearestName(name, patternMethodNames());
    return near ? `${head}. Did you mean .${near}()?` : head;
  }
  const m = /^(.+)\.([\p{ID_Continue}$]+) is not a function$/u.exec(message);
  if (!m) return calledHint(message, scene);
  const [, receiver, method] = m;

  // A factory called as an object: `screen.flash()` rather than `screen()`.
  // Answered first, because the method on the end is beside the point until
  // there is a light to call it on.
  if (FACTORY_NAMES.has(receiver)) {
    return (
      `${message}. ${receiver}() is what makes the light, so it needs its brackets: `
      + `const myLight = ${receiver}(), and then myLight.${method}(…).`
    );
  }

  const specific = METHOD_HINTS[method];
  if (specific) return `${message}. ${light(specific, receiver)}`;

  // A light by its name, by the call that makes one, or by the setter just
  // before, which handed it back: wash.dim(...).
  const base = /^[\p{ID_Continue}$]+/u.exec(receiver)?.[0] ?? '';
  const setter = /\.([\p{ID_Continue}$]+)\(\.\.\.\)$/u.exec(receiver)?.[1];
  const onLight = new Set(scene.lights).has(base) || FACTORY_NAMES.has(base)
    || (setter !== undefined && lightMethodNames().has(setter));

  // A picture of a pattern, in either of Strudel's spellings.
  const picture = method.replace(/^_/, '');
  if (onLight && PATTERN_VIZ_METHOD_NAMES.includes(picture) && !new Set(globals).has(picture)) {
    return `${message}. .${picture}() draws a pattern, so it goes on one: wash.dim('1 0'.${picture}()). The picture of a whole light is .viz().`;
  }

  // A pattern's method on something that is not one. The pictures are left to
  // the answers either side: flash and glow are values as well as methods.
  if (patternHas(method) && !PATTERN_VIZ_METHOD_NAMES.includes(method)) {
    if (!onLight) {
      return `${message}. ${receiver} is not a pattern here. If it holds text, write mini(${receiver}).${method}(…).`;
    }
    return lightMethodNames().has(method)
      ? `${message}. This light has no ${method} channel.`
      : `${message}. .${method}() changes a pattern, so it goes inside a setter, on the pattern: wash.dim('1 0'.${method}(…)).`;
  }

  // Anything else the sandbox binds. A pattern, a colour or a helper used as
  // if it were a method: it is a value, and it goes inside a setter.
  //
  // The two halves get different advice because the fix is different, and a
  // hint that leads into a second error is worse than none: `.color(flash)`
  // asks a numeric pattern for a colour, and `.dim(red)` asks a colour for a
  // level. Which setter takes it also depends on the light, so both are named
  // rather than one guessed at.
  if (new Set(globals).has(method)) {
    // A signal is written bare, as Strudel does (sine); a move is called (flash()).
    const signal = typeof (_strudelCtx[method] as { queryArc?: unknown } | undefined)?.queryArc === 'function';
    const call = signal ? method : `${method}()`;
    const where = method in COLORS
      ? `${receiver}.color(${method})`
      : `${receiver}.dim(${call})`;
    return (
      `${message}. ${method} is one of gobo's own, not something a light answers to. `
      + `It is a value, so it goes inside a setter: ${where}.`
    );
  }

  // Last, because every answer above is more specific than a spelling.
  const near = nearestName(method, methods);
  if (near) return `${message}. Did you mean ${receiver}.${near}(…)?`;
  return message;
}

/**
 * Every method name a scene can call on something: the pattern engine's, and
 * each light's, including fixtures the scene defined itself. Read at the moment
 * of the error, so a defineFixture() from this run is already in it.
 */
function knownMethodNames(): Set<string> {
  // The lights' own first: of two names equally close to a typo the first is
  // offered, and w.din(1) is a misspelt dim.
  const names = lightMethodNames();
  if (_patternProto) {
    for (const key of Object.getOwnPropertyNames(_patternProto)) {
      // bind and apply are the engine's own workings, and every function's.
      if (key.startsWith('_') || key === 'constructor' || key in Function.prototype || _soundNames.has(key)) continue;
      try {
        if (typeof _patternProto[key] === 'function') names.add(key);
      } catch {
        // A getter that throws on the bare prototype is not a method anyway.
      }
    }
  }
  return names;
}

/** Every method some light answers to. */
function lightMethodNames(): Set<string> {
  const names = new Set<string>();
  const add = (command: string): void => {
    const name = /(\w+)(?:\(|$)/.exec(command)?.[1];
    if (name) names.add(name);
  };
  for (const id of listFixtures()) {
    const def = findFixtureDef(id);
    if (def) fixtureCommands(def).forEach(add);
  }
  stripCommands('rgbw').forEach(add);
  groupCommands().forEach(add);
  return names;
}

/** Every method a pattern answers to, for spelling suggestions. */
function patternMethodNames(): string[] {
  const pure = _strudelCtx.pure as ((v: unknown) => object) | undefined;
  if (typeof pure !== 'function') return [];
  const names = new Set<string>();
  for (let o: object | null = Object.getPrototypeOf(pure(0)); o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const n of Object.getOwnPropertyNames(o)) if (/^[a-z]\w*$/i.test(n) && !_soundNames.has(n)) names.add(n);
  }
  return [...names];
}

/** A pattern method as a curried change: fadeOut(2) is "fade each step out over 2 beats". */
function changeOf(method: string): (...args: unknown[]) => (pattern: unknown) => unknown {
  return (...args: unknown[]) => (pattern: unknown) => {
    const fn = (pattern as Record<string, unknown> | null)?.[method];
    if (typeof fn !== 'function') throw new Error(`${method}(): needs a pattern to change, as in .every(2, ${method}(…))`);
    return (fn as (...a: unknown[]) => unknown).apply(pattern, args);
  };
}

/**
 * `'1 0'.fast(2)` becomes `mini('1 0').fast(2)`: Strudel's chain on a quoted
 * pattern (see quotedReceivers in looks.ts), and the same for a name the scene
 * gave to one. Only for names a pattern answers to, and nothing is added across
 * lines, so error line numbers are unchanged.
 */
function chainOnStrings(code: string): string {
  const pure = _strudelCtx.pure as ((v: unknown) => Record<string, unknown>) | undefined;
  if (typeof pure !== 'function' || typeof _strudelCtx.mini !== 'function') return code;
  const probe = pure(0);
  // Methods the scene adds with register() do not exist until it runs, so
  // their names are read out of the source.
  const registered = new Set(registeredNames(code));
  const isMethod = (name: string): boolean => typeof probe[name] === 'function' || registered.has(name);
  const spots = [
    ...quotedReceivers(code, isMethod, true).map((s) => ({ ...s, wrap: 'mini' })),
    ...namedReceivers(code, isMethod).map((s) => ({ ...s, wrap: '$text' })),
  ].sort((a, b) => b.from - a.from);
  let out = code;
  for (const { from, to, wrap } of spots) {
    out = `${out.slice(0, from)}${wrap}(${out.slice(from, to)})${out.slice(to)}`;
  }
  return out;
}

/** The names a scene hands to register(), read out of its source. */
function registeredNames(code: string): string[] {
  return [...code.matchAll(/\bregister\s*\(\s*(\[[^\]]*\]|(['"`])[\w$]+\2)/g)]
    .flatMap((m) => [...m[1].matchAll(/['"`]([\w$]+)['"`]/g)].map((n) => n[1]));
}

/**
 * What stands in front of a chain on a name that was declared as text:
 * `kick.fast(2)` runs as `$text(kick).fast(2)`. By then the name may hold
 * something else, so only text is read as a pattern.
 */
function textAsPattern(value: unknown): unknown {
  return typeof value === 'string' ? (_strudelCtx.mini as (s: string) => unknown)(value) : value;
}

/**
 * Strudel's words a scene may use, and may also declare for itself.
 *
 * The first list is curried changes, for .every(2, off(0.25, mul(0.5))). The
 * second is functions and signals. Both are words somebody might well give a
 * light, a look or a level, which is why they are not reserved.
 */
const OPTIONAL_CHANGES = [
  'off', 'echo', 'echoWith', 'layer', 'mask', 'when', 'zoom', 'div', 'mod', 'pow', 'set', 'keep', 'seg',
  'always', 'never', 'range2', 'rangex', 'round', 'chunkBack', 'chunkInto', 'chunkBackInto', 'fastChunk', 'iterBack',
  'within', 'beat', 'undegradeBy', 'undegrade', 'expand', 'contract', 'extend', 'take', 'drop', 'shrink', 'grow', 'pace',
  'invert', 'ratio', 'floor', 'ceil', 'into', 'isobite', 'cycleStruct', 'cyclestruct', 'smooth',
] as const;
const OPTIONAL_VALUES = [
  'timecat', 's_cat', 'randL', 'binary', 'binaryN', 'stepalt', 'zip', 'morph', 'seqPLoop', 'gap', 'nothing', 'signal',
  'stackLeft', 'stackRight', 'stackCenter', 'stackCentre', 'stackRepeat', 'chooseWith', 'chooseInWith', 'chooseIn',
  'binaryL', 'binaryNL', 'base', 'steady',
] as const;
const OPTIONAL_SIGNALS = [
  'time', 'mousex', 'mousey', 'open', 'close', 'isquare', 'isquare2', 'itri2',
  'per', 'perx', 'perCycle', 'sper', 'cyclesPer', 'secondsPer',
] as const;

/**
 * The colour wheel as a value: 0 is red, a third of the way round is green, two
 * thirds is blue, and 1 is red again.
 *
 * A number gives one colour. A pattern gives a pattern of colours, for .color()
 * or .each(), so wash.color(hue(saw.slow(8))) goes round once in eight bars and
 * strip.each(hue(saw.slow(4))) is a rainbow travelling along a strip.
 */
function hue(...args: unknown[]): unknown {
  const at = typeof args[0] === 'string' ? stringPattern(args[0], 'hue()') : args[0];
  if (typeof at === 'number') {
    if (!Number.isFinite(at) || Math.abs(at) > 1) {
      throw new Error(`hue(${at}): the colour wheel goes round once from 0 to 1, so an angle is divided by 360, as in hue(120 / 360).`);
    }
    return hueColor(at);
  }
  const pattern = at as { fmap?: (f: (v: unknown) => unknown) => unknown } | null | undefined;
  if (typeof pattern?.fmap !== 'function') {
    throw new Error("hue(): needs a place on the colour wheel from 0 to 1, or a pattern of them, as in wash.color(hue(saw.slow(8))).");
  }
  return pattern.fmap((v) => {
    const level = levelOf(v);
    return level === null ? v : hueColor(level);
  });
}

/** Those names with their values, filled in once Strudel has loaded. */
const _optionalCtx: Record<string, unknown> = {};

/** The names a scene may shadow: Strudel's, and what the scene registers. */
function optionalNames(code: string): Record<string, unknown> {
  const names: Record<string, unknown> = {
    ...MORE_COLORS,
    hue,
    // Pads on a MIDI box. A scene may well have called a light one of these.
    pad: midiPad,
    pads: midiPads,
    ..._optionalCtx,
    // The other spellings Strudel's editor knows.
    setCps: setcps,
    setCpm: setcpm,
    setbpm: sandboxOutputBindings.setBPM,
  };
  for (const name of registeredNames(code)) {
    // register() runs with the scene, after this is bound, so it is looked up
    // when it is used.
    names[name] = (...args: unknown[]): unknown => {
      const change = _registered.get(name);
      if (typeof change !== 'function') throw new Error(`${name} is used above the register('${name}', …) that makes it.`);
      return change(...args);
    };
  }
  return names;
}

/**
 * The error as the operator should read it: what went wrong, and where.
 *
 * A file that holds a whole performance is long enough that "wash.dim is not
 * a function" alone leaves you scrolling, and the editor has no search to
 * help, so the scene line goes in front of the message.
 */
export function locatedError(
  err: unknown,
  code: string,
  globals: Iterable<string> = [],
  methods: Iterable<string> = [],
  rig: string | null = null,
): string {
  let looks: string[] = [];
  try {
    looks = rewriteLooks(code).looks;
  } catch {
    // Without the looks the hint is less specific; the error still goes out.
  }
  let message = methodHint(errorMessage(err), globals, methods, looks, sceneNames(rig === null ? code : `${rig}\n${code}`, looks));
  // Strudel's one-line label, verse: wash.dim(1), runs that line and names
  // nothing; a look is a block.
  const missing = /^([\p{ID_Continue}]+) is not defined/u.exec(message);
  if (missing && new RegExp(`^\\s*${missing[1]}\\s*:(?!\\s*\\{)`, 'mu').test(code)) {
    message = `${missing[1]} is not defined. ${missing[1]}: on one line runs that line and names nothing; `
      + `a look is a block, ${missing[1]}: { … }, which cue(${missing[1]}, …) can pick.`;
  }
  // A light nobody has made yet, or one made without const in front.
  const bare = /^([\p{ID_Continue}]+) is not defined$/u.exec(message)?.[1];
  if (bare !== undefined && new RegExp(`^\\s*${bare}\\s*=[^=]`, 'mu').test(code)) {
    message += `. Start the line that makes it with const: const ${bare} = …`;
  } else if (bare !== undefined && new RegExp(`(?<![\\p{ID_Continue}$.])${bare}\\s*\\.`, 'u').test(code)) {
    message += `. If it is a light, make it first: const ${bare} = fixture(1, 'rgb').`;
  }
  // What the pattern engine says when it is handed a light, or text, for a number.
  if (message === 'Invalid argument') message = 'something here needs a number or a pattern, and got neither.';
  const line = sceneLine(err, code);
  if (line === null && rig !== null) {
    // After the scene and the bracket that closes it: see assembled().
    const inRig = sceneLine(err, rig, code.split('\n').length + 1);
    if (inRig !== null) return `my rig, line ${inRig}: ${message}`;
  }
  const awaited = awaitHint(message, code);
  if (awaited !== null) return awaited;
  return line === null ? message : `line ${line}: ${message}`;
}

/** The error of a scene that does not compile, with its line where it is known. */
function syntaxMessage(message: string, code: string, reserved: string[]): string {
  const awaited = awaitHint(message, code);
  if (awaited !== null) return awaited;
  if (/import statement outside a module/.test(message)) {
    const at = code.split('\n').findIndex((l) => /^\s*import\b/.test(l));
    const hint = 'a scene imports nothing: everything in the docs is already here, so take this line out.';
    return at === -1 ? hint : `line ${at + 1}: ${hint}`;
  }
  const slip = findSlip(code, message);
  if (slip !== null) return `line ${slip.line}: ${slip.message}`;
  const known = explainSyntaxError(code, message);
  if (known === null) return reservedNameHint(message, reserved);
  return `line ${known.line}: ${reservedNameHint(known.message, reserved)}`;
}

/**
 * Strudel scenes await samples() before they play. A gobo scene runs straight
 * through and loads fixtures, not sounds. Returns the message with its line,
 * or null when the error is something else.
 */
function awaitHint(message: string, code: string): string | null {
  if (!/await is only valid/.test(message)) return null;
  const input = /\bawait\s+(midin|midikeys|enableMotion)\b/.exec(code)?.[1];
  const hint = /\binitHydra\b/.test(code)
    ? 'Hydra draws video behind a pattern in Strudel, and gobo has no video to draw: take this line out.'
    : input !== undefined ? MUSIC_NAMES[input]
    : 'await is not needed: a scene runs straight through, and there are no samples to load. '
      + "A scene loads lights instead: fixture(1, 'rgb'), or defineFixture() for your own.";
  const at = code.split('\n').findIndex((l) => /(^|[^\w$.])await\b/.test(l.replace(/\/\/.*$/, '')));
  return at === -1 ? hint : `line ${at + 1}: ${hint}`;
}

/** Everything a scene can name, but for the words it may take for itself. */
function sceneContext(): Record<string, unknown> {
  return {
    // Colours, as identifiers. A colour is a value here rather than a quoted
    // name: `wash.pixels.chase(red)`, not `chase('red')`.
    //
    // These are sandbox bindings, which are function parameters, so they are
    // reserved: a scene writing `const red = …` gets a SyntaxError, as
    // `const sine = …` does. Eleven more reserved words is the cost of naming
    // a colour without quoting it. reservedNameHint() below turns that error
    // into one that says so.
    ...COLORS,
    // DMX API
    ch,
    uni,
    dim,
    rgb,
    /** Everything dark, from inside the scene. Strudel spells it this way. */
    hush: hushDefs,
    all,
    // gobo's lighting changes as values, like Strudel's fast(2), so they go
    // where a change goes: .every(2, fadeOut(2)), .sometimes(across(saw)),
    // all(fadeOut(1)). (fan and palette are left as methods: both are words a
    // scene is likely to name a light or a list with.)
    fadeIn: changeOf('fadeIn'),
    fadeOut: changeOf('fadeOut'),
    settle: changeOf('settle'),
    across: changeOf('across'),
    jux: changeOf('jux'),
    /**
     * Tempo the way Strudel writes it, so pasted code runs.
     *
     * One gobo cycle is one bar of four beats, so cycles per second times
     * four times sixty is the tempo setBPM already takes.
     */
    //
    // Through stageBPM like setBPM, so the tempo belongs to the run's
    // transaction: a scene that calls setcps() and then fails on a later line
    // leaves the tempo where it was. A quoted value reads as the number it
    // spells.
    setcps,
    setcpm,
    // Fixture system
    fixture,
    defineFixture,
    listFixtures,
    rgbStrip,
    rgbwStrip,
    monoStrip,
    group,
    screen,
    slider,
    cue,
    pick,
    /**
     * A MIDI fader, as a value a channel can take.
     *
     * midi(74) is controller 74, 0..1, read live, so the fader moves the
     * light on the next tick rather than on the next run, the way slider()
     * does. A controller nobody has touched reads as `start` rather than zero,
     * so a scene does not come up black waiting to be wiggled.
     */
    midi: midiCC,
    /** Blend two colours: `wash.color(mix(red, blue, 0.25))`. */
    mix,
    // Pattern extension: define custom chain methods at top level.
    register,
    $text: textAsPattern,
    // Patterns (populated by initStrudel)
    ..._strudelCtx,
    // adsr() makes an envelope from four numbers, and is a change when it is
    // given Strudel's text form, .every(2, adsr('0.1:0.1:0.5:0.1')).
    adsr: (...args: unknown[]): unknown => {
      const envelope = _strudelCtx.adsr as ((...a: unknown[]) => unknown) | undefined;
      const text = typeof args[0] === 'string' && args[0].includes(':');
      return text || envelope === undefined ? changeOf('adsr')(...args) : envelope(...args);
    },
    // Through the method, which knows what to do with a faded pattern.
    ply: (...args: unknown[]): unknown =>
      (args.length > 1 ? (_strudelCtx.ply as (...a: unknown[]) => unknown)(...args) : changeOf('ply')(...args)),
    // Clock + bridge config. These reach past the staging map to the wire and
    // the scheduler, so the sandbox gets stand-ins that route through the eval
    // in flight instead. Spread after the pattern context, which must not
    // shadow them back to the immediate versions.
    ...sandboxOutputBindings,
    // Passthrough safe globals
    Math,
    console,
  };
}

export interface EvalOptions {
  /** The lights every scene has: patches, fixture definitions, helpers, and
   *  the output they are on. It runs before the scene. */
  rig?: string;
}

/**
 * The scene and the rig in one piece, and the scene by itself to check first.
 *
 * The scene is a function inside the rig's scope, so it can use every light the
 * rig names and can still have a light of its own by the same name. It is
 * written first and called last: its lines keep the numbers they have in the
 * editor.
 */
function assembled(scene: string, rig: string | null): { alone: string; body: string } {
  if (rig === null) {
    const alone = `"use strict";\n${chainOnStrings(scene)}\n`;
    return { alone, body: alone };
  }
  // Read together, since a rhythm named in the rig can start a chain in the
  // scene. Nothing is added across lines, so they come apart by counting.
  const lines = chainOnStrings(`${rig}\n${scene}`).split('\n');
  const at = rig.split('\n').length;
  const own = lines.slice(at).join('\n');
  return {
    alone: `"use strict";\n${own}\n`,
    body: `"use strict"; function $scene() {\n${own}\n}\n${lines.slice(0, at).join('\n')}\n$rigDone();\n$scene();\n`,
  };
}

/** Things with a handle, which is drawn on the line in the scene that made it. */
const HANDLES = new Set(['slider', 'pick']);
const HANDLE_IN_RIG = 'my rig has a slider or a colour picker in it. Those go in the scene, where the handle is.';

/** Why a rig cannot be used, as far as reading it can tell, or null. */
function rigSyntax(rig: string, keys: string[]): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function(...keys, `"use strict";\n${chainOnStrings(rig)}\n`);
    // Read, and not only noticed when it runs: one inside a function would be
    // made later, by the scene that calls it.
    return callsAny(rig, HANDLES) ? HANDLE_IN_RIG : null;
  } catch (err) {
    const message = syntaxMessage(errorMessage(err), rig, keys);
    return message.startsWith('line ') ? `my rig, ${message}` : `my rig: ${message}`;
  }
}

/** The same, for whoever is editing one. Nothing is run. */
export function rigProblem(rig: string): string | null {
  return strudelRefusal() === null ? rigSyntax(rig, Object.keys(sceneContext())) : null;
}

/** How many of the sim's lights came from the rig in this run. */
let _rigSims = 0;

/**
 * The rig has run and the scene is next.
 *
 * What a light does has to be on screen, in the scene. A rig that lit something
 * would do it from a panel nobody has open.
 */
function rigDone(): void {
  if (stagedChannels() > 0 || _allChanges.length > 0) {
    throw new Error('my rig says what the lights are, and something in it lights one. That line goes in the scene.');
  }
  if (getControls().length > 0 || getPickers().length > 0) {
    throw new Error(HANDLE_IN_RIG);
  }
  // A meter is drawn beside the line that asks for it, and that line is not in
  // the editor.
  clearVizRegistry();
  clearPatternVizRegistry();
  _rigSims = getSimFixtures().length;
  rigPatched();
}

/**
 * Compile and run a scene, swapping it in only if the whole thing succeeds.
 *
 * The order matters. Half-finished code is in the buffer most of the time,
 * and an eval that fails must be a no-op on the wire:
 *
 *   1. Refuse outright unless the pattern engine is usable.
 *   2. Compile. A syntax error returns before a single live byte is touched.
 *   3. Run the user code with channel writes staged off to one side and the
 *      output-changing calls (bridge config, tempo) held in a buffer.
 *   4. Commit the defs and then flush the buffer on a clean return; discard
 *      both on a throw.
 *
 * The rig keeps running the previous scene until a complete new one is ready to
 * replace it. A failed eval reports the error and changes nothing about the
 * output.
 *
 * `rig` is the lights that every scene has. See assembled().
 */
export function evalCode(code: string, opts: EvalOptions = {}): EvalResult {
  const refusal = strudelRefusal();
  if (refusal !== null) return { success: false, error: refusal };
  _cueNotes = [];
  _implied = [];
  _impliedColour = [];
  _opened = [];
  _soundNotes = new Set();

  const sideEffects: SideEffectBuffer = { config: null, bpm: null, direct: null, usb: null };

  const rig = (opts.rig ?? '').trim() === '' ? null : opts.rig!;
  const ctx = sceneContext();
  // Called between the rig and the scene. See assembled().
  if (rig !== null) ctx.$rigDone = rigDone;
  const keys = Object.keys(ctx);
  const values = Object.values(ctx);
  const optional = optionalNames(rig === null ? code : `${rig}\n${code}`);

  if (rig !== null) {
    const problem = rigSyntax(rig, keys);
    if (problem !== null) return { success: false, error: problem };
  }

  // Compile before touching any live state. Building the context above is only
  // reference-gathering, so a SyntaxError here returns with the running scene
  // bit-for-bit unchanged: a mistyped paren is a status-bar message, not a
  // blackout.
  let fn: (...args: unknown[]) => unknown;
  let rewritten: LookRewrite;
  try {
    // new Function is intentional: this is the eval sandbox
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    // Labelled blocks become looks and _labels mute, before anything else
    // reads the code. See looks.ts.
    rewritten = rewriteLooks(code);
    _mutedLooks = new Set(rewritten.mutedLooks);
    //
    // Two functions, one inside the other. A name bound by the inner one is
    // reserved: the scene cannot declare it. The outer one holds the names a
    // scene may well want for itself, which its own declaration then shadows.
    //
    // Compiled on its own first, so a stray } is an error rather than the end
    // of the inner function with the rest of the scene left outside it.
    const { alone, body } = assembled(rewritten.code, rig);
    new Function(...keys, alone);
    const outer = new Function(
      ...Object.keys(optional),
      `return function(${keys.join(', ')}) {${body}}`,
    ) as (...args: unknown[]) => (...args: unknown[]) => unknown;
    fn = outer(...Object.values(optional));
  } catch (err) {
    return { success: false, unread: true, error: syntaxMessage(errorMessage(err), code, keys) };
  }

  // The code parses, so it is worth building a scene from. Channel writes go to
  // the staging map, which the renderer cannot see until it is committed.
  //
  // The display-only registries work differently: user code fills them as it
  // runs, so they are emptied first. A failed run empties the drawn ones again,
  // best-effort (see the failure branch below), rather than leaving a fragment
  // of a scene that never went live. The UI reads them only on the success
  // path, but that is a calling convention in another package and this
  // invariant should not rest on it.
  //
  // What a person has hold of while the old scene plays (its sliders, its
  // colour wheels, its look buttons, its inline pictures) is put back instead.
  //
  // Every exit from the block below runs the finally, so the staging map is
  // always closed out, including when one of the clears is what threw.
  //
  // Seeded with a failure so rollback is the default: any path that reaches the
  // finally without setting a result rolls back rather than publishing a scene
  // nobody confirmed.
  let result: EvalResult = { success: false, error: 'evaluation did not complete' };
  const putBack = [holdRegistered(), holdControls(), holdPatternViz(), beginCues()];
  beginStaging();
  try {
    // Claim ownership of the output-changing calls. From here until the finally
    // releases it, every artnet()/setBPM() made anywhere is buffered by this
    // run: by this code, or through a binding an earlier eval handed to a
    // register() body this code queries. Set inside the try so no path can
    // leave it standing.
    _activeBuffer = sideEffects;
    clearVizRegistry();
    clearPatternVizRegistry();
    clearSimFixtures();
    clearScreens();
    clearControls();
    clearPickers();
    _allChanges = [];
    clearFixtureActivity();
    _rigSims = 0;
    fn(...values);
    if (_rigSims > 0) keepSimFixtures((s, i) => i >= _rigSims || isRigLight(s.universe, s.startChannel));
    // Inside the try and before the commit, so raised dimmers belong to the
    // same transaction: a scene that throws after this rolls them back with
    // everything else rather than leaving a rig lit by a run that failed.
    _impliedColour.push(...raiseDimmedPixels());
    _implied.push(...raiseImpliedDimmers());
    _impliedColour.push(...raiseImpliedEmitters());
    _opened.push(...openImpliedShutters());
    applyMissingDimmers();
    centreUnaimedHeads();
    spreadFinePositions();
    // Last, so the grand master also scales a dimmer gobo raised for the
    // scene. Still inside the run, so it commits or rolls back with it.
    applyAllChanges();
    result = { success: true };
  } catch (err) {
    result = { success: false, error: locatedError(err, code, [...keys.filter((k) => !k.startsWith('$')), ...Object.keys(optional)], knownMethodNames(), rig) };
  } finally {
    // Release ownership before anything else in this block, on both paths. A
    // stranded _activeBuffer would buffer every later artnet()/setBPM(), from
    // any caller, for the rest of the session, into a transaction that never
    // flushes, swallowing them silently. It is a bare assignment, which cannot
    // itself throw, and it runs ahead of the commit and the flush below, which
    // can. Clearing it early changes nothing about what applies:
    // flushSideEffects() calls sendConfig()/setBPM() directly rather than going
    // back through the staging functions.
    _activeBuffer = null;
    if (result.success) {
      // Defs first, then the buffered config and tempo. The whole sequence is
      // one synchronous turn, so no tick can land inside it; the order is for
      // the bridge, which never sees an output config for a scene whose
      // channel definitions are not live yet.
      claimLights();
      commitStaging();
      flushSideEffects(sideEffects);
      // The scene is live either way; this only says whether anything is
      // carrying it out of the page. Read after the flush so it reflects the
      // output the run settled on.
      const outputWarning =
        sideEffects.config === null ? null : unreachableOutputWarning(sideEffects.config);
      // Raising a dimmer changes what a scene puts on the wire without the
      // scene saying so, which is infuriating when the guess is wrong, so it is
      // always reported.
      const implied = [...new Set(_implied)];
      const impliedColour = [...new Set(_impliedColour)];
      const impliedNote = implied.length === 0
        ? null
        : `dimmer opened: ${implied.join(', ')}, because the scene never sets it. ` +
          `Write .dim(…) to choose a level.`;
      // The same rule from the other end, reported the same way.
      const impliedColourNote = impliedColour.length === 0
        ? null
        : `made white: ${impliedColour.join(', ')}, because the scene never gives it a colour. ` +
          `Write .color(…) to choose one.`;
      // Two calls to one channel are an assignment and then another
      // assignment: the later wins and nothing is mixed. That is intended but
      // invisible, and it bites with two looks over one rig, verse(); chorus(),
      // where the shared channels come out as the later one said and the
      // earlier look is gone.
      const overwriteNote = overwrittenNote();
      // A pattern on a line of its own plays in Strudel and does nothing here.
      const dangling = danglingPatternLines(code, PATTERN_VIZ_METHOD_NAMES);
      const danglingNote = dangling.length === 0
        ? null
        : `line ${dangling.join(', ')}: a pattern on its own reaches no light. Hand it to one, as in wash.dim(…) or rig.each(…).`;
      const unrun = unrunLooks(code, rewritten.looks);
      const unrunNote = unrun.length === 0
        ? null
        : `${unrun.length === 1 ? `${unrun[0]} is a look, and nothing runs it` : `${listOf(unrun)} are looks, and nothing runs them`}. `
          + `Add cue(${unrun.join(', ')}) at the end.`;
      const soloNote = rewritten.solo.length === 0
        ? null
        : `solo: of the labelled lines, only ${rewritten.solo.length === 1 ? 'line' : 'lines'} `
          + `${listOf(rewritten.solo.map((at) => String(lineOf(code, at))))} ${rewritten.solo.length === 1 ? 'runs' : 'run'}.`;
      const soundNote = _soundNotes.size === 0
        ? null
        : `${[..._soundNotes].map((n) => `.${n}()`).join(', ')} ${_soundNotes.size === 1 ? 'shapes' : 'shape'} sound in Strudel and `
          + `${_soundNotes.size === 1 ? 'changes' : 'change'} nothing on a light.`
          + ([..._soundNotes].some((n) => /^fade/.test(n)) ? ' A light fades with .fadeIn(beats) and .fadeOut(beats).' : '');
      const warning = [outputWarning, sacnCollisionNote(), impliedNote, impliedColourNote, overwriteNote, soloNote, unrunNote, danglingNote, soundNote, ..._cueNotes]
        .filter((w) => w !== null).join(' ') || null;
      // In the log rather than the warning. The fixture itself says where its
      // shutter is open, so there is no guess to be wrong about.
      if (_opened.length > 0) {
        console.log(`[gobo] shutter opened: ${[...new Set(_opened)].join(', ')}. Set the channel in the scene to say otherwise.`);
      }
      if (warning !== null) {
        // The status line is the UI's to write, and it may be showing something
        // else by the time anyone looks. The console keeps the reason where it
        // can be found afterwards.
        console.warn(`[gobo] ${warning}`);
        result = { success: true, warning };
      }
    } else {
      // A throw partway through leaves a fragment of a scene in the staging
      // map, which must not reach the wire. Drop it. Any bridge-config or
      // setBPM call the fragment made needs no undoing: it was only ever
      // written to `sideEffects`, a local that goes out of scope unflushed.
      // abortStaging() cannot throw, and it goes first so nothing below can
      // come between a failed run and its rollback.
      abortStaging();
      // Emptying the display registries is best-effort by comparison. One of
      // them throwing is how we can get here, and it would throw again on the
      // way out, turning an eval error that evalCode reports as a value into an
      // exception its callers have no path for. The failure is already in
      // `result`; a stale swatch in a panel is not worth losing it over.
      try {
        for (const restore of putBack) restore();
        clearVizRegistry();
        clearSimFixtures();
        clearScreens();
        clearFixtureActivity();
      } catch {
        // Nothing left to do; the rig is already back on the old scene.
      }
    }
  }

  return result;
}
