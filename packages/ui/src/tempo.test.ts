import { describe, it, expect } from 'vitest';

import { readBpm, showBpm, tappedBpm } from './tempo.js';

describe('the bpm field', () => {
  it('takes a fractional tempo', () => {
    expect(readBpm('124.5')).toBe(124.5);
    expect(readBpm(' 124,5 ')).toBe(124.5);
    expect(readBpm('128')).toBe(128);
  });

  it('refuses what is not a tempo from 1 to 400', () => {
    for (const text of ['', 'fast', '0', '401', '-20', '.']) expect(readBpm(text)).toBeNull();
  });

  it('shows at most two decimals, and none it does not need', () => {
    expect([128, 127.5, 122.9616, 0.51 * 240].map(showBpm)).toEqual(['128', '127.5', '122.96', '122.4']);
  });
});

describe('tap tempo', () => {
  const taps = (bpm: number, n = 8): number[] => Array.from({ length: n }, (_, i) => 1000 + (i * 60000) / bpm);

  it('reads the tempo of even taps, halves included', () => {
    for (const bpm of [70, 124, 127.5, 128, 174]) expect(tappedBpm(taps(bpm))).toBe(bpm);
  });

  it('is not thrown by a missed tap', () => {
    for (let missed = 1; missed < 7; missed++) {
      expect(tappedBpm(taps(128).filter((_, i) => i !== missed))).toBe(128);
    }
  });

  it('is not thrown by a tap that lands twice', () => {
    const times = taps(128);
    times.splice(4, 0, times[3] + 40);
    expect(tappedBpm(times)).toBe(128);
  });

  it('settles uneven fingers on the track', () => {
    const wobble = [0, 9, -7, 4, -10, 8, -3, 2];
    expect(tappedBpm(taps(128).map((t, i) => t + wobble[i]))).toBe(128);
  });

  it('has no answer for one tap, or two at once', () => {
    expect(tappedBpm([])).toBeNull();
    expect(tappedBpm([5])).toBeNull();
    expect(tappedBpm([5, 5])).toBeNull();
  });
});
