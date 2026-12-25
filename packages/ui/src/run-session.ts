/**
 * What is on the rig, against what is in the editor.
 *
 * The two differ most of the time while somebody is working: a line has been
 * typed and not run, one look has been committed with ctrl+shift+enter and
 * another left behind, or a cue press has re-run the scene without the edits.
 * Everything that ties a position in the running source to a position in the
 * editor goes through here, so there is one answer to "where is this now".
 *
 * The difference is held as a single ChangeSet from the running source to the
 * buffer, and every keystroke is composed onto it. A list of the individual
 * keystrokes is not the same thing: each one is measured from the document as
 * it stood just before it, so their offsets are in different coordinates and
 * splicing them together garbles the text.
 */

import { ChangeSet, Text } from '@codemirror/state';

import { spliceEdits, type Hunk, type Spliced } from './splice.js';

/** Whether an edit leaves none of the text that was there: another scene put in
 *  the editor, a paste over everything, or an undo of either. */
export function keepsNothing(changes: ChangeSet): boolean {
  let kept = false;
  changes.iterGaps((_posA, _posB, length) => { if (length > 0) kept = true; });
  return !kept;
}

/** Where a range is once `changes` are made, or null when they reach into it.
 *  A mark on the wrong characters is worse than no mark. */
function follow(changes: ChangeSet, from: number, to: number): { from: number; to: number } | null {
  if (from < 0 || to < from || to > changes.length) return null;
  if (changes.empty) return { from, to };
  const start = changes.mapPos(from, 1);
  const end = changes.mapPos(to, -1);
  // An edit inside changes the length, or swaps characters for the same
  // number of others, which the length does not show.
  if (end - start !== to - from) return null;
  let hit = false;
  changes.iterChangedRanges((fromA, toA) => {
    if (fromA === toA ? fromA > from && fromA < to : fromA < to && toA > from) hit = true;
  }, true);
  return hit ? null : { from: start, to: end };
}

export class RunSession {
  /** What the rig is playing, with any slider positions written into it since. */
  private running: string | null = null;
  /** The text that was compiled, which is what the engine's positions are in. */
  private compiled: string | null = null;
  /** From the compiled text to the running one: the numbers sliders wrote. */
  private written: ChangeSet = ChangeSet.empty(0);
  /** From the running source to the buffer. Meaningless while running is null. */
  private pending: ChangeSet = ChangeSet.empty(0);

  /** The editor as it was before another scene was put in it, and what was
   *  pending then. Null when there is nothing to come back to. */
  private left: { text: string; pending: ChangeSet } | null = null;

  /** The source of the last run that succeeded, or null before there is one. */
  get source(): string | null {
    return this.running;
  }

  /** The same, exactly as it was compiled. rangeToBuffer() takes positions in this. */
  get evaluated(): string | null {
    return this.compiled;
  }

  /** Where a character of the compiled text is in the running source. */
  toSource(pos: number): number | null {
    return follow(this.written, pos, pos + 1)?.from ?? null;
  }

  /**
   * Replace a number in the running source and in the editor together, and
   * return the change to make to the editor. Null when the editor's copy, from
   * `anchor` on, has been edited since the run.
   *
   * For a slider that has been moved: the light is already at the new level, so
   * a line with the number in it is running and not waiting to be run.
   */
  write(anchor: number, from: number, to: number, insert: string): ChangeSet | null {
    if (this.running === null || follow(this.pending, anchor, to) === null) return null;
    const change = ChangeSet.of({ from, to, insert }, this.running.length);
    const inEditor = change.map(this.pending);
    this.pending = this.pending.map(change);
    this.written = this.written.compose(change);
    this.running = this.running.slice(0, from) + insert + this.running.slice(to);
    this.left = null;
    return inEditor;
  }

  private compiledAs(source: string): void {
    this.compiled = source;
    this.written = ChangeSet.empty(source.length);
  }

  /**
   * Fold in one editor transaction, which leaves the editor holding `buffer`.
   *
   * Replacing the whole text and then undoing it composes to one edit from the
   * first character to the last, though nothing is different. So coming back
   * to a text whose pending edits are known takes those instead.
   */
  edited(changes: ChangeSet, buffer: string): void {
    if (this.running === null) return;            // nothing to be pending against
    if (buffer === this.running) {
      this.pending = ChangeSet.empty(buffer.length);
      this.left = null;
      return;
    }
    if (buffer === this.left?.text) {
      this.pending = this.left.pending;
      this.left = null;
      return;
    }
    // A second scene opened over the first is not something to come back to.
    if (keepsNothing(changes) && !this.replaced) {
      const text = this.pending.apply(Text.of(this.running.split('\n'))).toString();
      this.left = { text, pending: this.pending };
    }
    this.pending = this.pending.compose(changes);
  }

  /**
   * `source` is on the rig and the editor holds `buffer`, usually the same text.
   *
   * They differ when a cue press runs the running source again, which leaves
   * the waiting edits waiting, and when somebody types while the formatter is
   * working, where the stretch that differs is what is pending.
   */
  ran(source: string, buffer: string): void {
    this.compiledAs(source);
    if (source !== buffer && source === this.running) return;
    this.running = source;
    this.left = null;
    if (source === buffer) {
      this.pending = ChangeSet.empty(source.length);
      return;
    }
    let from = 0;
    const shorter = Math.min(source.length, buffer.length);
    while (from < shorter && source[from] === buffer[from]) from++;
    let end = 0;
    while (end < shorter - from && source[source.length - 1 - end] === buffer[buffer.length - 1 - end]) end++;
    this.pending = ChangeSet.of(
      { from, to: source.length - end, insert: buffer.slice(from, buffer.length - end) },
      source.length,
    );
  }

  /**
   * `source` is on the rig and the editor holds something else.
   *
   * `remaining` is what turns that source into the buffer, which is what
   * splice() hands back beside the document to run.
   */
  ranSplice(source: string, remaining: readonly Hunk[]): void {
    this.compiledAs(source);
    this.running = source;
    this.left = null;
    this.pending = ChangeSet.of(
      remaining.map((h) => ({ from: h.fromA, to: h.toA, insert: h.insert })),
      source.length,
    );
  }

  /** The edits that are not on the rig, in ascending order. */
  hunks(): Hunk[] {
    const out: Hunk[] = [];
    if (this.running === null) return out;
    const running = this.running;
    this.pending.iterChanges((fromA, toA, fromB, toB, inserted) => {
      const insert = inserted.toString();
      // Text deleted and typed back is not an edit any more.
      if (insert === running.slice(fromA, toA)) return;
      out.push({ fromA, toA, fromB, toB, insert });
    });
    return out;
  }

  /**
   * Whether the editor holds another scene altogether: nothing but space is
   * left in it of the source that is running. True after opening a file over a
   * running scene, and after clearing the editor to write something new.
   */
  get replaced(): boolean {
    const running = this.running;
    if (running === null || running.trim() === '') return false;
    let at = 0;
    for (const h of this.hunks()) {
      if (running.slice(at, h.fromA).trim() !== '') return false;
      at = h.toA;
    }
    return running.slice(at).trim() === '';
  }

  /** The document to run for ctrl+shift+enter, or null if nothing there changed. */
  splice(from: number, to: number): Spliced | null {
    if (this.running === null) return null;
    return spliceEdits(this.running, this.hunks(), from, to);
  }

  /**
   * Where a position in the running source is in the editor now.
   *
   * `assoc` picks the side when text was inserted exactly there: -1 stays
   * before it, 1 moves after it.
   */
  toBuffer(pos: number, assoc: -1 | 1 = -1): number {
    if (this.running === null || pos < 0 || pos > this.pending.length) return pos;
    return this.pending.mapPos(pos, assoc);
  }

  /**
   * Where a range of the compiled source is in the editor now, or null when its
   * text has been changed since.
   */
  rangeToBuffer(from: number, to: number): { from: number; to: number } | null {
    if (this.running === null) return null;
    const here = follow(this.written, from, to);
    return here && follow(this.pending, here.from, here.to);
  }

  /**
   * The 1-based line of the editor that a line of the running source is on, or
   * null when the editor holds another scene and has no such line.
   */
  lineToBuffer(line: number, buffer: { lineAt(pos: number): { number: number }; length: number }): number | null {
    if (this.running === null || this.replaced) return null;
    let at = 0;
    for (let n = 1; n < line; n++) {
      const nl = this.running.indexOf('\n', at);
      if (nl < 0) return null;
      at = nl + 1;
    }
    return buffer.lineAt(Math.min(this.toBuffer(at, 1), buffer.length)).number;
  }
}
