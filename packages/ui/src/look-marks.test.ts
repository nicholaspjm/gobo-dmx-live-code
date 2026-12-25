/** What is dimmed in the editor has to be exactly what a mute skips. */

import { describe, it, expect } from 'vitest';

import { mutedParts } from './look-marks.js';

/** The text that is dimmed: whole lines, then parts of lines. */
function dimmed(source: string): string[] {
  const { lines, parts } = mutedParts(source);
  const text = source.split('\n');
  return [...lines.map((n) => text[n - 1]), ...parts.map((p) => source.slice(p.from, p.to))];
}

describe('a muted line', () => {
  it('is dimmed as far as its chain goes', () => {
    const chain = ['_$: wash.red(sine)', '  .slow(2) // slower', '', '  .fast(3)'];
    expect(dimmed([...chain, 'bar.dim(1)'].join('\n'))).toEqual(chain);
  });

  it('is dimmed through an open bracket, and after a line that ends unfinished', () => {
    expect(dimmed('_$: wash.dim(\n  1\n)\nbar.dim(1)')).toEqual(['_$: wash.dim(', '  1', ')']);
    expect(dimmed('_$: x =\n  2\nbar.dim(1)')).toEqual(['_$: x =', '  2']);
  });

  it('is not dimmed past its semicolon', () => {
    expect(dimmed('_$: w.dim(1); b.dim(1)')).toEqual(['_$: w.dim(1);']);
    expect(dimmed('_$: w.dim(1); // off for now\n.5')).toEqual(['_$: w.dim(1); // off for now']);
  });

  it('is on its own when the next line starts another statement', () => {
    expect(dimmed("_$: w.dim('1 (3,8')\nb.dim(1)")).toEqual(["_$: w.dim('1 (3,8')"]);
  });
});

describe('a muted look', () => {
  it('is dimmed to its closing brace', () => {
    expect(dimmed('_verse: {\n  w.dim(1)\n}\nb.dim(1)')).toEqual(['_verse: {', '  w.dim(1)', '}']);
  });

  it('leaves what follows on the last line', () => {
    expect(dimmed('_verse: { w.dim(1) } b.dim(1)')).toEqual(['_verse: { w.dim(1) }']);
  });
});
