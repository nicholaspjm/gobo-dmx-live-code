/**
 * Decides which clock ticks also send a frame.
 *
 * The clock ticks about every 16 ms and frames leave at 25 to 44 a second, so
 * a frame nearly always goes out on the first tick after it was due. Measuring
 * the next interval from that tick would add the lateness to every frame, and
 * a 44 Hz setting would send at 31. Each frame is timed from when the last one
 * was due instead, so the lateness does not build up.
 */
export class SendPacer {
  private due = -Infinity;

  /** Whether to send on this tick. Call once per tick, with the time in ms. */
  ready(nowMs: number, rateHz: number): boolean {
    if (nowMs < this.due) return false;
    const interval = 1000 / rateHz;
    // After a stall the missed frames are gone. Starting again from now sends
    // one frame rather than a burst.
    this.due = nowMs - this.due < interval ? this.due + interval : nowMs + interval;
    return true;
  }
}
