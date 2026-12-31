import { describe, it, expect } from 'vitest';

import { exactTime } from './exact-time.js';

const read = (t: number): string => {
  const { n, d } = exactTime(t);
  let [a, b] = [n < 0n ? -n : n, d];
  while (b !== 0n) [a, b] = [b, a % b];
  return `${n / a}/${d / a}`;
};

describe('exactTime', () => {
  it('keeps the time of a frame exactly', () => {
    expect(read(0)).toBe('0/1');
    expect(read(3)).toBe('3/1');
    expect(read(1.5)).toBe('3/2');
    expect(read(-0.25)).toBe('-1/4');
    expect(read(10000 + 1201 / 65536)).toBe(`${10000 * 65536 + 1201}/65536`);
  });

  it('finds the fraction a step begins on, near the start and hours in', () => {
    for (const cycle of [0, 1, 17, 3333, 9999, 100000]) {
      for (const [n, d] of [[1, 3], [2, 3], [1, 7], [5, 12], [3, 5], [11, 48], [1, 96], [63, 100]]) {
        expect(read(cycle + n / d)).toBe(`${cycle * d + n}/${d}`);
      }
    }
  });

  it('stays within a double of any other time', () => {
    for (const t of [Math.PI, 3333.3000001, 0.1 + 0.2, 7200.123456789, 5000.0000007, 1e-7]) {
      const { n, d } = exactTime(t);
      expect(Math.abs(Number(n) / Number(d) - t)).toBeLessThan(1e-7);
    }
  });
});
