/**
 * The bundled light library, read from the file that ships: every light in it
 * has to be a fixture gobo can patch, findable by what is printed on it.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { findFixtureDef, fixture, defineFixture, clearFixtureActivity } from '@gobo/core/fixtures';
import type { PackedLibrary } from '@gobo/core/import';
import { validateFixture } from '../../core/src/fixture-validator.js';
import { findLights, libraryIfLoaded, lightsFor, loadLibrary, openLibrary, unknownIds, useLight } from './light-library.js';

const packed = JSON.parse(readFileSync(new URL('../../../fixtures/library/lights.json', import.meta.url), 'utf8')) as PackedLibrary;
const library = openLibrary(packed);
const names = (query: string): string[] => findLights(library, query).map((l) => `${l.manufacturer} ${l.name}`);

describe('the lights that ship', () => {
  it('are all valid, and there are plenty', () => {
    const bad = [...library.modes.values()].flatMap(({ id, def }) => {
      const result = validateFixture(id, def);
      return result.ok ? [] : [`${id}: ${result.error}`];
    });
    expect(bad).toEqual([]);
    expect(library.lights.length).toBeGreaterThan(2000);
    expect(library.lights.reduce((n, l) => n + l.modes.length, 0)).toBe(library.modes.size);
  });

  it('can all be patched', () => {
    // One mode of each light, which is every kind of channel there is.
    for (const { modes: [{ id, def }] } of library.lights) {
      defineFixture(id, def);
      const light = fixture(1, id) as { off(): void; channels(): string[] };
      expect(light.channels().length, id).toBeGreaterThan(0);
      clearFixtureActivity();
    }
  });

  it('say in the README how many there are', () => {
    const readme = readFileSync(new URL('../../../fixtures/library/README.md', import.meta.url), 'utf8');
    const makers = Object.keys(packed.makers).length;
    expect(readme.replace(/\s+/g, ' ')).toContain(`${library.lights.length.toLocaleString('en')} of them in ${library.modes.size.toLocaleString('en')} modes, from ${makers} makers`);
  });
});

describe('finding a light', () => {
  it('goes by make and model, in any order and spelling', () => {
    expect(names('intimidator spot 375z')[0]).toBe('Chauvet Intimidator Spot 375Z IRC');
    expect(names('375z chauvet')[0]).toBe('Chauvet Intimidator Spot 375Z IRC');
    expect(names('mac aura')[0]).toBe('Martin MAC Aura');
    expect(names('adj mega').every((n) => n.startsWith('American DJ'))).toBe(true);
  });

  it('takes a channel count', () => {
    const hits = findLights(library, 'chauvet par 7ch');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((l) => l.modes.some((m) => m.def.channelCount === 7) || /7/.test(l.name))).toBe(true);
    expect(names('chauvet par 7 channels')).toEqual(names('chauvet par 7'));
  });

  it('finds nothing for one letter or for nonsense', () => {
    expect(names('c')).toEqual([]);
    expect(names('')).toEqual([]);
    expect(names('chauvet zzzz')).toEqual([]);
  });
});

describe('a scene that names a light', () => {
  const code = "const spot = fixture(1, 'martin-mac-aura-25ch')\nconst par = fixture(20, 'rgb')";

  it('waits for the library once, and only when it needs it', async () => {
    expect(lightsFor("const par = fixture(1, 'rgb')\nconst p = fixture(5, 'dim-rgb')")).toBeNull();
    expect(unknownIds(code)).toEqual(['martin-mac-aura-25ch']);

    // A download that fails is reported and tried again.
    await expect(lightsFor(code, () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
    expect(libraryIfLoaded()).toBeNull();

    const read = vi.fn(() => Promise.resolve(packed));
    await lightsFor(code, read);
    await loadLibrary(read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(findFixtureDef('martin-mac-aura-25ch')?.manufacturer).toBe('Martin');
    expect(lightsFor(code)).toBeNull();
  });

  it('keeps a definition of its own under the same id', () => {
    defineFixture('martin-mac-aura-14ch', { name: 'mine', manufacturer: 'me', type: 'generic', channelCount: 1, channels: [{ offset: 0, name: 'dim', type: 'intensity' }] });
    expect(useLight('martin-mac-aura-14ch')?.name).toBe('mine');
    expect(useLight('no-such-light-9ch')).toBeUndefined();
  });
});
