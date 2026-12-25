/**
 * CMY heads: a white lamp with cyan, magenta and yellow flags in front of it.
 *
 * Full on all three flags is black and 0 is white, so every call that means
 * "more light" or "this colour" has to run them backwards.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  tick, clearDefs, beginStaging, commitStaging, getUniverseBuffer, mapLightChannels, scaledBy,
  type PatternLike,
} from './dmx.js';
import {
  fixture, defineFixture, group, clearFixtureActivity, raiseImpliedDimmers, raiseImpliedEmitters,
  type ChannelDef, type FixtureInstance,
} from './fixtures.js';
import { COLORS } from './colors.js';

const { red, cyan } = COLORS;

beforeEach(() => {
  clearDefs();
  clearFixtureActivity();
  beginStaging();
});

function patch(id: string, names: string[]): FixtureInstance {
  const channels = names.map((name, offset): ChannelDef =>
    ({ offset, name, type: name === 'dim' ? 'intensity' : 'color' }));
  defineFixture(id, { name: id, manufacturer: 'Test', type: 'moving-head', channelCount: names.length, channels });
  return fixture(1, id);
}
const head = () => patch('cmy-head', ['dim', 'cyan', 'magenta', 'yellow']);
const bare = () => patch('cmy-bare', ['cyan', 'magenta', 'yellow']);

/** Finish the run the way eval.ts does, and read the first channels at `t`. */
function finish(count = 4, t = 0): number[] {
  raiseImpliedDimmers();
  raiseImpliedEmitters();
  commitStaging();
  tick(t);
  return Array.from(getUniverseBuffer(0).slice(0, count));
}

const set = (light: FixtureInstance, name: string, v: number): void =>
  (light[name] as (v: number) => void)(v);
const blink: PatternLike = { queryArc: (b) => [{ value: b % 1 < 0.5 ? 1 : 0 }] };

describe('a CMY head', () => {
  it('is an open white beam when only the dimmer is up', () => {
    set(head(), 'dim', 1);
    expect(finish()).toEqual([255, 0, 0, 0]);
  });

  it('is white at full() and at mono()', () => {
    head().full();
    expect(finish()).toEqual([255, 0, 0, 0]);
    clearFixtureActivity();
    beginStaging();
    head().mono(0.5);
    expect(finish()).toEqual([128, 0, 0, 0]);
  });

  it('mixes a colour backwards, and raises its dimmer', () => {
    head().color(red);
    expect(finish()).toEqual([255, 0, 255, 255]);
    clearFixtureActivity();
    beginStaging();
    head().color(255, 128, 0);
    expect(finish()).toEqual([255, 0, 127, 255]);
  });

  it('follows a pattern of components, and reads a rest as none', () => {
    const rest: PatternLike = { queryArc: (b) => (b % 1 < 0.5 ? [{ value: 1 }] : []) };
    head().color(rest, 0, 0);
    expect(finish()).toEqual([255, 0, 255, 255]);
    tick(0.6);
    expect(Array.from(getUniverseBuffer(0).slice(0, 4))).toEqual([255, 255, 255, 255]);
  });

  it('counts a flag set by hand as the light being wanted', () => {
    set(head(), 'cyan', 0.3);
    expect(finish()).toEqual([255, 77, 0, 0]);
  });

  it('goes dark on the dimmer and leaves the flags in place', () => {
    const h = head();
    h.color(red);
    h.off();
    expect(finish()).toEqual([0, 0, 255, 255]);
  });

  it('takes the group calls the same way', () => {
    const h = head();
    const par = fixture(5, 'rgb');
    const rig = group(h, par);
    rig.color(red);
    expect(finish(7)).toEqual([255, 0, 255, 255, 255, 0, 0]);

    beginStaging();
    rig.color(0, 1, 0);
    rig.each(blink);
    expect(finish(7)).toEqual([255, 255, 0, 255, 0, 255, 0]);
    tick(0.6);
    expect(getUniverseBuffer(0)[0]).toBe(0);
  });

  it('is darkened by the flags when it has no dimmer, and left alone by the grand master', () => {
    const h = bare();
    h.mono(1);
    expect(finish(3)).toEqual([0, 0, 0]);
    beginStaging();
    h.off();
    expect(finish(3)).toEqual([255, 255, 255]);
    beginStaging();
    h.color(red);
    mapLightChannels((v) => scaledBy(v, 0.5));
    expect(finish(3)).toEqual([0, 255, 255]);
  });
});

describe('a cyan LED', () => {
  it('still adds light on a fixture that has red, green and blue', () => {
    const p = patch('rgb-cyan', ['red', 'green', 'blue', 'cyan']);
    p.full();
    expect(finish()).toEqual([255, 255, 255, 255]);
    beginStaging();
    p.color(cyan);
    expect(finish(3)).toEqual([0, 255, 255]);
  });
});
