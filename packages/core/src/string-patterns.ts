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

/** What a count of 0 or 0.5 comes back as, from every(), chunk(), euclid() and the rest. */
export function countInPlainWords(message: string): string | null {
  if (message !== 'Invalid array length') return null;
  return "a count here is not a whole number from 1 up, such as the 4 in .every(4, …) or the 3 in '1(3,8)'.";
}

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
    if (err instanceof PatternTextError) throw new Error(`${what}: ${err.message}`, { cause: err });
    const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
    const count = countInPlainWords(reason);
    if (count !== null) throw new Error(`${what}: in "${source}", ${count}`, { cause: err });
    throw new Error(`${what}: "${source}" is not a pattern: ${reason}`);
  }
}

/** Text that is not mini-notation, said in terms of the text. */
class PatternTextError extends Error {}

/**
 * The parser's error in words about the pattern.
 *
 * Its own message lists every token it would have taken, thirty or so, and
 * ends with the one that matters, where a one-line status bar has already
 * clipped it. It also counts lines inside the string, beside the scene line the
 * run puts in front. The original stays on as the cause.
 */
function patternTextError(source: string, err: unknown): unknown {
  const raw = err instanceof Error ? err.message : String(err);
  if (!raw.includes('parse error')) return err;
  const flat = source.replace(/\s+/g, ' ').trim();
  const shown = `the pattern '${flat.length > 40 ? `${flat.slice(0, 40)}…` : flat}'`;
  const say = (what: string): Error => new PatternTextError(what, { cause: err });
  if (flat === '') return say("a pattern needs at least one step, and this one is empty: '1 - 1 -' has four, and - is a rest");

  const open: string[] = [];
  const pairs: Record<string, string> = { ']': '[', '>': '<', ')': '(', '}': '{' };
  for (const c of source) {
    if ('[<({'.includes(c)) open.push(c);
    else if (c in pairs) {
      const last = open.pop();
      if (last === undefined) return say(`${shown} has a ${c} with no ${pairs[c]} before it`);
      if (last !== pairs[c]) return say(`${shown} has a ${last} that is never closed`);
    }
  }
  if (open.length > 0) return say(`${shown} has a ${open[open.length - 1]} that is never closed`);
  const found = /but "((?:[^"\\]|\\.)*)" found/.exec(raw)?.[1].replace(/\\(.)/g, '$1');
  // The parser is given the text in quotes, so a quote is the end of it.
  if (found === undefined || found === '"') return say(`${shown} stops short: something belongs after its last character`);
  return say(`${shown} has a ${found} where a step, a rest (-) or a bracket belongs`);
}

/**
 * A parser that reads x as on.
 *
 * 'x - x -' is how a drum pattern is written, and on a light an x is a step at
 * full. Only in a string whose one word is x: in '<x y>' they are names, for
 * .pick() or cue() to look up.
 */
export function withSteps<A extends unknown[], T>(parse: (...args: A) => T): (...args: A) => T {
  return (...args) => {
    const pattern = parse(...args);
    const words = args.flatMap((a) => (typeof a === 'string' ? a.match(/[a-z]+/gi) ?? [] : []));
    if (words.length === 0 || !words.every(isStep)) return pattern;
    const { fmap } = pattern as { fmap?: (f: (v: unknown) => unknown) => T };
    return typeof fmap === 'function' ? fmap.call(pattern, (v) => (typeof v === 'string' && isStep(v) ? 1 : v)) : pattern;
  };
}

/** Whether a word is the x of a step pattern. */
export function isStep(word: string): boolean {
  return word === 'x' || word === 'X';
}

/** A parser whose errors read as above. */
export function withPatternErrors<T>(parse: (source: string, ...rest: unknown[]) => T): (source: string, ...rest: unknown[]) => T {
  return (source, ...rest) => {
    try {
      return parse(source, ...rest);
    } catch (err) {
      throw typeof source === 'string' ? patternTextError(source, err) : err;
    }
  };
}
