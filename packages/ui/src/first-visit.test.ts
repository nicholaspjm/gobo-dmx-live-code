import { describe, it, expect, beforeEach, vi } from 'vitest';

import { loadBuffer } from './buffer.js';
import { endFirstVisit, isFirstVisit, noteVisit } from './first-visit.js';
import { firstVisitLine, readyHint } from './hints.js';

let map: Map<string, string>;

beforeEach(() => {
  map = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  });
});

/** One load of the page. */
function visit(): boolean {
  noteVisit();
  loadBuffer();
  return isFirstVisit();
}

describe('the first visit', () => {
  it('lasts through refreshes until something runs', () => {
    expect(visit()).toBe(true);
    expect(visit()).toBe(true);
    endFirstVisit();
    expect(isFirstVisit()).toBe(false);
    expect(visit()).toBe(false);
  });

  it('is over for a browser that already holds a scene', () => {
    map.set('gobo-buffer-v1', 'my scene');
    expect(visit()).toBe(false);
  });

  it('ends at the first run when nothing can be stored', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('SecurityError'); },
    });
    expect(visit()).toBe(true);
    endFirstVisit();
    expect(isFirstVisit()).toBe(false);
  });
});

describe('hints', () => {
  it('names keys only where there is a keyboard', () => {
    expect(firstVisitLine(false)).toContain('ctrl+enter');
    expect(firstVisitLine(true)).not.toContain('ctrl');
    expect(readyHint(true)).not.toMatch(/ctrl|alt/);
  });

  it('name the shifted chord when the setting has swapped the two', () => {
    expect(readyHint(false)).toMatch(/^ctrl\+enter to run/);
    expect(readyHint(false, true)).toMatch(/^ctrl\+shift\+enter to run/);
    expect(readyHint(true, true)).not.toMatch(/ctrl/);
  });
});
