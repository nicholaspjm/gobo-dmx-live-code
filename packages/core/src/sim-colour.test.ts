/**
 * What the panel draws for a light: every lamp a fixture has, under its dimmer.
 *
 * Read through a tick, so these check the picture against the DMX that goes out
 * rather than against the definition.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { tick, clearDefs, getUniverseBuffer } from './dmx.js';
import {
  fixture, defineFixture, clearFixtureActivity, clearSimFixtures, clearVizRegistry,
  getSimFixtures, getVizEntries, mixedLight, type ChannelDef, type FixtureInstance,
} from './fixtures.js';
import { COLORS } from './colors.js';

beforeEach(() => {
  clearDefs();
  clearFixtureActivity();
  clearSimFixtures();
  clearVizRegistry();
});

function patch(channels: string): FixtureInstance {
  const list = channels.split(' ').map((word, offset): ChannelDef => {
    const [name, type] = word.split(':');
    return { offset, name, type: type as ChannelDef['type'] };
  });
  defineFixture('light', { name: 'Light', manufacturer: 'Test', type: 'generic', channelCount: list.length, channels: list });
  return fixture(1, 'light');
}

const set = (light: FixtureInstance, name: string, v: number): void =>
  (light[name] as (v: number) => void)(v);

/** The colour the panel shows for the only light patched. */
function drawn(): [number, number, number] {
  tick(0);
  const [sim] = getSimFixtures();
  if (sim?.render.kind !== 'globe-rgbw') throw new Error(`drawn as ${sim?.render.kind ?? 'nothing'}`);
  return mixedLight(getUniverseBuffer(0), sim.startChannel - 1, sim.render, sim.render.dim);
}

describe('the panel globe', () => {
  it('lights up amber on the built-in rgba par', () => {
    set(fixture(1, 'rgba'), 'amber', 1);
    expect(drawn()).toEqual([255, 140, 26]);
  });

  it('adds uv to the colour, and does not read it as the dimmer', () => {
    const p = patch('red:color green:color blue:color uv:intensity');
    p.color(COLORS.red);
    expect(drawn()).toEqual([255, 0, 0]);
    set(p, 'uv', 1);
    expect(drawn()).toEqual([255, 26, 255]);
  });

  it('draws a warm and cold light, whichever type its lamps have', () => {
    for (const type of ['color', 'intensity']) {
      clearDefs();
      clearSimFixtures();
      const p = patch(`warm:${type} cold:${type}`);
      set(p, 'warm', 1);
      const [r, , b] = drawn();
      expect(r).toBe(255);
      expect(b).toBeLessThan(r);
    }
  });

  it('draws a CMY head in the colour it was mixed to, under its dimmer', () => {
    const h = patch('dim:intensity cyan:color magenta:color yellow:color');
    h.color(COLORS.red);
    set(h, 'dim', 0.5);
    expect(drawn()).toEqual([128, 0, 0]);
    set(h, 'dim', 0);
    expect(drawn()).toEqual([0, 0, 0]);
  });

  it('keeps drawing white and a dimmer as before', () => {
    const p = fixture(1, 'dim-rgbw');
    p.color(1, 0, 0, 0.5);
    set(p, 'dim', 1);
    expect(drawn()).toEqual([255, 128, 128]);
    clearDefs();
    clearSimFixtures();
    fixture(1, 'strobe');
    expect(getSimFixtures()[0].render.kind).toBe('globe-dim');
  });
});

describe('.viz()', () => {
  it('finds the colour and the master of a fixture that spells them its own way', () => {
    patch('Intensity:intensity r:color g:color b:color amber:color').viz('color');
    const [entry] = getVizEntries();
    expect(entry.dim).toBe(0);
    expect(entry.rgbw).toMatchObject({ r: 1, g: 2, b: 3 });
    expect(entry.rgbw?.extras?.map((e) => e.name)).toEqual(['amber']);
  });
});
