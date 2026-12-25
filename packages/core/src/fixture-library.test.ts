/** Saving a fixture reports whether the browser kept it. */

import { describe, it, expect, vi, afterEach } from 'vitest';

import { getLibraryFixtures, saveToLibrary } from './fixture-library.js';
import type { FixtureDef } from './fixtures.js';

const DEF: FixtureDef = {
  name: 'Par', manufacturer: 'Generic', type: 'par', channelCount: 1,
  channels: [{ offset: 0, name: 'dim', type: 'intensity' }],
} as FixtureDef;

function stubStorage(setItem: (key: string, value: string) => void, kept: Map<string, string>): void {
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem });
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('saveToLibrary', () => {
  it('is true once the fixture is stored', () => {
    const kept = new Map<string, string>();
    stubStorage((key, value) => { kept.set(key, value); }, kept);
    expect(saveToLibrary('my-par', DEF)).toBe(true);
    expect(getLibraryFixtures().map((e) => e.id)).toEqual(['my-par']);
  });

  it('is false when the browser refuses', () => {
    stubStorage(() => { throw new Error('QuotaExceededError'); }, new Map());
    expect(saveToLibrary('my-par', DEF)).toBe(false);
  });
});
