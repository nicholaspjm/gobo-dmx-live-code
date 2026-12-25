import { describe, it, expect } from 'vitest';

import { createBoxUniverse, hasMoreRight, shownUniverse, stripUniverses } from './level-strip.js';

const SCREEN = 99;

describe('stripUniverses', () => {
  it('offers universes with a light on them that nothing drives yet', () => {
    expect(stripUniverses([1], [0, 1, 2, 2], SCREEN)).toEqual([0, 1, 2]);
  });

  it('leaves out the page\'s own universe', () => {
    expect(stripUniverses([SCREEN, 3], [SCREEN], SCREEN)).toEqual([3]);
  });

  it('sorts by number', () => {
    expect(stripUniverses([10, 2], [], SCREEN)).toEqual([2, 10]);
  });
});

describe('shownUniverse', () => {
  it('shows the lowest until one is picked', () => {
    expect(shownUniverse([1, 2], null)).toBe(1);
    expect(shownUniverse([1, 2], 2)).toBe(2);
  });

  it('goes back to the lowest when the picked one leaves the scene', () => {
    expect(shownUniverse([0, 1], 2)).toBe(0);
  });

  it('shows universe 0 when the scene uses none', () => {
    expect(shownUniverse([], null)).toBe(0);
  });
});

describe('hasMoreRight', () => {
  it('is true until the row is scrolled to its end', () => {
    expect(hasMoreRight({ scrollWidth: 900, clientWidth: 600, scrollLeft: 0 })).toBe(true);
    expect(hasMoreRight({ scrollWidth: 900, clientWidth: 600, scrollLeft: 299 })).toBe(false);
    expect(hasMoreRight({ scrollWidth: 600, clientWidth: 600, scrollLeft: 0 })).toBe(false);
  });
});

describe('the universe a USB box is sent', () => {
  it('stays the scene\'s own after a stop, however often stop is pressed', () => {
    const box = createBoxUniverse();
    expect(box([])).toBe(0);
    expect(box([1, 4])).toBe(1);
    expect(box([])).toBe(1);
    expect(box([])).toBe(1);
    expect(box([2])).toBe(2);
  });
});
