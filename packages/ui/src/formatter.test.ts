/**
 * Formatting, and what it must not disturb: text typed while it works, the
 * marks and widgets on the scene, and what the scene says.
 */

import { describe, it, expect } from 'vitest';
import { ChangeSet, EditorState, StateEffect, StateField, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { EXAMPLES } from './examples.js';
import { formatChanges, formatEditor, formatGoboCode } from './formatter.js';

/** An editor that also follows one position, as a widget's place is followed. */
function editing(doc: string) {
  const mark = StateEffect.define<number>();
  const marked = StateField.define<number>({
    create: () => -1,
    update: (v, tr) => tr.effects.reduce((a, e) => (e.is(mark) ? e.value : a), tr.changes.mapPos(v, 1)),
  });
  const view = {
    state: EditorState.create({ doc, extensions: [marked] }),
    dispatch(spec: TransactionSpec) { view.state = view.state.update(spec).state; },
  };
  return {
    view: view as unknown as EditorView,
    text: () => view.state.doc.toString(),
    mark: (at: number) => view.dispatch({ effects: mark.of(at) }),
    marked: () => view.state.doc.sliceString(view.state.field(marked)),
    insert: (at: number, text: string) => view.dispatch({ changes: { from: at, insert: text } }),
    cursor: (at?: number) => {
      if (at !== undefined) view.dispatch({ selection: { anchor: at } });
      return view.state.selection.main.head;
    },
  };
}

const MESSY = 'const w = fixture( 1,"dim" );\nw.dim(  slider(0.5))\nw.dim(sine.slow(4).range(0.1,0.9).add(mini("1 0 1 0")).mul(slider("level",0.5,0,1)));\n';

describe('formatChanges', () => {
  it('turns one text into the other, in small pieces', async () => {
    const after = await formatGoboCode(MESSY);
    const changes = ChangeSet.of(formatChanges(MESSY, after), MESSY.length);
    expect(changes.apply(EditorState.create({ doc: MESSY }).doc).toString()).toBe(after);
    let touched = 0;
    changes.iterChanges((a, b) => { touched += b - a; });
    expect(touched).toBeLessThan(40);
  });

  it('does so for any two texts', () => {
    const texts = ['', 'a', 'a b c', 'c b a', 'x(1)\n', 'x( 1 )\ny()', '  a\n  b', EXAMPLES[2].code, EXAMPLES[1].code];
    for (const a of texts) {
      for (const b of texts) {
        const changes = ChangeSet.of(formatChanges(a, b), a.length);
        expect(changes.apply(EditorState.create({ doc: a }).doc).toString()).toBe(b);
      }
    }
  });
});

describe('formatEditor', () => {
  it('keeps a position on the call it belongs to, and the cursor in its place', async () => {
    const e = editing(MESSY);
    e.mark(MESSY.indexOf('slider("level"'));
    e.cursor(MESSY.indexOf('range'));
    expect(await formatEditor(e.view)).toBe('formatted');
    expect(e.text()).toBe(await formatGoboCode(MESSY));
    expect(e.marked()).toMatch(/^slider\('level'/);
    expect(e.text().slice(e.cursor())).toMatch(/^range\(/);
  });

  it('keeps what is typed while it works, and formats that too', async () => {
    const e = editing(MESSY);
    const done = formatEditor(e.view);
    e.insert(e.text().length, 'w.dim( sine )');
    expect(await done).toBe('formatted');
    expect(e.text()).toBe(await formatGoboCode(`${MESSY}w.dim( sine )`));
    expect(e.text()).toContain('w.dim(sine)');
  });

  it('leaves the text alone when it has changed and a run is waiting', async () => {
    const e = editing(MESSY);
    const done = formatEditor(e.view, { once: true });
    e.insert(e.text().length, 'w.dim( sine )');
    expect(await done).toBe('changed');
    expect(e.text()).toBe(`${MESSY}w.dim( sine )`);
  });

  it('says when there was nothing to do', async () => {
    expect(await formatEditor(editing('w.dim(1)\n').view)).toBe('unchanged');
  });
});

describe('a muted declaration', () => {
  it('is formatted, and keeps the word it was declared with', async () => {
    expect(await formatGoboCode('_$: const x = fixture( 1,"dim" )\nconst y = 2;\n$: let z=3\n_$: var v=4'))
      .toBe("_$: const x = fixture(1, 'dim')\nconst y = 2\n$: let z = 3\n_$: var v = 4\n");
  });

  it('is not looked for in strings and comments', async () => {
    const source = "// _$: const x = 1\nconst s = `\n_$: const y = 1`\n";
    expect(await formatGoboCode(source)).toBe(source);
  });
});
