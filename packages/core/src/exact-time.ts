/**
 * Turning a time in cycles into the exact fraction Strudel works in.
 *
 * Given a number, fraction.js looks for the simplest fraction beside it one
 * step at a time, and the search is longest right next to a simple one. Cycle
 * 3333.3 is read as 0.33333 of 10000, so it walks along beside 1/3 for
 * thousands of steps. Every channel asks twice a frame, so a strip that took
 * 3 ms at the start of a set took over 100 ms an hour and three quarters in,
 * at 120 BPM, and again around 5000 and 10000. This finds the same fraction in
 * a handful of steps, however long the set has been running.
 */

/** Times on this grid are exact already, and every frame's time is. */
const GRID = 1048576;

/** The longest denominator looked for, the same as fraction.js. */
const MAX_DENOMINATOR = 10_000_000;

/** A fraction as fraction.js takes one, with nothing left for it to work out. */
export interface ExactTime {
  n: bigint;
  d: bigint;
}

export function exactTime(time: number): ExactTime {
  const onGrid = time * GRID;
  if (Number.isInteger(onGrid)) return { n: BigInt(onGrid), d: BigInt(GRID) };

  // The whole cycles are kept apart, so that a third of a cycle is as easy to
  // recognise at cycle 100000 as at cycle 0.
  const cycles = Math.floor(time);
  const part = time - cycles;
  // What rounding to a double can have moved it by.
  const near = Math.max(1, Math.abs(time)) * 2 * Number.EPSILON;

  // Continued fractions: each step is the best fraction for its size.
  let [n0, d0, n1, d1] = [0, 1, 1, 0];
  let rest = part;
  for (;;) {
    const whole = Math.floor(rest);
    const n = whole * n1 + n0;
    const d = whole * d1 + d0;
    if (d > MAX_DENOMINATOR) break;
    [n0, d0, n1, d1] = [n1, d1, n, d];
    const left = rest - whole;
    if (left === 0 || Math.abs(part - n / d) <= near) break;
    rest = 1 / left;
  }
  return { n: BigInt(cycles) * BigInt(d1) + BigInt(n1), d: BigInt(d1) };
}
