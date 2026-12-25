/**
 * .solo() and .off() on every shape of light: what stays lit, and that neither
 * is reported as two looks colliding.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  tick, clearDefs, beginStaging, commitStaging, getUniverseBuffer, getOverwrittenChannels,
} from './dmx.js';
import { fixture, defineFixture, rgbStrip, rgbwStrip, monoStrip, group, clearFixtureActivity } from './fixtures.js';
import { COLORS } from './colors.js';

const { red, blue } = COLORS;

beforeEach(() => {
  clearDefs();
  clearFixtureActivity();
  beginStaging();
});

/** Commit what the test wrote and read the first channels back. */
function frame(count: number): number[] {
  commitStaging();
  tick(0);
  return Array.from(getUniverseBuffer(0).slice(0, count));
}

for (const [layout, perPixel] of [['rgb', 3], ['rgbw', 4], ['mono', 1]] as const) {
  defineFixture(`solo-bar-${layout}`, {
    name: 'Solo bar', manufacturer: 'Generic', type: 'generic', channelCount: 1 + 2 * perPixel,
    channels: [
      { offset: 0, name: 'dim', type: 'intensity' },
      { offset: 1, name: 'pixels', type: 'strip', pixelCount: 2, pixelLayout: layout },
    ],
  });
}

describe('soloing the pixels inside a fixture', () => {
  it.each([['rgb', 7], ['rgbw', 9], ['mono', 3]] as const)(
    'keeps the %s bar lit and darkens the rest',
    (layout, span) => {
      const bar = fixture(1, `solo-bar-${layout}`);
      const par = fixture(1 + span, 'rgb');
      bar.full();
      par.color(red);
      (bar.pixels as { solo(): void }).solo();
      const out = frame(span + 3);
      expect(out.slice(0, span)).toEqual(new Array(span).fill(255));
      expect(out.slice(span)).toEqual([0, 0, 0]);
    },
  );
});

describe('the set-more-than-once notice', () => {
  it('stays quiet about .solo()', () => {
    const p = fixture(1, 'rgb');
    const q = fixture(4, 'rgb');
    p.color(red);
    q.color(blue);
    q.solo();
    expect(getOverwrittenChannels()).toEqual([]);
    expect(frame(6)).toEqual([0, 0, 0, 0, 0, 255]);
  });

  it('stays quiet about .off() on a fixture, each strip and a group', () => {
    const par = fixture(1, 'dim-rgb');
    const strips = [rgbStrip(10, 2), rgbwStrip(20, 2), monoStrip(30, 2)];
    par.full();
    for (const s of strips) s.full();
    par.off();
    for (const s of strips) s.off();
    const other = fixture(40, 'rgb');
    other.full();
    group(other).off();
    expect(getOverwrittenChannels()).toEqual([]);
    expect(frame(42)).toEqual(new Array(42).fill(0));
  });

  it('still reports two looks after an .off()', () => {
    const p = fixture(1, 'rgb');
    p.color(red);
    p.off();
    (p.red as (v: number) => void)(0.5);
    expect(getOverwrittenChannels().map((c) => c.channel)).toEqual([1]);
  });
});
