/**
 * Which channel of a fixture is its dimmer, and what a level lands on.
 *
 * Type 'intensity' marks a dimmer in one definition and a plain emitter in the
 * next, so an rgb + uv par and a warm/cold blinder look alike from the types.
 * These fix which is which, through every call that has to agree about it.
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

beforeEach(() => {
  clearDefs();
  clearFixtureActivity();
  beginStaging();
});

/** Patch a fixture at channel 1 from `name:type` words, in address order. */
function patch(channels: string): FixtureInstance {
  const list = channels.split(' ').map((word, offset): ChannelDef => {
    const [name, type] = word.split(':');
    return { offset, name, type: type as ChannelDef['type'] };
  });
  defineFixture('light', { name: 'Light', manufacturer: 'Test', type: 'generic', channelCount: list.length, channels: list });
  return fixture(1, 'light');
}

/** Finish the run the way eval.ts does, and read the light back at `t`. */
function finish(light: FixtureInstance, t = 0): number[] {
  raiseImpliedDimmers();
  raiseImpliedEmitters();
  commitStaging();
  tick(t);
  return Array.from(getUniverseBuffer(0).slice(0, light.def.channelCount));
}

/** On for the first half of every cycle. */
const blink: PatternLike = { queryArc: (b) => [{ value: b % 1 < 0.5 ? 1 : 0 }] };

const set = (light: FixtureInstance, name: string, v: number): void =>
  (light[name] as (v: number) => void)(v);

const RGB = 'red:color green:color blue:color';

describe("a uv channel typed 'intensity' beside red, green and blue", () => {
  it('is not raised by a colour', () => {
    const p = patch(`${RGB} uv:intensity`);
    p.color(COLORS.red);
    expect(finish(p)).toEqual([255, 0, 0, 0]);
  });

  it('is scaled by the grand master along with the colour', () => {
    const p = patch(`${RGB} uv:intensity`);
    p.color(COLORS.red);
    set(p, 'uv', 1);
    mapLightChannels((v) => scaledBy(v, 0.5));
    expect(finish(p)).toEqual([128, 0, 0, 128]);
  });

  it('does not take the group level in place of the colour', () => {
    const p = patch(`${RGB} uv:intensity`);
    p.color(COLORS.red);
    group(p).each(blink);
    expect(finish(p)).toEqual([255, 0, 0, 0]);
    tick(0.6);
    expect(getUniverseBuffer(0)[0]).toBe(0);
  });

  it('is left out of group.dim() when there is a dimmer, as it is out of .dim()', () => {
    const p = patch(`dim:intensity ${RGB} uv:intensity`);
    p.color(COLORS.red);
    group(p).dim(0.5);
    expect(finish(p)).toEqual([128, 255, 0, 0, 0]);
  });

  it.each(['dimmer', 'Intensity', 'master', 'Master_Dimmer'])(
    'leaves a dimmer called %s as the one a colour raises',
    (name) => {
      const p = patch(`${name}:intensity ${RGB} uv:intensity amber:intensity`);
      p.color(COLORS.red);
      expect(finish(p)).toEqual([255, 255, 0, 0, 0, 0]);
    },
  );
});

describe("lamps typed 'intensity' with no colour beside them", () => {
  it('a blinder still answers group.dim() and group.each() on every lamp', () => {
    const p = patch('warm1:intensity cold1:intensity');
    group(p).dim(0.5);
    expect(finish(p)).toEqual([128, 128]);
    beginStaging();
    group(p).each(blink);
    expect(finish(p)).toEqual([255, 255]);
    tick(0.6);
    expect(Array.from(getUniverseBuffer(0).slice(0, 2))).toEqual([0, 0]);
  });

  it('a dimmer pack moves together', () => {
    const p = patch('dim1:intensity dim2:intensity dim3:intensity dim4:intensity');
    group(p).dim(0.5);
    expect(finish(p)).toEqual([128, 128, 128, 128]);
  });

  it('a single uv lamp is its own dimmer', () => {
    const p = patch('uv:intensity strobe:strobe');
    group(p).dim(0.5);
    expect(finish(p)).toEqual([128, 0]);
  });

  it('a lone unnamed level over a colour is still the master', () => {
    const p = patch(`level:intensity ${RGB}`);
    p.color(COLORS.red);
    expect(finish(p)).toEqual([255, 255, 0, 0]);
  });
});

describe('a group level on a light with no dimmer', () => {
  /** A pixel bar at channel 1 with no scalar channel of its own. */
  function bar(pixelLayout: 'rgb' | 'rgbw' | 'mono', extra: ChannelDef[] = []): FixtureInstance {
    const span = 2 * (pixelLayout === 'rgbw' ? 4 : pixelLayout === 'mono' ? 1 : 3);
    defineFixture('light', {
      name: 'Bar', manufacturer: 'Test', type: 'generic', channelCount: span + extra.length,
      channels: [{ offset: 0, name: 'pixels', type: 'strip', pixelCount: 2, pixelLayout },
        ...extra.map((c, i) => ({ ...c, offset: span + i }))],
    });
    return fixture(1, 'light');
  }
  /** The light on the lit step and on the dark one. */
  function steps(light: FixtureInstance): [number[], number[]] {
    const on = finish(light);
    tick(0.6);
    return [on, Array.from(getUniverseBuffer(0).slice(0, light.def.channelCount))];
  }

  it('chases the colour of an rgb bar', () => {
    const b = bar('rgb');
    b.color(COLORS.red);
    group(b).each(blink);
    expect(steps(b)).toEqual([[255, 0, 0, 255, 0, 0], [0, 0, 0, 0, 0, 0]]);
  });

  it('is white on a bar nothing has coloured', () => {
    const b = bar('rgbw');
    group(b).each(blink);
    expect(steps(b)).toEqual([[255, 255, 255, 0, 255, 255, 255, 0], new Array(8).fill(0)]);
  });

  it('scales the white of an rgbw bar with its colour', () => {
    const b = bar('rgbw');
    b.color(1, 0, 0, 0.5);
    group(b).each(blink);
    expect(steps(b)).toEqual([[255, 0, 0, 128, 255, 0, 0, 128], new Array(8).fill(0)]);
  });

  it('runs a bar of single-colour cells', () => {
    const b = bar('mono');
    group(b).each(blink);
    expect(steps(b)).toEqual([[255, 255], [0, 0]]);
  });

  it('leaves white cells beside a colour strip dark unless the scene lit them', () => {
    const cells: ChannelDef = { offset: 0, name: 'cells', type: 'strip', pixelCount: 1, pixelLayout: 'mono' };
    const a = bar('rgb', [cells]);
    a.color(COLORS.red);
    group(a).each(blink);
    expect(steps(a)[0]).toEqual([255, 0, 0, 255, 0, 0, 0]);

    clearFixtureActivity();
    beginStaging();
    const b = bar('rgb', [cells]);
    b.color(COLORS.red);
    (b.cells as { fill(v: number): void }).fill(0.5);
    group(b).each(blink);
    expect(steps(b)).toEqual([[255, 0, 0, 255, 0, 0, 128], new Array(7).fill(0)]);
  });

  it('takes white and amber down with the colour on the dark step', () => {
    const p = patch(`${RGB} white:color amber:color`);
    p.color(COLORS.red);
    set(p, 'white', 0.5);
    set(p, 'amber', 1);
    group(p).each(blink);
    expect(steps(p)).toEqual([[255, 0, 0, 128, 255], [0, 0, 0, 0, 0]]);
  });

  it("runs a warm and cold par whose lamps are typed 'color'", () => {
    const p = patch('warm:color cold:color');
    group(p).each(blink);
    expect(steps(p)).toEqual([[255, 255], [0, 0]]);
  });
});
