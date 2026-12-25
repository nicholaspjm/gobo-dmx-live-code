/** Going dark leaves a moving head pointing where it was. */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  abortStaging, beginStaging, clearDefs, commitStaging, darkenUniverses, darkFrame, getAimChannels,
  getUniverseBuffer, isAnythingLit, tick, uni,
} from './dmx.js';
import { clearFixtureActivity, defineFixture, fixture, type FixtureDef } from './fixtures.js';

type Setters = Record<string, (v: number) => void>;
const patch = (start: number, id: string): Setters => fixture(start, id) as unknown as Setters;
const levels = (n: number): number[] => [...getUniverseBuffer(0)].slice(0, n);

const HEAD: FixtureDef = {
  name: 'aim head', manufacturer: 'test', type: 'moving-head', channelCount: 8,
  channels: [
    { offset: 0, name: 'pan', type: 'position' },
    { offset: 1, name: 'panFine', type: 'position' },
    { offset: 2, name: 'Tilt', type: 'generic' },
    { offset: 3, name: 'tilt_fine', type: 'generic' },
    { offset: 4, name: 'speed', type: 'control' },
    { offset: 5, name: 'dim', type: 'intensity' },
    { offset: 6, name: 'red', type: 'color' },
    { offset: 7, name: 'panorama', type: 'generic' },
  ],
};

/** Run `scene` as an evaluation does, and draw one frame of it. */
function run(scene: () => void): void {
  beginStaging();
  clearFixtureActivity();
  scene();
  commitStaging();
  tick(0);
}

beforeEach(() => {
  run(() => {});
  clearDefs();
  try { defineFixture('aim-head', HEAD); } catch { /* already there */ }
});

describe('the channels that aim a light', () => {
  it('are those typed position, and pan, tilt and their fine partners by name', () => {
    run(() => { patch(11, 'aim-head'); });
    expect(getAimChannels(0)).toEqual([11, 12, 13, 14]);
    expect(getAimChannels(1)).toEqual([]);
  });

  it('include a bar that swings on one direction channel', () => {
    defineFixture('aim-bar', {
      name: 'aim bar', manufacturer: 'test', type: 'generic', channelCount: 2,
      channels: [{ offset: 0, name: 'direction', type: 'control' }, { offset: 1, name: 'dim', type: 'intensity' }],
    });
    run(() => { patch(1, 'aim-bar'); });
    expect(getAimChannels(0)).toEqual([1]);
  });

  it('are none of a light that does not move', () => {
    run(() => { patch(1, 'dim-rgbw'); });
    expect(getAimChannels(0)).toEqual([]);
  });

  it('stay the running scene\'s when a run fails, and go when a scene without heads runs', () => {
    run(() => { patch(1, 'aim-head'); });
    beginStaging();
    clearFixtureActivity();
    patch(101, 'aim-head');
    abortStaging();
    expect(getAimChannels(0)).toEqual([1, 2, 3, 4]);
    run(() => { patch(1, 'dim-rgbw'); });
    expect(getAimChannels(0)).toEqual([]);
  });
});

describe('darkenUniverses()', () => {
  const lit = (): void => run(() => {
    const head = patch(1, 'aim-head');
    head.pan(0.5); head.Tilt(1); head.speed(1); head.dim(1); head.red(1); head.panorama(1);
    uni(0, 20, 1);
  });

  it('puts out everything but where the head points, on the second press as on the first', () => {
    lit();
    const [pan, panFine, tilt, tiltFine] = levels(4);
    expect(pan).toBe(128);
    expect(tilt).toBe(255);
    expect(isAnythingLit()).toBe(true);
    for (let press = 0; press < 2; press++) {
      clearDefs();
      darkenUniverses();
      expect(levels(20)).toEqual([pan, panFine, tilt, tiltFine, ...new Array(16).fill(0)]);
    }
    expect(isAnythingLit()).toBe(false);
  });

  it('is all zeros on a rig with nothing that moves', () => {
    run(() => { patch(1, 'dim-rgbw').red(1); });
    darkenUniverses();
    expect([...getUniverseBuffer(0)].every((v) => v === 0)).toBe(true);
  });
});

describe('darkFrame()', () => {
  it('is 512 channels long whatever it is given', () => {
    const dark = darkFrame([9, 8, 7], [2, 400]);
    expect(dark).toHaveLength(512);
    expect(dark.slice(0, 3)).toEqual([0, 8, 0]);
    expect(dark[399]).toBe(0);
  });
});
