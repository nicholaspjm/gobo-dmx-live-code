/** Following a MIDI clock: what the lights read off a stream of ticks. */
import { describe, it, expect } from 'vitest';

import { MidiClock } from './midi-clock.js';

const gap = (bpm: number): number => 60_000 / bpm / 24;

/** A repeatable stand-in for a cable: up to `ms` early or late. */
function jitter(ms: number): () => number {
  let seed = 7;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return ((seed / 2147483647) * 2 - 1) * ms;
  };
}

/** Send `ticks` at a tempo from `from`. Returns when the next one is due. */
function send(clock: MidiClock, ticks: number, bpm: number, from: number, wobble = (): number => 0): number {
  for (let i = 0; i < ticks; i++) clock.tick(from + i * gap(bpm) + wobble());
  return from + ticks * gap(bpm);
}

describe('a midi clock', () => {
  it('has no tempo until there is half a beat of it', () => {
    const c = new MidiClock();
    send(c, 5, 120, 1000);
    expect(c.read(1100, 0)).toBeNull();
  });

  it('reads the tempo to a tenth of a BPM through a wobbling cable', () => {
    const c = new MidiClock();
    const end = send(c, 200, 128, 1000, jitter(2));
    expect(Math.abs(c.bpmAt(end)! - 128)).toBeLessThan(0.1);
  });

  it('is on the beat to a couple of milliseconds through the same cable', () => {
    const c = new MidiClock();
    c.start();
    const wobble = jitter(2);
    for (let i = 0; i < 400; i++) {
      const at = 1000 + i * gap(128);
      c.tick(at + wobble());
      if (i < 30) continue;
      const late = (c.read(at, 0)!.cycle - i / 96) * 96 * gap(128);
      expect(Math.abs(late)).toBeLessThan(2);
    }
  });

  it('starts the song at the first tick after a start', () => {
    const c = new MidiClock();
    let at = send(c, 50, 120, 0);
    c.start();
    at = send(c, 48, 120, at);
    expect(c.read(at, 9)!.cycle).toBeCloseTo(0.5, 6);
  });

  it('carries on from the count it is given when nobody says where the bar is', () => {
    const c = new MidiClock();
    const at = send(c, 48, 120, 0);
    expect(c.read(at, 3.25)!.cycle).toBeCloseTo(3.25, 6);
    expect(c.read(at + 500, 99)!.cycle).toBeCloseTo(3.5, 6);
  });

  it('continues where the song was stopped', () => {
    const c = new MidiClock();
    c.start();
    let at = send(c, 96, 120, 0);
    c.stop();
    at = send(c, 30, 120, at);              // some gear never stops ticking
    c.resume();
    at = send(c, 24, 120, at);
    expect(c.read(at, 0)!.cycle).toBeCloseTo(1.25, 6);
  });

  it.each([600, 950])('keeps its tempo over a stop of %i ms with no ticks in it', (silence) => {
    const c = new MidiClock();
    c.start();
    const end = send(c, 96, 120, 0);
    c.stop();
    c.start();
    const from = end + silence;
    for (let i = 0; i < 48; i++) {
      const at = from + i * gap(120);
      c.tick(at);
      const now = c.read(at, 0)!;
      expect(now.bpm).toBeCloseTo(120, 3);
      expect(now.cycle).toBeCloseTo(i / 96, 6);
    }
  });

  it('finds the new tempo when it starts again at another', () => {
    const c = new MidiClock();
    const end = send(c, 96, 120, 0);
    c.start();
    const at = send(c, 24, 140, end + 600);
    // Within a BPM after one beat, and right on it a bar later.
    expect(Math.abs(c.read(at, 0)!.bpm - 140)).toBeLessThan(1);
    expect(c.read(at, 0)!.cycle).toBeCloseTo(0.25, 2);
    const later = send(c, 96, 140, at);
    expect(c.read(later, 0)!.bpm).toBeCloseTo(140, 2);
  });

  it('goes to a song position', () => {
    const c = new MidiClock();
    let at = send(c, 24, 120, 0);
    c.songPosition(32);                     // two bars of sixteenths
    c.resume();
    at = send(c, 24, 120, at);
    expect(c.read(at, 0)!.cycle).toBeCloseTo(2.25, 6);
  });

  it('follows a change of tempo within a beat', () => {
    const c = new MidiClock();
    c.start();
    let at = send(c, 192, 120, 0);
    at = send(c, 24, 140, at);
    expect(Math.abs(c.bpmAt(at)! - 140)).toBeLessThan(1.5);
    expect(c.read(at, 0)!.cycle).toBeCloseTo(2.25, 2);
  });

  it('is gone a second after the last tick, and does not guess the bar when it returns', () => {
    const c = new MidiClock();
    c.start();
    const at = send(c, 96, 120, 0);
    expect(c.read(at + 900, 0)).not.toBeNull();
    expect(c.read(at + 1100, 0)).toBeNull();
    const back = send(c, 24, 120, at + 5000);
    expect(c.read(back, 7.5)!.cycle).toBeCloseTo(7.5, 6);
  });

  it('syncs to the nearest beat when the sender has said where they are', () => {
    const c = new MidiClock();
    c.start();
    const at = send(c, 120, 120, 0);        // beat five
    c.resync(at + 60);                      // a finger 60 ms late
    expect(c.read(at, 0)!.cycle).toBeCloseTo(0, 6);
  });

  it('syncs to the press when nobody knows where the beats are', () => {
    const c = new MidiClock();
    const at = send(c, 120, 120, 0);
    c.read(at, 0);
    c.resync(at + 60);
    expect(c.read(at + 60, 0)!.cycle).toBeCloseTo(0, 6);
  });
});
