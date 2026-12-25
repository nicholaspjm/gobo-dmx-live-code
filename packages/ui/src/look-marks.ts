/**
 * Looks and mutes, marked in the editor.
 *
 * A look's name is highlighted where it is declared, `verse:`, so a
 * performance file reads as its cues. A muted block or line (`_verse:`,
 * `_$:`) is dimmed, the way Strudel greys a muted pattern: it is still there
 * to read and unmute, and plainly not playing. Both come from the same
 * reading of the source that runs it (core looks.ts), so what is dimmed is
 * exactly what is skipped.
 */

import { EditorView, Decoration, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder } from '@codemirror/state';
// The module on its own: the package index reads `window` at import time.
import { rewriteLooks } from '@gobo/core/looks';
import { stripNonCode } from './source-scan.js';

const lookMark = Decoration.mark({ class: 'gobo-look' });
const mutedLine = Decoration.line({ class: 'gobo-muted' });
const mutedPart = Decoration.mark({ class: 'gobo-muted' });

/** Characters a statement cannot start with, so a line that does carries on the one above. */
const CARRIES_ON = /[.,?:=+\-*/%&|^<>()[\]`]/;
/** Characters a statement cannot end with. */
const UNFINISHED = /[.,?:=+\-*/%&|^<>!~([{]/;

/**
 * Where the statement that starts at `at` ends, in source with its comments
 * and strings blanked: at its semicolon, or at the end of the last line it
 * carries on to. Prettier writes a long chain one call to a line.
 */
export function statementEnd(code: string, at: number): number {
  let depth = 0;
  /** Just past the last thing on the statement, spaces and comments aside. */
  let end = at;
  for (let i = at; i < code.length; i++) {
    const c = code[i];
    if (c === '\n' && depth === 0 && end > at) {
      const next = /\S/.exec(code.slice(i))?.[0];
      const unfinished = UNFINISHED.test(code[end - 1]) && !/(\+\+|--)$/.test(code.slice(at, end));
      if (next === undefined || !(CARRIES_ON.test(next) || unfinished)) return end;
    }
    if (/\s/.test(c)) continue;
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      // The end of the block the statement is in.
      if (depth === 0) return end;
      depth--;
    }
    end = i + 1;
    if (c === ';' && depth === 0) return end;
  }
  return end;
}

/**
 * What to dim: whole lines (1-based), and parts of lines that also hold
 * something that runs, as in `_$: wash.dim(1); bar.dim(1)`.
 */
export function mutedParts(source: string): { lines: number[]; parts: Array<{ from: number; to: number }> } {
  const code = stripNonCode(source).join('\n');
  const lines = new Set<number>();
  const parts: Array<{ from: number; to: number }> = [];
  for (const m of rewriteLooks(source).muted) {
    const body = /^[^:]*:\s*/.exec(code.slice(m.from))?.[0].length ?? 0;
    const to = code[m.from + body] === '{' ? m.to : statementEnd(code, m.from + body);
    let start = code.lastIndexOf('\n', m.from - 1) + 1;
    let n = code.slice(0, start).split('\n').length;
    for (; start < to; n++) {
      const nl = code.indexOf('\n', start);
      const lineEnd = nl === -1 ? code.length : nl;
      const from = Math.max(start, m.from);
      const until = Math.min(lineEnd, to);
      const alone = code.slice(start, from).trim() === '' && code.slice(until, lineEnd).trim() === '';
      if (alone) lines.add(n);
      else if (until > from) parts.push({ from, to: until });
      start = lineEnd + 1;
    }
  }
  return { lines: [...lines], parts };
}

function build(view: EditorView): DecorationSet {
  const doc = view.state.doc;
  let labels: ReturnType<typeof rewriteLooks>['labels'];
  let muted: ReturnType<typeof mutedParts>;
  try {
    const source = doc.toString();
    labels = rewriteLooks(source).labels;
    muted = mutedParts(source);
  } catch {
    return Decoration.none;
  }
  const marks: Array<{ from: number; to: number; deco: Decoration }> = [];
  for (const l of labels) marks.push({ from: l.from, to: l.to, deco: lookMark });
  for (const p of muted.parts) marks.push({ ...p, deco: mutedPart });
  for (const n of muted.lines) marks.push({ from: doc.line(n).from, to: doc.line(n).from, deco: mutedLine });
  // A line decoration sorts before a mark at the same position.
  marks.sort((a, b) => a.from - b.from || (a.deco === mutedLine ? -1 : 1));
  const builder = new RangeSetBuilder<Decoration>();
  for (const m of marks) builder.add(m.from, m.to, m.deco);
  return builder.finish();
}

export const lookMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);
