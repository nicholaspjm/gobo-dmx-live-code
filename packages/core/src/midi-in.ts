/**
 * MIDI in: faders, knobs and pads for playing the lights by hand, without
 * dragging a slider on the screen the code is on.
 *
 *   wash.dim(midi(74))                     a fader or a knob
 *   strb.strobe(pad(36))                   a pad, lit while it is held
 *   cue(verse, chorus, pads(36, 37))       the pad that was hit last
 *
 * Program change is what desks and pad controllers send for "recall number N",
 * so it selects a cue (see cues.ts).
 *
 * Clock is read too, so the lights can follow a mixer, Ableton or Strudel. It
 * is off until asked for, because plenty of gear sends a clock nobody is
 * playing to. midi-clock.ts works out the tempo and the bar.
 *
 * Values arrive 0..127 and are passed on as 0..1, the range every other value
 * in a scene uses. Nothing here needs to know what a channel is.
 *
 * The browser asks for permission once. A scene cannot ask for it: it only
 * notes that it uses MIDI (midiAskedFor()), and the page turns MIDI on after
 * the run, because the key press that ran the scene is the gesture browsers
 * want to see. A light on a fader nobody can hear yet sits at its start value.
 */

import { checkOptions } from './colors.js';
import type { PatternLike } from './dmx.js';
import { liveValue } from './controls.js';
import { selectCueIndex } from './cues.js';
import { CLOCK_LOST_MS, MidiClock } from './midi-clock.js';
import { followClock } from './scheduler.js';

/** Minimal shape of the Web MIDI API, so this file builds without DOM MIDI types. */
interface MidiMessage {
  data: Uint8Array | number[];
  /** When it arrived, on the performance.now() clock. */
  timeStamp?: number;
}
interface MidiInputLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  /** 'disconnected' once it has been unplugged. */
  state?: string;
  onmidimessage: ((e: MidiMessage) => void) | null;
}
interface MidiAccessLike {
  inputs: Map<string, MidiInputLike> | { values(): IterableIterator<MidiInputLike> };
  onstatechange: ((e: unknown) => void) | null;
}
interface NavigatorWithMidi {
  requestMIDIAccess?: (options?: { sysex?: boolean }) => Promise<MidiAccessLike>;
}

function midiApi(): NavigatorWithMidi | null {
  const nav = globalThis.navigator as unknown as NavigatorWithMidi | undefined;
  return nav?.requestMIDIAccess ? nav : null;
}

/** Whether this browser exposes Web MIDI at all. Chrome, Edge and Firefox do. */
export function isMidiSupported(): boolean {
  return midiApi() !== null;
}

let _access: MidiAccessLike | null = null;
let _enabled = false;
const _statusListeners = new Set<(enabled: boolean) => void>();

/**
 * The latest value of every fader heard, twice: under "channel:number", and
 * under "any:number" for whichever channel sent it last.
 *
 * A scene that names no channel takes any, because the number is what is
 * printed in the manual and pads mostly send on channel 10. Two boxes that send
 * the same number are told apart by { channel }.
 */
const _values = new Map<string, number>();

/** A pad, stored under the same two keys. */
interface PadState {
  /** How hard it was hit, 0..1. */
  level: number;
  held: boolean;
  /** When it was let go, on the performance.now() clock. */
  upAt: number;
  /** Counts up with every hit on any pad, so the last one can be found. */
  hit: number;
  /** The input it is on, so a pulled cable lets go of it. */
  input: string;
}
const _pads = new Map<string, PadState>();
let _hits = 0;

/**
 * The pads a scene uses as switches, by the same keys. Made when a scene asks
 * for one and kept across runs, as a slider's position is: it is where the
 * performer left it.
 */
const _switches = new Map<string, { on: boolean; offAt: number }>();

/** A fader or a pad that has been heard from, for the panel to list. */
export interface MidiControl {
  kind: 'fader' | 'pad';
  number: number;
  channel: number;
}

/** Newest first. A control keeps its place once it is in the list, so the row
 *  somebody is reading does not move under them. */
const _heard: MidiControl[] = [];

/** Told when a fader moves or a pad is hit. */
const _inputListeners = new Set<(control: MidiControl) => void>();

type ChannelKey = number | 'any';
const key = (channel: ChannelKey, number: number): string => `${channel}:${number}`;

export function onMidiStatusChange(fn: (enabled: boolean) => void): void {
  _statusListeners.add(fn);
}

export function isMidiEnabled(): boolean {
  return _enabled;
}

/** Every fader and pad heard from since MIDI was turned on, newest first. */
export function getHeardControls(): readonly MidiControl[] {
  return _heard;
}

/** Where a control is now, 0..1. */
export function getMidiLevel({ kind, channel, number }: MidiControl): number {
  if (kind === 'fader') return _values.get(key(channel, number)) ?? 0;
  const pad = _pads.get(key(channel, number));
  return pad?.held ? pad.level : 0;
}

/** Hear about each fader as it moves and each pad as it is hit. */
export function onMidiInput(fn: (control: MidiControl) => void): void {
  _inputListeners.add(fn);
}

/** Set when a scene uses MIDI, and cleared by midiAskedFor(). */
let _asked = false;

/** Whether a scene has used midi() or pad() since this was last called. */
export function midiAskedFor(): boolean {
  const asked = _asked;
  _asked = false;
  return asked;
}

function heard(control: MidiControl): void {
  const same = (c: MidiControl): boolean =>
    c.kind === control.kind && c.number === control.number && c.channel === control.channel;
  if (!_heard.some(same)) _heard.unshift(control);
  for (const fn of _inputListeners) fn(control);
}

/** The names of the inputs currently attached, for the panel. */
export function getMidiInputNames(): string[] {
  return inputs().filter((i) => i.state !== 'disconnected').map((i) => i.name ?? i.id);
}

// ─── Clock ───────────────────────────────────────────────────────────────────

/** Set while the lights follow the MIDI clock, so a reload carries on. */
const CLOCK_ON_KEY = 'gobo-midi-clock-v1';

let _clock = new MidiClock();
let _clockWanted = false;
/** The input the clock is read from. Two at once would be two tempos. */
let _clockFrom: { id: string; name: string; at: number } | null = null;

/** The clock messages: ticks, start, continue, stop and song position. The
 *  rest of what starts at 0xF0 is not a clock, and one of them, active sensing,
 *  many keyboards send three times a second. */
const CLOCK_MESSAGES = new Set([0xf8, 0xfa, 0xfb, 0xfc, 0xf2]);

function handleClock(d: Uint8Array | number[], input: MidiInputLike, at: number): void {
  if (_clockFrom?.id !== input.id) {
    // The first to send one has it until it has been quiet for a moment.
    if (_clockFrom !== null && at - _clockFrom.at <= CLOCK_LOST_MS) return;
    if (_clockFrom !== null) {
      _clock = new MidiClock();
      if (_clockWanted) followClock(_clock);
    }
    _clockFrom = { id: input.id, name: input.name ?? input.id, at };
  }
  _clockFrom.at = at;
  switch (d[0]) {
    case 0xf8: _clock.tick(at); break;
    case 0xfa: _clock.start(); break;
    case 0xfb: _clock.resume(); break;
    case 0xfc: _clock.stop(); break;
    case 0xf2: if (d.length >= 3) _clock.songPosition(d[1] + d[2] * 128); break;
  }
}

/** The clock arriving now: its tempo and the input it comes from, or null. */
export function getMidiClock(): { bpm: number; from: string } | null {
  const bpm = _clock.bpmAt(performance.now());
  return bpm === null || _clockFrom === null ? null : { bpm, from: _clockFrom.name };
}

/** Whether the lights follow the MIDI clock whenever there is one. */
export function isMidiClockWanted(): boolean {
  return _clockWanted;
}

/** Follow the MIDI clock, or go back to keeping our own time. */
export function setMidiClockWanted(on: boolean): void {
  _clockWanted = on;
  followClock(on ? _clock : null);
  try {
    if (on) localStorage.setItem(CLOCK_ON_KEY, '1');
    else localStorage.removeItem(CLOCK_ON_KEY);
  } catch { /* storage is off, so it lasts until the page closes */ }
}

function restoreClockWanted(): void {
  try {
    if (localStorage.getItem(CLOCK_ON_KEY) === '1') setMidiClockWanted(true);
  } catch { /* storage is off */ }
}

function handleMessage(e: MidiMessage, input: MidiInputLike): void {
  const d = e.data;
  if (!d || d.length < 1) return;
  if (d[0] >= 0xf0) {
    if (CLOCK_MESSAGES.has(d[0])) handleClock(d, input, e.timeStamp || performance.now());
    return;
  }
  if (d.length < 2) return;
  const status = d[0] & 0xf0;

  // 0xC0 is program change: one data byte, meaning "recall number N", as sent
  // by desks and pad controllers. It selects a cue.
  if (status === 0xc0) {
    // 1-based, the way cue numbers are on the buttons it comes from.
    selectCueIndex(d[1] + 1);
    return;
  }

  if (d.length < 3) return;
  // The low nibble is the channel.
  const channel = (d[0] & 0x0f) + 1;
  const number = d[1];
  // 0x90 is a note on and 0x80 a note off. Most gear says "off" as a note on
  // with no velocity.
  if (status === 0x90 && d[2] > 0) {
    padDown(channel, number, d[2] / 127, input.id);
    heard({ kind: 'pad', number, channel });
  } else if (status === 0x90 || status === 0x80) {
    padUp(channel, number);
  } else if (status === 0xb0) {
    const value = d[2] / 127;
    // A worn knob chatters by one step without being touched. The light may
    // follow that, but it is not somebody pointing at the knob.
    const moved = Math.abs(value - (_values.get(key(channel, number)) ?? -1)) > 1.5 / 127;
    _values.set(key(channel, number), value);
    _values.set(key('any', number), value);
    if (moved) heard({ kind: 'fader', number, channel });
  }
}

function padDown(channel: number, number: number, level: number, input: string): void {
  // One state under both keys, so letting go finds it whichever was asked for.
  const pad: PadState = { level, held: true, upAt: 0, hit: ++_hits, input };
  for (const k of [key(channel, number), key('any', number)]) {
    _pads.set(k, pad);
    const sw = _switches.get(k);
    if (sw === undefined) continue;
    sw.on = !sw.on;
    if (!sw.on) sw.offAt = performance.now();
  }
}

function padUp(channel: number, number: number): void {
  const pad = _pads.get(key(channel, number));
  if (!pad?.held) return;
  pad.held = false;
  pad.upAt = performance.now();
}

/** Let go of the pads on a box that has been unplugged. It cannot say so. */
function releaseUnplugged(): void {
  const there = new Set(inputs().filter((i) => i.state !== 'disconnected').map((i) => i.id));
  for (const pad of _pads.values()) {
    if (!pad.held || there.has(pad.input)) continue;
    pad.held = false;
    pad.upAt = performance.now();
  }
}

function inputs(): MidiInputLike[] {
  return _access === null ? [] : [...(_access.inputs as { values(): IterableIterator<MidiInputLike> }).values()];
}

function attach(input: MidiInputLike): void {
  input.onmidimessage = (e): void => handleMessage(e, input);
}

/**
 * Ask for MIDI access and start listening.
 *
 * The first time has to come from a user gesture, because browsers refuse the
 * permission prompt otherwise, so the page calls it from a button or right
 * after a run, and scenes cannot. See restoreMidi() for the times after that.
 */
export async function enableMidi(): Promise<void> {
  const nav = midiApi();
  if (!nav?.requestMIDIAccess) {
    throw new Error('This browser has no Web MIDI. Chrome, Edge and Firefox have it; Safari does not.');
  }
  // No sysex: it widens the permission prompt and nothing here reads sysex.
  const access = await nav.requestMIDIAccess({ sysex: false });
  _access = access;
  for (const input of inputs()) attach(input);

  // Attach controllers plugged in later too; the lead often turns up halfway
  // through setting up.
  access.onstatechange = (): void => {
    for (const input of inputs()) attach(input);
    releaseUnplugged();
    for (const fn of _statusListeners) fn(_enabled);
  };

  restoreClockWanted();
  _enabled = true;
  try { localStorage.setItem(MIDI_ON_KEY, '1'); } catch { /* storage is off, so ask again next time */ }
  for (const fn of _statusListeners) fn(true);
}

/** Set once MIDI in has been turned on in this browser. */
const MIDI_ON_KEY = 'gobo-midi-on-v1';

/**
 * Turn MIDI in back on after a reload, if it was on and is still allowed.
 *
 * Never prompts: it goes ahead only when the browser reports the permission as
 * already granted.
 */
export async function restoreMidi(): Promise<boolean> {
  if (_enabled || !isMidiSupported()) return _enabled;
  try {
    if (localStorage.getItem(MIDI_ON_KEY) !== '1') return false;
    const permissions = (globalThis.navigator as unknown as {
      permissions?: { query(d: { name: string }): Promise<{ state: string }> };
    }).permissions;
    if ((await permissions?.query({ name: 'midi' }))?.state !== 'granted') return false;
    await enableMidi();
    return true;
  } catch {
    // No such permission to ask about here. The button still works.
    return false;
  }
}

/** Forget every value and stop listening. Used when a scene is torn down in tests. */
export function resetMidi(): void {
  _values.clear();
  _pads.clear();
  _switches.clear();
  _heard.length = 0;
  _inputListeners.clear();
  _asked = false;
  _enabled = false;
  _access = null;
  _clock = new MidiClock();
  _clockFrom = null;
  _clockWanted = false;
  followClock(null);
}

/** The number and channel of a call, checked. */
function readControl(
  call: string,
  number: unknown,
  opts: { channel?: number },
  todo: string,
): { number: number; channel: ChannelKey } {
  // Noted before anything can throw. A scene with midi() still empty is one
  // whose author is about to move the fader, and that needs MIDI on.
  _asked = true;
  if (number === undefined) {
    throw new Error(`${call}() needs a number. Leave the cursor between the brackets and ${todo}: gobo writes it in.`);
  }
  if (!Number.isInteger(number) || (number as number) < 0 || (number as number) > 127) {
    throw new Error(
      `${call}(${String(number)}): the number of a ${call === 'midi' ? 'fader' : 'pad'} is a whole number from 0 to 127.`,
    );
  }
  const channel = opts.channel ?? 'any';
  if (channel !== 'any' && (!Number.isInteger(channel) || channel < 1 || channel > 16)) {
    throw new Error(`${call}(${String(number)}): channel must be a whole number from 1 to 16 (got ${String(channel)}).`);
  }
  return { number: number as number, channel };
}

/**
 * A fader or a knob, as a pattern.
 *
 * The same shape slider() returns: a value read at query time, so moving the
 * fader moves the light on the next tick without a re-run.
 *
 * An untouched controller reads as its `start` value, so a scene can come up
 * lit before every fader has been moved.
 */
export function midiCC(cc?: number, opts: { channel?: number; start?: number } = {}): PatternLike {
  checkOptions(opts as Record<string, unknown>, ['channel', 'start'], 'midi()');
  const { number, channel } = readControl('midi', cc, opts, 'move a fader or a knob');
  const start = opts.start ?? 0;
  if (!Number.isFinite(start) || start < 0 || start > 1) {
    throw new Error(`midi(${number}): start must be a number from 0 to 1 (got ${String(start)}).`);
  }
  const k = key(channel, number);
  return liveValue(() => _values.get(k) ?? start);
}

/**
 * A pad, a key or a button, as a pattern.
 *
 * As high as it was hit for as long as it is held, then 0, or a fade to it
 * over `fade` seconds. With `toggle` one hit turns it on and the next turns it
 * off, at full either way: a light left on by a soft tap would look broken.
 */
export function midiPad(
  note?: number,
  opts: { channel?: number; toggle?: boolean; fade?: number } = {},
): PatternLike {
  checkOptions(opts as Record<string, unknown>, ['channel', 'toggle', 'fade'], 'pad()');
  const { number, channel } = readControl('pad', note, opts, 'hit a pad');
  const fade = opts.fade ?? 0;
  if (!Number.isFinite(fade) || fade < 0) {
    throw new Error(`pad(${number}): fade is how many seconds it takes to go out (got ${String(fade)}).`);
  }
  const k = key(channel, number);
  /** What is left of a level that went out at `at`. */
  const left = (level: number, at: number): number =>
    (fade === 0 ? 0 : level * Math.max(0, 1 - (performance.now() - at) / (fade * 1000)));

  if (opts.toggle) {
    let sw = _switches.get(k);
    if (sw === undefined) _switches.set(k, sw = { on: false, offAt: -Infinity });
    const state = sw;
    return liveValue(() => (state.on ? 1 : left(1, state.offAt)));
  }
  return liveValue(() => {
    const pad = _pads.get(k);
    if (pad === undefined) return 0;
    return pad.held ? pad.level : left(pad.level, pad.upAt);
  });
}

/**
 * Which of these pads was hit last, counting from 0, so it can choose:
 *
 *   cue(verse, chorus, pads(36, 37))
 *   wash.color(hue(pads(36, 37, 38).mul(1 / 3)))
 *
 * The first one until any has been hit. It stays where it was across a run.
 */
export function midiPads(...notes: unknown[]): PatternLike {
  const last = notes.at(-1);
  const opts = typeof last === 'object' && last !== null ? notes.pop() as { channel?: number } : {};
  checkOptions(opts as Record<string, unknown>, ['channel'], 'pads()');
  if (notes.length === 0) notes.push(undefined);
  const keys = notes.map((n) => {
    const { number, channel } = readControl('pads', n, opts, 'hit a pad');
    return key(channel, number);
  });
  return liveValue(() => {
    let at = 0;
    let newest = 0;
    keys.forEach((k, i) => {
      const hit = _pads.get(k)?.hit ?? 0;
      if (hit > newest) { newest = hit; at = i; }
    });
    return at;
  });
}
