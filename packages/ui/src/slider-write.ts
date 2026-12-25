/**
 * Writing a moved slider's position into the code, as Strudel does.
 *
 *   wash.dim(slider(0.5))     drag it to the top   wash.dim(slider(1))
 *
 * The number is the position, so the scene on screen, a file and a share link
 * all come back up at the level that was left. It is written when the handle is
 * let go: the handle sits at the end of the line, and a number growing a digit
 * would push it out from under the pointer.
 *
 * Text in, positions out. main.ts makes the edit.
 */

import { stripNonCode } from './source-scan.js';

const NUMBER = '-?(?:\\d+\\.?\\d*|\\.\\d+)';
const FIRST = new RegExp(`^slider\\s*\\(\\s*(${NUMBER})(?=\\s*[,)])`);
const NAMED = /^slider\s*\(\s*['"]/;
const START = new RegExp(`\\bstart\\s*:\\s*(${NUMBER})(?=\\s*[,}])`);

/**
 * The number that holds the position of the slider() written at `at`, or null
 * when there is none to write to: a name with no `start`, or a value worked out
 * by an expression, which is not ours to replace.
 */
export function sliderNumberAt(code: string, at: number): { from: number; to: number } | null {
  const text = code.slice(at);
  const first = FIRST.exec(text);
  if (first) return { from: at + first[0].length - first[1].length, to: at + first[0].length };
  if (!NAMED.test(text)) return null;
  const call = callText(stripNonCode(text).join('\n'));
  const start = START.exec(call);
  if (!start) return null;
  const to = at + start.index + start[0].length;
  return { from: to - start[1].length, to };
}

/** A call up to its closing bracket. */
function callText(code: string): string {
  let depth = 0;
  for (let i = code.indexOf('('); i >= 0 && i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return code.slice(0, i + 1);
  }
  return '';
}

/** How many decimals a number is written with. */
const decimalsOf = (n: number): number => /\.(\d+)$/.exec(String(n))?.[1].length ?? 0;

/** A position as it is written: to the slider's own step, or to about a
 *  thousandth of its range, which is finer than a DMX level. Steps count from
 *  `min`, so its decimals are needed too: slider(1.5, 0.5, 4.5, 1). */
export function sliderText(value: number, range: { min: number; max: number; step: number }): string {
  const decimals = range.step > 0
    ? Math.min(6, Math.max(decimalsOf(range.step), decimalsOf(range.min)))
    : Math.max(0, Math.min(6, 3 - Math.floor(Math.log10(range.max - range.min))));
  // Through Number, which drops the zeros on the end, and + 0 the sign of -0.
  return String(Number(value.toFixed(decimals)) + 0);
}
