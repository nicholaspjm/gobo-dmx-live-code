import { describe, it, expect } from 'vitest';
import { EditorState, Text, type ChangeSet } from '@codemirror/state';

import { keepsNothing, RunSession } from './run-session.js';

/** An editor document that tells the session about every transaction, as main.ts does. */
function editing(source: string) {
  const session = new RunSession();
  session.ran(source, source);
  let state = EditorState.create({ doc: source });
  const change = (from: number, to: number, insert: string): void => {
    const tr = state.update({ changes: { from, to, insert } });
    session.edited(tr.changes, tr.state.doc.toString());
    state = tr.state;
  };
  return {
    session,
    get text() { return state.doc.toString(); },
    get doc() { return state.doc; },
    /** One transaction per character, which is how typing arrives. */
    type(at: number, text: string) { for (let i = 0; i < text.length; i++) change(at + i, at + i, text[i]); },
    backspace(at: number, n: number) { for (let i = 0; i < n; i++) change(at - i - 1, at - i, ''); },
    change,
    /** A change the session made itself, which it is not told about again. */
    apply(changes: ChangeSet) { state = state.update({ changes }).state; },
  };
}

/** The same answer every time, so a failure can be run again. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

describe('running only some of the edits', () => {
  it('runs a number retyped one key at a time', () => {
    const e = editing('a.dim(0.2)\n\nb.red(0.2)');
    const end = e.text.indexOf('0.2') + 3;
    e.backspace(end, 1);
    e.type(end - 1, '855');
    expect(e.text).toBe('a.dim(0.855)\n\nb.red(0.2)');
    expect(e.session.splice(0, 12)?.source).toBe('a.dim(0.855)\n\nb.red(0.2)');
  });

  it('leaves edits typed above the block out, and keeps its own place', () => {
    const e = editing('// set\n\na.dim(0.2)');
    e.type(6, ' for friday');
    const at = e.text.indexOf('0.2');
    e.backspace(at + 3, 1);
    e.type(at + 2, '9');
    const spliced = e.session.splice(at, at + 3);
    expect(spliced?.source).toBe('// set\n\na.dim(0.9)');
    e.session.ranSplice(spliced!.source, spliced!.remaining);
    // What was left behind still turns the running source into the buffer.
    expect(e.session.splice(0, e.text.length)?.source).toBe(e.text);
  });

  it('has nothing pending once an edit is typed back', () => {
    const e = editing('a.dim(0.2)');
    e.backspace(9, 1);
    e.type(8, '2');
    expect(e.text).toBe('a.dim(0.2)');
    expect(e.session.hunks()).toEqual([]);
    expect(e.session.splice(0, 10)).toBeNull();
  });

  it('builds the buffer exactly, whatever was typed', () => {
    const next = random(7);
    for (let round = 0; round < 300; round++) {
      const e = editing('const w = fixture(1)\nw.dim(0.5)\n\nw.red(sine)\nw.blue(0.25)\n');
      for (let i = 0; i < 12; i++) {
        const from = Math.floor(next() * (e.text.length + 1));
        const to = Math.min(e.text.length, from + (next() < 0.4 ? Math.floor(next() * 4) : 0));
        e.change(from, to, next() < 0.8 ? 'xyz\n0'.charAt(Math.floor(next() * 5)) : '');
      }
      // Part of it first, then the rest.
      const mid = Math.floor(next() * e.text.length);
      const first = e.session.splice(0, mid);
      if (first) e.session.ranSplice(first.source, first.remaining);
      const rest = e.session.splice(0, e.text.length);
      expect(rest?.source ?? e.session.source).toBe(e.text);
    }
  });
});

describe('running something other than the editor holds', () => {
  it('keeps the waiting edits when a cue press runs the same source again', () => {
    const e = editing('a.dim(0.2)');
    e.type(8, '9');
    e.session.ran('a.dim(0.2)', e.text);
    expect(e.session.hunks()).toHaveLength(1);
    expect(e.session.splice(0, 12)?.source).toBe(e.text);
  });

  it('marks what was typed while the formatter was working', () => {
    const session = new RunSession();
    session.ran('a.dim(1)\nb.dim(1)', 'a.dim(1)\n// new\nb.dim(1)');
    expect(session.hunks()).toEqual([{ fromA: 9, toA: 9, fromB: 9, toB: 16, insert: '// new\n' }]);
  });
});

describe('finding running code in the editor', () => {
  it('follows a range down when a line is typed above it', () => {
    const e = editing("w.dim('1 0')");
    e.type(0, '// hi\n');
    expect(e.session.rangeToBuffer(7, 8)).toEqual({ from: 13, to: 14 });
    expect(e.text.slice(13, 14)).toBe('1');
  });

  it('has no place for a range whose text was changed', () => {
    const e = editing("w.dim('100 0')");
    e.change(8, 9, '5');
    expect(e.session.rangeToBuffer(7, 10)).toBeNull();
    expect(e.session.rangeToBuffer(11, 12)).toEqual({ from: 11, to: 12 });
  });

  it('does not stretch a range over text typed against its edge', () => {
    const e = editing("w.dim('1 0')");
    e.type(8, '!');
    expect(e.session.rangeToBuffer(7, 8)).toEqual({ from: 7, to: 8 });
  });

  it('has no place for anything once the whole document is replaced', () => {
    const e = editing("w.dim('1 0')");
    e.change(0, e.text.length, '// another scene\n');
    expect(e.session.rangeToBuffer(7, 8)).toBeNull();
  });

  it('has no line for a running line once the whole document is replaced', () => {
    const e = editing('one\ntwo\nthree');
    e.change(0, e.text.length, '// another scene\n// with two lines');
    expect(e.session.lineToBuffer(2, e.doc)).toBeNull();
  });

  it('gives the line a running line has moved to', () => {
    const e = editing('one\ntwo\nthree');
    e.type(0, 'a\nb\n');
    expect(e.session.lineToBuffer(2, e.doc)).toBe(4);
    expect(new RunSession().lineToBuffer(2, Text.of(['x']))).toBeNull();
  });
});

describe('keepsNothing', () => {
  const edit = (changes: { from: number; to?: number; insert?: string }): boolean =>
    keepsNothing(EditorState.create({ doc: 'wash.dim(1)' }).update({ changes }).changes);

  it('is true for a load, a paste over everything and a cleared editor', () => {
    expect(edit({ from: 0, to: 11, insert: 'bar.red(1)' })).toBe(true);
    expect(edit({ from: 0, to: 11 })).toBe(true);
  });

  it('is false while a character of the old text is left', () => {
    expect(edit({ from: 0, to: 10, insert: 'bar.red(1' })).toBe(false);
    expect(edit({ from: 11, insert: '\n' })).toBe(false);
  });
});

describe('knowing that the editor holds another scene', () => {
  it('is true once one is loaded over the running one, and stays true as it is edited', () => {
    const e = editing('wash.dim(1)\n');
    expect(e.session.replaced).toBe(false);
    e.change(0, e.text.length, 'bar.red(1)\n');
    expect(e.session.replaced).toBe(true);
    e.type(4, 'x');
    expect(e.session.replaced).toBe(true);
  });

  it('is true when the editor is cleared to write something new', () => {
    const e = editing('wash.dim(1)\n');
    e.change(0, e.text.length, '');
    expect(e.session.replaced).toBe(true);
    // A blank line left behind is not the old scene.
    const f = editing('wash.dim(1)\n');
    f.change(0, 11, '');
    expect(f.text).toBe('\n');
    expect(f.session.replaced).toBe(true);
  });

  it('is false while any of the running scene is left', () => {
    const e = editing('wash.dim(1)\nwash.red(1)\n');
    e.change(0, 12, 'bar.blue(1)\n');
    expect(e.session.replaced).toBe(false);
  });

  it('is false again once an undo brings the running scene back', () => {
    const e = editing('wash.dim(1)\n');
    e.change(0, e.text.length, 'bar.red(1)\n');
    e.change(0, e.text.length, 'wash.dim(1)\n');
    expect(e.session.replaced).toBe(false);
    expect(e.session.hunks()).toEqual([]);
  });

  it('knows the running scene again after an undo, whatever is typed next', () => {
    const e = editing('wash.dim(1)\nwash.red(1)\n');
    e.change(0, e.text.length, 'bar.red(1)\n');
    e.change(0, e.text.length, 'wash.dim(1)\nwash.red(1)\n');
    e.type(9, '0.');
    expect(e.session.replaced).toBe(false);
    expect(e.session.hunks()).toHaveLength(1);
    expect(e.session.splice(9, 11)?.source).toBe(e.text);
  });

  it('gets back the edits that were waiting when another scene was opened', () => {
    const e = editing('a.dim(1)\n\nb.red(1)\n');
    e.type(6, '0.');
    e.type(e.text.length - 3, '0.');
    const before = e.text;
    const waiting = e.session.hunks();
    e.change(0, e.text.length, 'bar.red(1)\n');
    e.change(0, e.text.length, 'third.red(1)\n');
    e.change(0, e.text.length, 'bar.red(1)\n');
    e.change(0, e.text.length, before);
    expect(waiting).toHaveLength(2);
    expect(e.session.hunks()).toEqual(waiting);
    e.type(0, '// ');
    expect(e.session.replaced).toBe(false);
    expect(e.session.hunks()).toHaveLength(3);
  });

  it('gets them back after the editor is cleared and that is undone', () => {
    const e = editing('a.dim(1)\n');
    e.type(6, '0.');
    e.change(0, e.text.length, '');
    expect(e.session.replaced).toBe(true);
    e.change(0, 0, 'a.dim(0.1)\n');
    e.type(0, ' ');
    expect(e.session.replaced).toBe(false);
  });

  it('is false again once the new scene runs', () => {
    const e = editing('wash.dim(1)\n');
    e.change(0, e.text.length, 'bar.red(1)\n');
    e.session.ran(e.text, e.text);
    expect(e.session.replaced).toBe(false);
  });

  it('is false before anything has run', () => {
    expect(new RunSession().replaced).toBe(false);
  });

  it('is still true after a look is picked from the scene that is running', () => {
    const e = editing('wash.dim(1)\n');
    e.change(0, e.text.length, 'bar.red(1)\n');
    e.session.ran('wash.dim(1)\n', e.text);
    expect(e.session.replaced).toBe(true);
  });
});

describe('a slider writing its number into the code', () => {
  /** Write over `was` in the running source, and in the editor. */
  function write(e: ReturnType<typeof editing>, was: string, now: string): boolean {
    const from = e.session.source!.indexOf(was);
    const changes = e.session.write(from, from, from + was.length, now);
    if (changes) e.apply(changes);
    return changes !== null;
  }

  it('leaves nothing waiting to run', () => {
    const e = editing('w.dim(slider(0.5))\nw.red(1)');
    expect(write(e, '0.5', '0.735')).toBe(true);
    expect(e.text).toBe('w.dim(slider(0.735))\nw.red(1)');
    expect(e.session.source).toBe(e.text);
    expect(e.session.hunks()).toEqual([]);
  });

  it('leaves other edits waiting, and finds the number past them', () => {
    const e = editing('w.dim(slider(0.5))\nw.red(1)');
    e.type(0, '// hi\n');
    e.type(e.text.length, '0');
    write(e, '0.5', '0.25');
    expect(e.text).toBe('// hi\nw.dim(slider(0.25))\nw.red(1)0');
    expect(e.session.hunks()).toHaveLength(2);
    expect(e.session.splice(0, 6)?.source).toBe('// hi\nw.dim(slider(0.25))\nw.red(1)');
  });

  it('still finds what was compiled, by where it was then', () => {
    const e = editing("w.dim(slider(0.5)); w.red('1 0')");
    const at = e.text.indexOf('1 0');
    write(e, '0.5', '0.735');
    write(e, '0.735', '0.7');
    write(e, '0.7', '0.125');
    const here = e.session.rangeToBuffer(at, at + 3)!;
    expect(e.text.slice(here.from, here.to)).toBe('1 0');
    expect(e.session.evaluated).toBe("w.dim(slider(0.5)); w.red('1 0')");
  });

  it('does nothing when that line has been edited since the run', () => {
    const e = editing('w.dim(slider(0.5))');
    e.type(14, '7');
    expect(write(e, '0.5', '0.2')).toBe(false);
    expect(e.text).toBe('w.dim(slider(07.5))');
  });

  it('is an edit like any other to undo, and to run again', () => {
    const e = editing('w.dim(slider(0.5))');
    write(e, '0.5', '0.8');
    e.change(13, 16, '0.5');
    expect(e.session.hunks()).toHaveLength(1);
    e.session.ran(e.text, e.text);
    expect(e.session.hunks()).toEqual([]);
    expect(e.session.rangeToBuffer(13, 16)).toEqual({ from: 13, to: 16 });
  });
});
