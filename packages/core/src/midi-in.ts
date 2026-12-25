/**
 * MIDI in: hardware faders for riding levels during a show without dragging a
 * slider on the screen the code is on.
 *
 * Reads continuous controllers and program change. A CC maps to a level, which
 * is what a channel takes. Program change is what desks and pad controllers
 * send for "recall number N", so it selects a cue (see cues.ts); it is the one
 * way a hardware button can change which look is live.
 *
 * Clock is read too, so the lights can follow a mixer, Ableton or Strudel. It
 * is off until asked for, because plenty of gear sends a clock nobody is
 * playing to. midi-clock.ts works out the tempo and the bar.
 *
 * Notes are not handled. A note needs a decision about whether it latches and
 * for how long, which this module would have to guess; program change needs no
 * such decision.
 *
 * Values arrive 0..127 and are passed on as 0..1, the range every other value
 * in a scene uses. Nothing here needs to know what a channel is.
 *
 * The browser requires a user gesture and a permission prompt, so enabling is
 * driven from a button in the outputs panel, as choosing a USB interface is.
 */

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
 * The latest value of every controller seen, keyed "channel:cc".
 *
 * Kept per channel as well as per controller, because two controllers on one
 * desk often send the same CC number on different channels, and a scene that
 * asked for one and silently got the other would be hard to debug mid-show.
 */
const _values = new Map<string, number>();

/** Controllers seen since enabling, newest first, for the panel to list. */
const _seen: Array<{ channel: number; cc: number; at: number }> = [];

const key = (channel: number, cc: number): string => `${channel}:${cc}`;

export function onMidiStatusChange(fn: (enabled: boolean) => void): void {
  _statusListeners.add(fn);
}

export function isMidiEnabled(): boolean {
  return _enabled;
}

/** Every controller that has moved since MIDI was enabled, newest first. */
export function getSeenControllers(): ReadonlyArray<{ channel: number; cc: number; at: number }> {
  return _seen;
}

/** The names of the inputs currently attached, for the panel. */
export function getMidiInputNames(): string[] {
  if (!_access) return [];
  const it = (_access.inputs as { values(): IterableIterator<MidiInputLike> }).values();
  return [...it].map((i) => i.name ?? i.id);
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
  // by desks and pad controllers. It selects a cue. Notes are not handled
  // (see the file header).
  if (status === 0xc0) {
    // 1-based, the way cue numbers are on the buttons it comes from.
    selectCueIndex(d[1] + 1);
    return;
  }

  if (d.length < 3) return;
  // 0xB0 is the control-change status; the low nibble is the channel.
  if (status !== 0xb0) return;
  const channel = (d[0] & 0x0f) + 1;
  const cc = d[1];
  const value = d[2] / 127;
  _values.set(key(channel, cc), value);

  // Remembered so the panel can say "move a fader and it will appear here",
  // which shows what number the hardware sends without a manual. Newest
  // first, one row per controller.
  const at = Date.now();
  const existing = _seen.findIndex((s) => s.channel === channel && s.cc === cc);
  if (existing !== -1) _seen[existing].at = at;
  else _seen.unshift({ channel, cc, at });
}

function attach(input: MidiInputLike): void {
  input.onmidimessage = (e): void => handleMessage(e, input);
}

/**
 * Ask for MIDI access and start listening.
 *
 * The first time has to come from a user gesture, because browsers refuse the
 * permission prompt otherwise, so the UI drives this from a button and scenes
 * cannot call it. See restoreMidi() for the times after that.
 */
export async function enableMidi(): Promise<void> {
  const nav = midiApi();
  if (!nav?.requestMIDIAccess) {
    throw new Error('This browser has no Web MIDI. Chrome, Edge and Firefox have it; Safari does not.');
  }
  // No sysex: it widens the permission prompt and nothing here reads sysex.
  const access = await nav.requestMIDIAccess({ sysex: false });
  _access = access;

  const inputs = (access.inputs as { values(): IterableIterator<MidiInputLike> }).values();
  for (const input of [...inputs]) attach(input);

  // Attach controllers plugged in later too; the lead often turns up halfway
  // through setting up.
  access.onstatechange = (): void => {
    const later = (access.inputs as { values(): IterableIterator<MidiInputLike> }).values();
    for (const input of [...later]) attach(input);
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
  _seen.length = 0;
  _clock = new MidiClock();
  _clockFrom = null;
  _clockWanted = false;
  followClock(null);
}

/**
 * A controller, as a pattern.
 *
 * The same shape slider() returns: a value read at query time, so moving the
 * fader moves the light on the next tick without a re-run.
 *
 * An untouched controller reads as its `start` value, so a scene can come up
 * lit before every fader has been moved.
 */
export function midiCC(cc: number, opts: { channel?: number; start?: number } = {}): PatternLike {
  if (!Number.isInteger(cc) || cc < 0 || cc > 127) {
    throw new Error(`midi(${String(cc)}): a controller number is a whole number from 0 to 127.`);
  }
  const channel = opts.channel ?? 1;
  if (!Number.isInteger(channel) || channel < 1 || channel > 16) {
    throw new Error(`midi(${cc}): channel must be a whole number from 1 to 16 (got ${String(channel)}).`);
  }
  const start = opts.start ?? 0;
  if (!Number.isFinite(start) || start < 0 || start > 1) {
    throw new Error(`midi(${cc}): start must be a number from 0 to 1 (got ${String(start)}).`);
  }
  if (!_enabled) {
    throw new Error(
      `midi(${cc}): MIDI is not connected yet. Open the outputs panel from the connection light and `
      + 'turn on midi in, then run again. The browser asks for permission once.',
    );
  }
  const k = key(channel, cc);
  return liveValue(() => _values.get(k) ?? start);
}
