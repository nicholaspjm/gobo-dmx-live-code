/**
 * Working out where the music is from a MIDI clock.
 *
 * A DJ mixer, Ableton, a drum machine or a Strudel tab sends 24 ticks a beat
 * and nothing else: no tempo, and no bar numbers. Each tick also lands a few
 * milliseconds early or late, so reading the tempo off the last gap would have
 * the lights shiver. This fits a straight line through the last bar of ticks
 * and reads the tempo and the position off the line.
 *
 * Start, stop, continue and song position say where the bar is, when the
 * sender has them. Ableton does. A DJ mixer usually sends ticks alone, so the
 * count carries on from wherever it was, and `sync` in the top bar puts the
 * downbeat where the ear hears it.
 *
 * No MIDI and no timers in here, so it can be tested with made-up times.
 */

/** MIDI clock ticks in a beat, by the standard, and in a cycle of four. */
const TICKS_PER_BEAT = 24;
const TICKS_PER_CYCLE = TICKS_PER_BEAT * 4;
/** A song position is counted in sixteenth notes. */
const TICKS_PER_SONG_STEP = 6;

/** How many ticks the line is drawn through: one bar. */
const WINDOW = TICKS_PER_CYCLE;
/** Ticks needed before there is a tempo worth following: half a beat. */
const ENOUGH = 12;
/** Silence for this long means the clock has gone. The slowest tempo gobo runs
 *  at that anyone plays, 20 BPM, has a tick every 125 ms. */
export const CLOCK_LOST_MS = 1000;
/** A tick this far off the line is late in the cable rather than in the music.
 *  Three in a row on one side is the tempo moving. */
const OFF_LINE_MS = 4;
const OFF_LINE_TICKS = 3;

export interface ClockReading {
  /** Where the music is, in cycles. */
  cycle: number;
  bpm: number;
}

export class MidiClock {
  /** Ticks counted since the clock was first heard, and when each arrived. */
  private count = -1;
  private seen: Array<{ n: number; at: number }> = [];
  /** The line through them: tick number at time t is n0 + (t - t0) * rate. */
  private line: { n0: number; t0: number; rate: number } | null = null;
  private offLine = 0;

  /** What to add to a tick number to get the place in the song. Null until
   *  something says: a start, or the first time the position is asked for. */
  private offset: number | null = null;
  /** Whether that came from the sender's own start, so beats are known. */
  private placed = false;
  /** The song position the next tick lands on, after a start or a continue. */
  private next: number | null = null;
  /** Where the song was stopped, for a continue. */
  private stoppedAt: number | null = null;
  /** Set by a start or a continue, until the tick that follows it. */
  private restarted = false;

  /** One tick, 0xF8. */
  tick(at: number): void {
    const last = this.seen[this.seen.length - 1];
    if (last !== undefined && at - last.at > CLOCK_LOST_MS) {
      // Ticks went missing, so the count says nothing about the bar any more.
      this.seen = [];
      this.line = null;
      this.offset = null;
      this.placed = false;
    }
    this.count++;
    if (this.restarted) this.closeGap(at);
    this.restarted = false;
    if (this.next !== null) {
      this.offset = this.next - this.count;
      this.placed = true;
      this.next = null;
      this.stoppedAt = null;
    }
    this.noticeTempoChange(at);
    this.seen.push({ n: this.count, at });
    if (this.seen.length > WINDOW) this.seen.shift();
    this.line = fit(this.seen);
  }

  /** Start, 0xFA: the next tick is the first of the song. */
  start(): void {
    this.restarted = true;
    this.next = 0;
  }

  /** Continue, 0xFB: the next tick picks up where the song stopped. */
  resume(): void {
    this.restarted = true;
    if (this.stoppedAt !== null) this.next = this.stoppedAt;
  }

  /** Stop, 0xFC. The lights carry on, and a continue comes back to here. */
  stop(): void {
    if (this.placed && this.offset !== null) this.stoppedAt = this.count + 1 + this.offset;
  }

  /** Song position, 0xF2, in sixteenth notes. A continue follows it. */
  songPosition(sixteenths: number): void {
    this.stoppedAt = sixteenths * TICKS_PER_SONG_STEP;
  }

  /** The tempo being sent, or null when no clock is arriving. */
  bpmAt(now: number): number | null {
    const last = this.seen[this.seen.length - 1];
    if (this.line === null || last === undefined || this.seen.length < ENOUGH) return null;
    if (now - last.at > CLOCK_LOST_MS) return null;
    const bpm = (this.line.rate * 60_000) / TICKS_PER_BEAT;
    return bpm >= 1 && bpm <= 400 ? bpm : null;
  }

  /**
   * Where the music is now, or null when no clock is arriving. `cycle` is the
   * count the lights are on, which a sender that never says where its bars are
   * carries on from.
   */
  read(now: number, cycle: number): ClockReading | null {
    const bpm = this.bpmAt(now);
    if (bpm === null) return null;
    const n = this.tickAt(now);
    this.offset ??= cycle * TICKS_PER_CYCLE - n;
    return { cycle: (n + this.offset) / TICKS_PER_CYCLE, bpm };
  }

  /**
   * Call this moment the top of a cycle. When the sender has said where its
   * beats are, the nearest beat is, since a finger is less exact than they are.
   */
  resync(now: number): void {
    if (this.bpmAt(now) === null) return;
    const n = this.tickAt(now);
    if (this.placed && this.offset !== null) {
      this.offset -= Math.round((n + this.offset) / TICKS_PER_BEAT) * TICKS_PER_BEAT;
    } else {
      this.offset = -n;
    }
  }

  private tickAt(now: number): number {
    const { n0, t0, rate } = this.line!;
    return n0 + (now - t0) * rate;
  }

  /**
   * Some gear stops its ticks while it is stopped. A line drawn across that
   * silence would read as a much slower tempo, so carry the one it had up to
   * this tick. If the tempo is another now, noticeTempoChange() finds out.
   */
  private closeGap(at: number): void {
    const last = this.seen[this.seen.length - 1];
    if (last === undefined) return;
    const enough = this.line !== null && this.seen.length >= ENOUGH;
    if (!enough) { this.seen = []; this.line = null; return; }
    const { rate } = this.line!;
    if ((at - last.at) * rate < 2) return;        // it kept ticking
    this.seen = Array.from({ length: ENOUGH }, (_, i) => ({ n: this.count - ENOUGH + i, at: at - (ENOUGH - i) / rate }));
    this.line = fit(this.seen);
    this.offLine = 0;
  }

  /** Forget the ticks from before a change of tempo, which would drag on it. */
  private noticeTempoChange(at: number): void {
    if (this.line === null || this.seen.length < ENOUGH) return;
    const { n0, t0, rate } = this.line;
    const off = at - (t0 + (this.count - n0) / rate);
    if (Math.abs(off) < OFF_LINE_MS) this.offLine = 0;
    else this.offLine = Math.sign(off) === Math.sign(this.offLine) ? this.offLine + Math.sign(off) : Math.sign(off);
    if (Math.abs(this.offLine) < OFF_LINE_TICKS) return;
    this.offLine = 0;
    // Enough left to have a tempo at once, and few enough to forget quickly.
    this.seen = this.seen.slice(-ENOUGH);
  }
}

/** The straight line through the ticks, by least squares. */
function fit(seen: ReadonlyArray<{ n: number; at: number }>): { n0: number; t0: number; rate: number } | null {
  if (seen.length < 2) return null;
  const n0 = seen.reduce((sum, s) => sum + s.n, 0) / seen.length;
  const t0 = seen.reduce((sum, s) => sum + s.at, 0) / seen.length;
  let across = 0;
  let along = 0;
  for (const s of seen) {
    across += (s.n - n0) * (s.at - t0);
    along += (s.at - t0) ** 2;
  }
  return along > 0 && across > 0 ? { n0, t0, rate: across / along } : null;
}
