/**
 * A quoted string is a pattern.
 *
 * As in Strudel, a string handed to anything that takes a level or a colour
 * reads as mini-notation: wash.dim('1 - 1 -'), wash.color('<red blue>').
 *
 * The parser is Strudel's own, handed over by eval.ts once it has loaded, so
 * this module stays free of Strudel and the channel code can use it.
 */

import type { PatternLike } from './dmx.js';

/** What withoutOffsets() needs of a Strudel pattern. */
interface Located {
  withContext?: (change: () => object) => Located;
  __pure_loc?: unknown;
}

/**
 * Strudel's mini(), with no claim about where the string is written.
 *
 * mini() has only the string, and marks each step as if it sat at the top of
 * the file. The editor outlines the characters a lit step was written with, so
 * those marks would light up the first letters of the scene. A string the
 * editor placed itself goes through m(), which is given the real offset.
 */
export function withoutOffsets<A extends unknown[]>(parse: (...args: A) => unknown): (...args: A) => unknown {
  return (...args) => {
    const pattern = parse(...args) as Located | null;
    if (typeof pattern?.withContext !== 'function') return pattern;
    const plain = pattern.withContext(() => ({}));
    // A single value also carries its place outside the steps, for .fast('2').
    delete plain.__pure_loc;
    return plain;
  };
}

let _parse: ((source: string) => PatternLike) | null = null;

/** Called by eval.ts with mini() once the pattern engine is ready. */
export function setStringPatternParser(parse: ((source: string) => PatternLike) | null): void {
  _parse = parse;
}

/**
 * The pattern a string spells, or null when there is no parser (the engine is
 * not loaded, as in a headless test). Throws, naming the call, when the string
 * is not mini-notation at all.
 */
export function stringPattern(source: string, what: string): PatternLike | null {
  if (_parse === null) return null;
  try {
    return _parse(source);
  } catch (err) {
    const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
    throw new Error(`${what}: "${source}" is not a pattern: ${reason}`);
  }
}
