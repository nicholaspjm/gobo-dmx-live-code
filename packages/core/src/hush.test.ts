/** hush(): dark at once, and the lights can be patched again straight after. */

import { describe, it, expect, beforeEach } from 'vitest';
import { tick, clearDefs, hushDefs, getUniverseBuffer } from './dmx.js';
import { fixture, clearFixtureActivity } from './fixtures.js';

beforeEach(() => {
  clearDefs();
  clearFixtureActivity();
});

describe('hush()', () => {
  it('leaves every channel at zero', () => {
    (fixture(1, 'dim-rgbw').red as (v: number) => void)(1);
    tick(0);
    expect(getUniverseBuffer(0)[1]).toBe(255);
    hushDefs();
    tick(0.01);
    expect([...getUniverseBuffer(0)].every((v) => v === 0)).toBe(true);
  });

  it('frees the channels it darkened', () => {
    fixture(1, 'dim-rgbw');
    hushDefs();
    expect(() => fixture(1, 'dim-rgbw')).not.toThrow();
  });
});
