/**
 * Scheduler: drives the pattern engine from a Web Worker clock.
 *
 * cyclePos is an ever-increasing float: integer part = cycle number,
 * fractional part = position within that cycle (0.0 to 1.0).
 * At 120 BPM with 4 beats per cycle, 1 cycle = 2 seconds.
 *
 * The clock lives in a Worker (see clockWorker.ts) because Chromium throttles
 * main-thread timers on backgrounded tabs:
 * requestAnimationFrame pauses entirely and setInterval is clamped to 1 Hz.
 * Workers run at full rate regardless of tab visibility, so DMX output keeps
 * flowing during alt-tab.
 *
 * The worker only fires "tick" messages; pattern eval and DMX writes happen on
 * the main thread via onTick callbacks. The increment per tick is computed from
 * wall-clock elapsed time, so BPM stays accurate without drift at any tick rate.
 */

import { createClockWorker } from './clockWorker.js';

const BEATS_PER_CYCLE = 4;
const TICK_INTERVAL_MS = 16; // ~60 Hz, faster than any send rate on offer

/**
 * The longest gap between ticks that still counts as the show running.
 *
 * A blocked page (a dialog, a long garbage collection) goes quiet for a moment
 * while the music carries on, so the count has to cover the gap or the scene
 * comes back off the beat. Past this the machine was asleep, and the count
 * moves on by SLEEP_STEP_S instead of leaping.
 */
const LONGEST_STALL_S = 3;
const SLEEP_STEP_S = 0.1;

/**
 * Ticks closer together than this are the ones that queued up during a stall.
 * They would all evaluate the scene at the same moment, so they are skipped.
 * No time is lost: the next tick measures from the last one that ran.
 */
const QUEUED_TICK_MS = 4;

export type TickCallback = (cyclePos: number, delta: number) => void;

/** Somebody else's clock, which the count can follow. See midi-clock.ts. */
export interface OutsideClock {
  /** Where the music is, or null when the clock is not arriving. */
  read(nowMs: number, cyclePos: number): { cycle: number; bpm: number } | null;
  /** The tempo alone, which asking for settles nothing. */
  bpmAt(nowMs: number): number | null;
  /** Make this moment the top of a cycle. */
  resync(nowMs: number): void;
}

/**
 * A step back smaller than this many cycles is the reading settling, and the
 * count waits for it. Going back over a bar line would play its first step
 * twice. A larger one is the song having moved.
 */
const SETTLING = 1 / 8;

let _bpm = 120;
let _cyclePos = 0.0;
let _worker: Worker | null = null;
/** The clock when no worker could be had. See start(). */
let _timer: ReturnType<typeof setInterval> | null = null;
let _running = false;
let _lastTickMs = 0;
const _callbacks = new Set<TickCallback>();
// One-shot latch for the callback error log below. Reset by start() so each
// run of the scheduler gets one line.
let _tickErrorLogged = false;
let _outside: OutsideClock | null = null;
/** Whether the last tick took its position from the outside clock. */
let _following = false;

/** Follow a clock, or null to keep our own time. The tempo stays where the
 *  outside clock left it, and so does the count. */
export function followClock(clock: OutsideClock | null): void {
  _outside = clock;
  if (clock === null) _following = false;
}

/** Whether the tempo is coming from outside, so setting one does nothing. */
export function isFollowingClock(): boolean {
  if (_outside === null) return false;
  // Stopped, nothing ticks to keep _following up to date, and the tempo on
  // screen should be the music's all the same.
  return _running ? _following : _outside.bpmAt(performance.now()) !== null;
}

/**
 * Scene code calls this straight out of the eval sandbox, so `value` is
 * whatever the user's expression produced: setBPM(), parseInt('fast') and a
 * typo'd variable all arrive as NaN. The clamp cannot catch that on its own,
 * because Math.max/Math.min propagate NaN. Once NaN reaches the cycle
 * accumulator it absorbs every later addition, so one bad call silently stops
 * every pattern. Non-finite input is ignored and the last good tempo kept.
 */
export function setBPM(value: number): void {
  if (!Number.isFinite(value)) return;
  // The music has the tempo. A scene says setcpm() on every run, and taking it
  // would knock the lights off the beat until the next tick.
  if (isFollowingClock()) return;
  _bpm = Math.max(1, Math.min(400, value));
}

export function getBPM(): number {
  if (!_running && _outside !== null) return _outside.bpmAt(performance.now()) ?? _bpm;
  return _bpm;
}

/** Current cycle position (ever-increasing). Fractional part = phase 0-1. */
export function getCyclePos(): number {
  return _cyclePos;
}

/** Phase within the current cycle, 0.0 → <1.0 */
export function getCycleFraction(): number {
  return _cyclePos % 1;
}

/**
 * Put the count back to the top of a cycle, without touching the tempo.
 *
 * Tapping a tempo sets the speed but not the downbeat, so a set can be at the
 * right BPM and half a bar out. This moves the downbeat.
 *
 * Separate from stop()/start(), which also zero the accumulator:
 * restarting the clock costs the few milliseconds a replacement worker takes
 * to come up, and no tick runs in that window, so the rig holds its last frame
 * and a resync can be seen as a stutter. This is a single assignment between
 * ticks, so nothing is dropped.
 */
export function resetPhase(): void {
  _outside?.resync(performance.now());
  _cyclePos = 0;
}

/** Register a tick callback. Returns an unsubscribe function. */
export function onTick(cb: TickCallback): () => void {
  _callbacks.add(cb);
  return () => _callbacks.delete(cb);
}

/** Handler for 'tick' messages posted by the clock worker. */
function handleTick(): void {
  // Self-heal: cyclePos is an accumulator, so a single non-finite value sticks
  // forever, because NaN absorbs every later addition. Fixing the BPM from the
  // UI does not recover it: cyclePos stays NaN, and start() early-returns
  // while the clock is running, so only stop() clears it. Resetting here as
  // well as guarding setBPM means no route can leave the clock stuck with the
  // rig half-lit.
  if (!Number.isFinite(_cyclePos)) _cyclePos = 0;

  const nowMs = performance.now();
  if (nowMs - _lastTickMs < QUEUED_TICK_MS) return;
  // Seconds elapsed since the previous tick (real wall-clock time)
  const rawDt = Math.max(0, (nowMs - _lastTickMs) / 1000);
  _lastTickMs = nowMs;

  const dtSec = rawDt <= LONGEST_STALL_S ? rawDt : SLEEP_STEP_S;

  // The wall clock advanced by the tempo, or the music when it is telling us
  // where it is. If that goes quiet the count carries on at its last tempo.
  const before = _cyclePos;
  const outside = _outside?.read(nowMs, _cyclePos) ?? null;
  _following = outside !== null;
  if (outside === null) {
    _cyclePos += (_bpm / 60 / BEATS_PER_CYCLE) * dtSec;
  } else {
    _bpm = outside.bpm;
    const back = _cyclePos - outside.cycle;
    // Never below zero: sync can come a little ahead of the beat it is for.
    if (back <= 0 || back > SETTLING) _cyclePos = Math.max(0, outside.cycle);
  }
  const inc = _cyclePos - before;

  for (const cb of _callbacks) {
    try {
      cb(_cyclePos, inc);
    } catch (err) {
      // Keep the clock running: one broken subscriber must not stop the others
      // from ticking or stop the timebase.
      //
      // Nothing here reaches the UI. The eval error display only shows the
      // result of evalCode(), which has already reported success by the time a
      // tick runs, so a callback that throws every frame is otherwise
      // invisible. Callbacks whose failures the operator needs to see must
      // surface them themselves (dmx.tick() does this for pattern queries).
      //
      // Logged once per run: at ~60 Hz a repeating throw would bury the
      // console and eat the frame budget.
      if (!_tickErrorLogged) {
        _tickErrorLogged = true;
        console.error('[gobo] tick callback threw; further occurrences are not logged:', err);
      }
    }
  }
}

export function start(): void {
  if (_running) return;
  _running = true;
  _cyclePos = 0;
  _lastTickMs = performance.now();
  _tickErrorLogged = false;
  try {
    _worker = createClockWorker();
    _worker.onmessage = handleTick;
    _worker.onerror = tickWithoutWorker;
    _worker.postMessage({ type: 'start', intervalMs: TICK_INTERVAL_MS });
  } catch {
    tickWithoutWorker();
  }
}

/**
 * Keep time on the page itself when the worker will not start.
 *
 * A scene that reads as running with no clock behind it holds one frame for
 * ever. A timer here runs at full rate while the tab is in front, which is
 * most of a show, and the console says what it cannot do.
 */
function tickWithoutWorker(): void {
  _worker?.terminate();
  _worker = null;
  if (!_running || _timer !== null) return;
  console.warn('[gobo] the background clock did not start, so output slows down while this tab is hidden. Keep it in front.');
  _timer = setInterval(handleTick, TICK_INTERVAL_MS);
}

export function stop(): void {
  _running = false;
  _worker?.terminate();
  _worker = null;
  if (_timer !== null) clearInterval(_timer);
  _timer = null;
  _cyclePos = 0;
}

export function isRunning(): boolean {
  return _running;
}
