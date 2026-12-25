import { describe, it, expect } from 'vitest';

import { placeScene, readArrival } from './scene-arrival.js';

describe('readArrival', () => {
  it('reads the short links', () => {
    expect(readArrival('#example=four-color-bar')).toEqual({ kind: 'example', id: 'four-color-bar' });
    expect(readArrival('#docs=patterns')).toEqual({ kind: 'docs', topic: 'patterns' });
    expect(readArrival('#docs=.fadeOut')).toEqual({ kind: 'docs', topic: '.fadeOut' });
  });

  it('leaves a scene and anything else to the share decoder', () => {
    expect(readArrival('#s1=abc')).toEqual({ kind: 'maybe-scene' });
    expect(readArrival('#example=<b>')).toEqual({ kind: 'maybe-scene' });
    expect(readArrival('')).toBeNull();
  });
});

describe('placeScene', () => {
  const ran = 'wash.red(1)';
  const later = 'wash.red(1)\nwash.dim(0.5)';

  it('asks nothing after a run and a refresh', () => {
    expect(placeScene({ incoming: ran, buffer: ran, own: true, loading: true })).toBe('same');
  });

  it('keeps the edits made since the run', () => {
    expect(placeScene({ incoming: ran, buffer: later, own: true, loading: true })).toBe('keep');
  });

  it('opens a link from somebody else, or a bookmark of an old run', () => {
    expect(placeScene({ incoming: ran, buffer: later, own: false, loading: true })).toBe('open');
  });

  it('opens what somebody navigates to, even a scene this tab ran', () => {
    expect(placeScene({ incoming: ran, buffer: later, own: true, loading: false })).toBe('open');
  });
});
