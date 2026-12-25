import { describe, it, expect } from 'vitest';

import { isHeldRunKey, isMetaStop, runKey, type KeyPress } from './run-keys.js';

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
    expect(runKey(press({ key: 'Enter', metaKey: true }))).toBeNull();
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
