/**
 * Which line each inline widget sits on, while the text around it changes.
 *
 * A handle or a meter beside the wrong line is read as that line's light, so
 * every case here is about it staying with the call that made it.
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { tagLocations } from './mini-locations.js';
import { RunSession } from './run-session.js';

const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert };
g.document ??= inert;

let core: typeof import('@gobo/core');
let viz: typeof import('./inline-viz.js');

beforeAll(async () => {
  core = await import('@gobo/core');
  viz = await import('./inline-viz.js');
  await core.initStrudel();
}, 30_000);

beforeEach(() => {
  core.clearDefs();
});

/** An editor with the widgets in it, wired to a session the way main.ts is. */
function editing(source: string) {
  const session = new RunSession();
  const view = {
    state: EditorState.create({ doc: source, extensions: [viz.vizDecorationsField] }),
    dispatch(spec: TransactionSpec) {
      const tr = view.state.update(spec);
      if (tr.docChanged) session.edited(tr.changes, tr.newDoc.toString());
      view.state = tr.state;
    },
  };
  const evaluate = (code: string): void => {
    const r = core.evalCode(code);
    if (!r.success) throw new Error(r.error);
  };
  const place = (): void => viz.refreshViz(view as unknown as EditorView, { running: session });
  return {
    text: () => view.state.doc.toString(),
    /** Run the whole buffer. */
    run(tag = true) {
      const code = view.state.doc.toString();
      evaluate(tag ? tagLocations(code).code : code);
      session.ran(code, code);
      place();
    },
    /** Run what is already running again, as a cue press does. */
    runAgain() {
      const code = session.source!;
      evaluate(tagLocations(code).code);
      session.ran(code, view.state.doc.toString());
      place();
    },
    insert(at: number, text: string) { view.dispatch({ changes: { from: at, insert: text } }); },
    remove(from: number, to: number) { view.dispatch({ changes: { from, to } }); },
    lineEnd: (n: number) => view.state.doc.line(n).to,
    /** The first widget, drawn into a stand-in element. */
    draw(levels: number[]): Record<string, string> {
      const style: Record<string, string> = {};
      const was = g.document;
      g.document = { createElement: () => ({ style, setAttribute() {} }) };
      try {
        const drawn = viz.placedDecorations(view.state).iter().value!.spec.widget;
        drawn.toDOM();
        drawn.update(levels);
        drawn.destroy();
      } finally {
        g.document = was;
      }
      return style;
    },
    /** Every widget as `line text → what it draws`, top to bottom. */
    widgets(): string[] {
      const out: string[] = [];
      viz.placedDecorations(view.state).between(0, view.state.doc.length, (from, _to, deco) => {
        const line = view.state.doc.lineAt(from);
        const spec = deco.spec as { widget?: { entry?: { name?: string; startChannel?: number } }; attributes?: { class: string } };
        const what = spec.widget
          ? `${spec.widget.entry?.name?.replace(/@.*/, '') ?? spec.widget.entry?.startChannel ?? 'pattern'}`
          : spec.attributes!.class.split('-').pop()!;
        expect(from, 'widgets sit at the end of a line, tints at the start').toBe(spec.widget ? line.to : line.from);
        out.push(`${line.number}: ${what}`);
      });
      return out;
    },
  };
}

describe('a widget while its scene is edited', () => {
  const SCENE = "const w = fixture(1, 'dim').viz('meter')\nw.dim(slider(0.5))\n// after";

  it('stays on its line when Enter is pressed at the end of it', () => {
    const e = editing(SCENE);
    e.run();
    expect(e.widgets()).toEqual(['1: 1', '2: slider']);
    e.insert(e.lineEnd(2), '\n');
    e.insert(e.lineEnd(3), 'w.dim(1)');
    expect(e.widgets()).toEqual(['1: 1', '2: slider']);
    e.insert(e.lineEnd(1), '\n\n');
    expect(e.widgets()).toEqual(['1: 1', '4: slider']);
  });

  it('moves down with its line, and stays at the end as the line grows', () => {
    const e = editing(SCENE);
    e.run();
    e.insert(e.text().indexOf('w.dim'), '\n');
    e.insert(e.lineEnd(3), ' // level');
    expect(e.widgets()).toEqual(['1: 1', '3: slider']);
  });

  it('goes when the call it belongs to is deleted', () => {
    const e = editing(SCENE);
    e.run();
    e.remove(e.text().indexOf('w.dim'), e.text().indexOf('// after'));
    expect(e.widgets()).toEqual(['1: 1']);
  });

  it('keeps a tint on the line of its call', () => {
    const e = editing("const w = fixture(1, 'dim')\nw.dim(sine.glow())");
    e.run();
    expect(e.widgets()).toEqual(['2: glow']);
    e.insert(e.lineEnd(1), '\n');
    expect(e.widgets()).toEqual(['3: glow']);
    e.insert(e.lineEnd(3), '\n');
    expect(e.widgets()).toEqual(['3: glow']);
  });
});

describe('a run of something other than what the editor holds', () => {
  const SCENE = "const w = fixture(1, 'dim').viz('meter')\nconst c = pick('warm')\nw.dim(slider('level', 0.5))\nch(9, slider(0.5))\nch(8, sine.glow())";

  it('puts every widget beside its call, below edits that are waiting', () => {
    const e = editing(SCENE);
    e.run();
    e.insert(0, "// slider('level')\n// a note\n\n");
    e.runAgain();
    expect(e.widgets()).toEqual(['4: 1', '5: warm', '6: level', '7: slider', '8: glow']);
  });

  it('leaves off a widget whose call has been rewritten since', () => {
    const e = editing(SCENE);
    e.run();
    const at = e.text().indexOf("slider('level'");
    e.remove(at, e.text().indexOf('\n', at));
    e.runAgain();
    expect(e.widgets()).toEqual(['1: 1', '2: warm', '4: slider', '5: glow']);
  });
});

describe('.viz() beside the light it was chained on', () => {
  it('when the looks run in another order', () => {
    const e = editing([
      'verse: {',
      "  fixture(1, 'dim').viz('meter')",
      '}',
      'chorus: {',
      "  fixture(5, 'dim').viz('meter')",
      '}',
      "cue(chorus, verse, '<verse chorus>')",
    ].join('\n'));
    e.run();
    expect(e.widgets()).toEqual(['2: 1', '5: 5']);
  });

  it('when a line above it is muted', () => {
    const e = editing("_$: fixture(1, 'dim').viz('meter')\n$: fixture(20, 'dim').viz('meter')");
    e.run();
    expect(e.widgets()).toEqual(['2: 20']);
  });

  it('when a loop above it makes several', () => {
    const e = editing("for (const n of [1, 2, 3]) {\n  fixture(n, 'dim').viz()\n}\nrgbStrip(20, 2).viz()");
    e.run();
    expect(e.widgets()).toEqual(['2: 1', '2: 2', '2: 3', '4: 20']);
  });

  it('is counted when the scene ran without tags', () => {
    const e = editing("fixture(1, 'dim').viz('meter')\nfixture(5, 'dim').viz('meter')");
    e.run(false);
    expect(e.widgets()).toEqual(['1: 1', '2: 5']);
  });

  it('draws nothing for a kind it does not have', () => {
    const e = editing("fixture(1, 'dim').viz('metre')\nfixture(5, 'dim').viz('meter')");
    e.run();
    expect(e.widgets()).toEqual(['2: 5']);
  });
});

describe('a stop that blacks out', () => {
  it('takes the tint off the line', () => {
    const vars = new Map<string, string>();
    const line = { isConnected: true, style: { setProperty: (k: string, v: string) => vars.set(k, v) } };
    const was = g.document;
    g.document = { querySelector: () => line };
    try {
      const e = editing("const w = fixture(1, 'dim')\nw.dim(pure(1).glow())");
      e.run();
      viz.drawPatterns();
      expect(vars.get('--gobo-val')).toBe('1.000');
      core.clearDefs();
      viz.drawDark();
      expect(vars.get('--gobo-val')).toBe('0');
    } finally {
      g.document = was;
    }
  });
});

describe('keys while a slider handle has the focus', () => {
  const key = (k: string, mods = {}) => ({ key: k, altKey: false, ctrlKey: false, metaKey: false, ...mods });

  it('keeps the ones that move it, and lets every shortcut through', () => {
    expect(viz.movesHandle(key('ArrowLeft'))).toBe(true);
    expect(viz.movesHandle(key('PageUp'))).toBe(true);
    expect(viz.movesHandle(key('1', { altKey: true }))).toBe(false);
    expect(viz.movesHandle(key('m', { altKey: true }))).toBe(false);
    expect(viz.movesHandle(key('F', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(viz.movesHandle(key('ArrowDown', { altKey: true }))).toBe(false);
  });
});

describe("the colour in .viz('color')", () => {
  it('is white at the level of the dimmer, on a light with nothing else', () => {
    const e = editing("fixture(1, 'dim').viz('color')");
    e.run();
    expect(e.draw([255]).background).toBe('rgb(255,255,255)');
    expect(e.draw([128]).background).toBe('rgb(128,128,128)');
  });

  it('is the mix scaled by the dimmer, on a light with colours', () => {
    const e = editing("fixture(1, 'rgbw').viz('color')");
    e.run();
    expect(e.draw([255, 0, 0, 0]).background).toBe('rgb(255,0,0)');
  });
});
