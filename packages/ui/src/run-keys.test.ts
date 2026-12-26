import { describe, it, expect } from 'vitest';

import { fileKey, isHeldRunKey, isMetaStop, runKey, type KeyPress, tempoKey } from './run-keys.js';

const press = (over: Partial<KeyPress>): KeyPress => ({
  key: '', code: '', ctrlKey: false, altKey: false, metaKey: false, repeat: false, ...over,
});

describe('runKey', () => {
  it('runs on ctrl+enter and alt+enter', () => {
    expect(runKey(press({ key: 'Enter', ctrlKey: true }))).toBe('run');
    expect(runKey(press({ key: 'Enter', altKey: true }))).toBe('run');
  });

  it('stops on ctrl+., ctrl+space and alt+.', () => {
    expect(runKey(press({ key: '.', ctrlKey: true }))).toBe('stop');
    expect(runKey(press({ key: ' ', code: 'Space', ctrlKey: true }))).toBe('stop');
    expect(runKey(press({ key: '≥', code: 'Period', altKey: true }))).toBe('stop');
  });

  it('leaves AltGr, alt+space, cmd+enter and plain typing alone', () => {
    expect(runKey(press({ key: '.', ctrlKey: true, altKey: true }))).toBeNull();
    expect(runKey(press({ key: ' ', code: 'Space', altKey: true }))).toBeNull();
    expect(runKey(press({ key: 'Enter', metaKey: true }))).toBe('run');
    expect(runKey(press({ key: 'Enter' }))).toBeNull();
  });
});

describe('isHeldRunKey', () => {
  it('is true for the repeats of a held stop or run key, never for the press', () => {
    for (const chord of [
      { key: '.', ctrlKey: true }, { key: ' ', code: 'Space', ctrlKey: true },
      { key: '.', altKey: true }, { key: 'Enter', ctrlKey: true }, { key: '.', metaKey: true },
    ]) {
      expect(isHeldRunKey(press(chord))).toBe(false);
      expect(isHeldRunKey(press({ ...chord, repeat: true }))).toBe(true);
    }
  });

  it('lets a held letter or arrow repeat', () => {
    expect(isHeldRunKey(press({ key: 'a', repeat: true }))).toBe(false);
    expect(isHeldRunKey(press({ key: 'ArrowDown', ctrlKey: true, repeat: true }))).toBe(false);
    expect(isHeldRunKey(press({ key: 'Enter', repeat: true }))).toBe(false);
  });

  it('knows cmd+. as a stop', () => {
    expect(isMetaStop(press({ key: '.', metaKey: true }))).toBe(true);
    expect(isMetaStop(press({ key: 's', metaKey: true }))).toBe(false);
  });
});

describe('tempoKey', () => {
  const key = (over: Partial<KeyPress & { shiftKey: boolean }>) =>
    tempoKey({ ...press({ altKey: true, ...over }), shiftKey: over.shiftKey ?? false });

  it('taps on alt+T and syncs on alt+S', () => {
    expect(key({ key: 't', code: 'KeyT' })).toBe('tap');
    expect(key({ key: 's', code: 'KeyS' })).toBe('sync');
    expect(key({ key: 'T', code: 'KeyT' })).toBe('tap');
  });

  it('knows what option types on a Mac', () => {
    expect(key({ key: '†', code: 'KeyT' })).toBe('tap');
    expect(key({ key: 'ß', code: 'KeyS' })).toBe('sync');
    // A German Mac types something else on the same key, and Dvorak's T is
    // where a US keyboard has K.
    expect(key({ key: '‚', code: 'KeyS' })).toBe('sync');
    expect(key({ key: '†', code: 'KeyK' })).toBe('tap');
  });

  it('goes by the letter where there is one', () => {
    expect(key({ key: 'o', code: 'KeyS' })).toBeNull();
    expect(key({ key: 't', code: 'KeyK' })).toBe('tap');
  });

  it('leaves typing, AltGr and the other chords alone', () => {
    expect(key({ key: 't', altKey: false })).toBeNull();
    expect(key({ key: 't', ctrlKey: true })).toBeNull();
    expect(key({ key: 't', metaKey: true })).toBeNull();
    expect(key({ key: 't', shiftKey: true })).toBeNull();
  });
});

describe('fileKey', () => {
  const on = (mac: boolean) => (over: Partial<KeyPress & { shiftKey: boolean }>) =>
    fileKey({ ...press(over), shiftKey: over.shiftKey ?? false }, mac);
  const mac = on(true);
  const pc = on(false);

  it('saves on ctrl+s, and on cmd+s on a Mac', () => {
    expect(pc({ key: 's', ctrlKey: true })).toBe('save');
    expect(mac({ key: 's', ctrlKey: true })).toBe('save');
    expect(mac({ key: 's', metaKey: true })).toBe('save');
    // Caps lock.
    expect(pc({ key: 'S', ctrlKey: true })).toBe('save');
  });

  it('opens on ctrl+o, or on cmd+o on a Mac, where ctrl+o splits the line', () => {
    expect(pc({ key: 'o', ctrlKey: true })).toBe('open');
    expect(mac({ key: 'o', metaKey: true })).toBe('open');
    expect(mac({ key: 'o', ctrlKey: true })).toBeNull();
  });

  it('reads the key by its place on a layout with no Latin letters, and only there', () => {
    expect(pc({ key: 'ы', code: 'KeyS', ctrlKey: true })).toBe('save');
    expect(mac({ key: 'щ', code: 'KeyO', metaKey: true })).toBe('open');
    // Dvorak types o where a US keyboard has s.
    expect(pc({ key: 'o', code: 'KeyS', ctrlKey: true })).toBe('open');
  });

  it('leaves typing, AltGr, the shifted chords and the Windows key alone', () => {
    for (const key of ['s', 'o']) {
      for (const at of [mac, pc]) {
        expect(at({ key })).toBeNull();
        expect(at({ key, ctrlKey: true, altKey: true })).toBeNull();
        expect(at({ key, ctrlKey: true, shiftKey: true })).toBeNull();
        expect(at({ key, metaKey: true, shiftKey: true })).toBeNull();
      }
      expect(pc({ key, metaKey: true })).toBeNull();
    }
  });
});
