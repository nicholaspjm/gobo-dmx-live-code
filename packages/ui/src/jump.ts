/**
 * Jumping from block to block: alt+w to the next, alt+q to the one before.
 *
 * The keys are Strudel's, which go between `$:` lines. gobo also has named
 * looks and functions, so every one of those at the outer level is a stop, and
 * a scene with none of them stops at each paragraph instead.
 */

import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { stripNonCode } from './source-scan.js';

const BLOCK = /^[ \t]*(?:[A-Za-z_$][\w$]*[ \t]*:(?!:)|function\b)/;

/** Where each block starts, as offsets into the source. */
export function blockStarts(source: string): number[] {
  const named: number[] = [];
  const paragraphs: number[] = [];
  let depth = 0;
  let at = 0;
  let blank = true;
  const lines = source.split('\n');
  stripNonCode(source).forEach((code, n) => {
    const start = at + (/^[ \t]*/.exec(lines[n])?.[0].length ?? 0);
    if (depth === 0 && BLOCK.test(code)) named.push(start);
    if (depth === 0 && blank && code.trim() !== '') paragraphs.push(start);
    if (lines[n].trim() === '') blank = true;
    else if (code.trim() !== '') blank = false;
    for (const c of code) {
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
    }
    at += lines[n].length + 1;
  });
  return named.length > 0 ? named : paragraphs;
}

/** The stop after `from`, or before it, going round at the ends. */
export function nextBlock(source: string, from: number, direction: 1 | -1): number | null {
  const starts = blockStarts(source);
  if (starts.length === 0) return null;
  return direction === 1
    ? starts.find((s) => s > from) ?? starts[0]
    : starts.filter((s) => s < from).at(-1) ?? starts[starts.length - 1];
}

export function jumpToBlock(direction: 1 | -1): (view: EditorView) => boolean {
  return (view) => {
    const to = nextBlock(view.state.doc.toString(), view.state.selection.main.head, direction);
    if (to !== null) view.dispatch({ selection: EditorSelection.cursor(to), scrollIntoView: true });
    // Taken either way: on a Mac these keys type ∑ and œ.
    return true;
  };
}
