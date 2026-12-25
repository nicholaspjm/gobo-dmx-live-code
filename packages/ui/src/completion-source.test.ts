/**
 * What is offered where the cursor is, and what accepting it writes.
 *
 * Each case is a scene with | for the cursor, run through the real completion
 * source and the option's own apply.
 */

import { describe, it, expect } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { CompletionContext, type Completion } from '@codemirror/autocomplete';
import { javascript } from '@codemirror/lang-javascript';

import { goboCompletions } from './autocomplete.js';

function at(scene: string) {
  const pos = scene.indexOf('|');
  const state = EditorState.create({ doc: scene.replace('|', ''), extensions: [javascript()] });
  return { state, pos, result: goboCompletions(new CompletionContext(state, pos, false)) };
}

/** Labels that start with what has been typed, best first. */
function offered(scene: string): string[] {
  const { state, pos, result } = at(scene);
  if (!result) return [];
  const typed = state.sliceDoc(result.from, pos).toLowerCase();
  return [...result.options]
    .filter((o) => o.label.toLowerCase().startsWith(typed))
    .sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0) || a.label.localeCompare(b.label))
    .map((o) => o.label);
}

/** The scene after accepting `label`, cursor included. */
function accept(scene: string, label: string): string {
  const { state, pos, result } = at(scene);
  const option = result?.options.find((o) => o.label === label) as Completion;
  const view = { state, dispatch(spec: TransactionSpec) { view.state = view.state.update(spec).state; } };
  if (typeof option.apply === 'function') {
    option.apply(view as unknown as EditorView, option, result!.from, pos);
  } else {
    view.dispatch({ changes: { from: result!.from, to: pos, insert: option.label }, selection: { anchor: result!.from + option.label.length } });
  }
  const text = view.state.doc.toString();
  const head = view.state.selection.main.head;
  return `${text.slice(0, head)}|${text.slice(head)}`;
}

describe('after a dot', () => {
  it.each([
    ['a call', 'w.dim(sine.slow(4).ra|)', 'range'],
    ['a call on its own', 'sine.slow(4).ra|', 'range'],
    ['mini()', "mini('1 0').fa|", 'fast'],
    ['a quoted pattern', "'1 0'.fa|", 'fast'],
    ['backticks', '`1 0`.fa|', 'fast'],
    ['an index', 'lights[0].fi|', 'fill'],
    ['a line that carries the chain on', 'sine\n  .slow(4)\n  .ra|', 'range'],
    ['a dot at the start of a line', 'sine\n  .ra|', 'range'],
    ['?.', 'wash?.fi|', 'fill'],
  ])('on %s, offers methods', (_what, scene, label) => {
    const list = offered(scene);
    expect(list).toContain(label);
    // Top-level names, which cannot follow a dot.
    for (const bare of ['rand', 'randcat', 'fastcat', 'fixture', 'cosine']) expect(list).not.toContain(bare);
  });

  it('with nothing typed yet, puts pattern methods first on a pattern', () => {
    const list = offered('sine.slow(4).|');
    expect(list.indexOf('range')).toBeLessThan(list.indexOf('pixelGrid'));
    expect(list).toContain('pixelGrid');
  });

  it('puts the methods of a light first on the call that patches it', () => {
    const list = offered("fixture(1, 'rgb').|");
    expect(list.indexOf('viz')).toBeLessThan(list.indexOf('euclid'));
  });

  it('and first after a setter, which hands the light back', () => {
    const scene = "const w = fixture(1, 'dim-rgb')\nw.color('red').";
    const list = offered(`${scene}|`);
    expect(list.indexOf('dim')).toBeLessThan(list.indexOf('euclid'));
    expect(offered(`${scene}di|`)[0]).toBe('dim');
    // Inside the setter it is still a pattern.
    const inside = offered(`${scene}dim(sine.slow(4).|`);
    expect(inside.indexOf('range')).toBeLessThan(inside.indexOf('pixelGrid'));
  });

  it('says nothing inside a number, and still completes names after one', () => {
    expect(offered('w.dim(0.5|)')).toEqual([]);
    expect(offered('w.dim(1.|)')).toEqual([]);
    expect(offered('wash2.re|')).toContain('red');
  });

  it('takes a spread for a name, not a method', () => {
    expect(offered('stack(...si|)')).toContain('sine');
  });
});

describe('accepting', () => {
  it('writes the parentheses, with the cursor where the argument goes', () => {
    expect(accept('wash.re|', 'red')).toBe('wash.red(|)');
    expect(accept('wash.of|', 'off')).toBe('wash.off()|');
  });

  it('keeps parentheses that are already there', () => {
    expect(accept('wash.re|(0.5)', 'red')).toBe('wash.red(|0.5)');
    expect(accept('wash.| (0.5)', 'dim')).toBe('wash.dim (|0.5)');
    expect(accept('wash.of|()', 'off')).toBe('wash.off()|');
  });

  it('replaces the rest of a name the cursor is inside', () => {
    expect(accept('wash.re|d(0.5)', 'red')).toBe('wash.red(|0.5)');
    expect(accept('bar.pix|el(0)', 'pixelGrid')).toBe('bar.pixelGrid(|0)');
  });

  it('leaves the word after the cursor when it is another one', () => {
    expect(accept('w.dim(mi|wash)', 'mini')).toBe('w.dim(mini(|)wash)');
  });

  it('replaces the whole of a fixture id', () => {
    expect(accept("fixture(1, 'r|gb')", 'rgbw')).toBe("fixture(1, 'rgbw|')");
  });
});
