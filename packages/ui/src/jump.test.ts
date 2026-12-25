import { describe, it, expect } from 'vitest';

import { blockStarts, nextBlock } from './jump.js';

const at = (source: string): string[] => blockStarts(source).map((s) => source.slice(s).split('\n')[0]);

describe('jumping between blocks', () => {
  it('stops at looks, $: lines, muted ones and functions', () => {
    const scene = [
      "const w = fixture(1, 'rgb')", '', '$: w.red(1)', '_$: w.blue(1)', 'verse: {', '  inner: w.green(1)', '}',
      'function chorus() {', '  w.color(red)', '}',
    ].join('\n');
    expect(at(scene)).toEqual(['$: w.red(1)', '_$: w.blue(1)', 'verse: {', 'function chorus() {']);
  });

  it('is not fooled by an object, a comment, a string or a choice', () => {
    const scene = "defineFixture('x', {\n  name: 'y',\n})\n// verse: old\nconst a = b\n  ? 1\n  : 2\n$: w.dim('a:b')";
    expect(at(scene)).toEqual(["$: w.dim('a:b')"]);
  });

  it('stops at each paragraph of a scene with no blocks', () => {
    expect(at('// title\n\nconst w = 1\nconst b = 2\n\n// a note\nw.dim(1)\n\nb.dim(\n\n  1)')).toEqual([
      'const w = 1', 'w.dim(1)', 'b.dim(',
    ]);
    expect(at('')).toEqual([]);
  });

  it('goes round at the ends', () => {
    const scene = '$: a\n$: b\n$: c';
    expect([nextBlock(scene, 0, 1), nextBlock(scene, 10, 1), nextBlock(scene, 0, -1), nextBlock(scene, 10, -1)]).toEqual([5, 0, 10, 5]);
    expect(nextBlock('', 0, 1)).toBe(null);
  });
});
