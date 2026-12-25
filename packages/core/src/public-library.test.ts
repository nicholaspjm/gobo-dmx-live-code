/**
 * Every fixture in fixtures/*.json, patched and driven.
 *
 * The validator checks the shape of a file. This checks that each one behaves
 * as a light: it comes up, goes dark, and a level across a group reaches it.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { tick, clearDefs, getUniverseBuffer } from './dmx.js';
import {
  fixture, defineFixture, group, isEmitterChannel, clearFixtureActivity,
  type FixtureDef, type FixtureInstance,
} from './fixtures.js';
import { validateFixture } from './fixture-validator.js';

const dir = new URL('../../../fixtures/', import.meta.url);
const library = readdirSync(dir).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { id: string; def: FixtureDef });

beforeEach(() => {
  clearDefs();
  clearFixtureActivity();
});

function patch(id: string): FixtureInstance {
  defineFixture(id, library.find((f) => f.id === id)!.def);
  return fixture(1, id);
}
function read(count: number): number[] {
  tick(0);
  return Array.from(getUniverseBuffer(0).slice(0, count));
}
const set = (light: FixtureInstance, name: string, v: number): void =>
  (light[name] as (v: number) => void)(v);

describe('the public fixture library', () => {
  it.each(library.map((f) => [f.id, f.def] as const))('%s validates, lights and goes dark', (id, def) => {
    expect(validateFixture(id, def)).toMatchObject({ ok: true });
    if (!def.channels.some(isEmitterChannel)) return;
    const light = patch(id);
    light.full();
    expect(Math.max(...read(def.channelCount))).toBe(255);
    light.off();
    expect(Math.max(...read(def.channelCount))).toBe(0);
    // Patched afresh, since a level over the black .off() wrote is still black.
    clearDefs();
    group(patch(id)).each(() => 0.5);
    expect(Math.max(...read(def.channelCount))).toBe(128);
  });

  it('dimmer-pack-4ch dims each output, and all of them in a group', () => {
    const pack = patch('dimmer-pack-4ch');
    set(pack, 'dim2', 1);
    expect(read(4)).toEqual([0, 255, 0, 0]);
    group(pack).dim(0.5);
    expect(read(4)).toEqual([128, 128, 128, 128]);
  });

  it('par-rgbwauv-6ch mixes on red, green and blue and leaves the rest to their setters', () => {
    const par = patch('par-rgbwauv-6ch');
    par.color(1, 0, 0);
    set(par, 'uv', 1);
    expect(read(6)).toEqual([255, 0, 0, 0, 0, 255]);
    group(par).each(() => 0.5);
    expect(read(6)).toEqual([128, 0, 0, 0, 0, 128]);
  });

  it('pixel-bar-rgb-8 takes a colour and a level with no dimmer to put it on', () => {
    const bar = patch('pixel-bar-rgb-8');
    bar.color(0, 0, 1);
    group(bar).each(() => 0.5);
    expect(read(24)).toEqual(Array.from({ length: 24 }, (_, i) => (i % 3 === 2 ? 128 : 0)));
  });

  it('fog-1ch drives its one channel', () => {
    set(patch('fog-1ch'), 'fog', 0.5);
    expect(read(1)).toEqual([128]);
  });
});
