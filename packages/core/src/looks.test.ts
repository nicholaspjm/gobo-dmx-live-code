/**
 * Looks written as named blocks, and mutes written with an underscore: the
 * rewrite that turns them into JavaScript before the scene compiles.
 */

import { describe, it, expect } from 'vitest';

import {
  danglingPatternLines, explainSyntaxError, isMuteLabel, namedReceivers, quotedReceivers, rewriteLooks, unrunLooks,
} from './looks.js';

describe('a named block is a look', () => {
  it('becomes a function with that name, on the same lines', () => {
    const src = 'verse: {\n  wash.color(blue)\n}\ncue(verse)';
    const out = rewriteLooks(src);
    expect(out.looks).toEqual(['verse']);
    expect(out.code).toBe('const verse = function verse() {\n  wash.color(blue)\n};\ncue(verse)');
    expect(out.code.split('\n')).toHaveLength(src.split('\n').length);
  });

  it('finds several, and the brace that closes each', () => {
    const src = "verse: { wash.color(blue); strb.dim(mini('1 - 1 -')) }\nchorus: {\n  if (x) { y() }\n}";
    const out = rewriteLooks(src);
    expect(out.looks).toEqual(['verse', 'chorus']);
    expect(out.code).toContain('const chorus = function chorus() {\n  if (x) { y() }\n};');
  });

  it('is not fooled by braces in strings and comments', () => {
    const src = "verse: {\n  wash.color(mini('{1 0}')) // a } here\n}";
    expect(rewriteLooks(src).code.endsWith('};')).toBe(true);
  });
});

describe('an underscore mutes', () => {
  it("mutes a block, Strudel's _name", () => {
    // Still declared, as nothing, so cue(verse, …) goes on working.
    expect(rewriteLooks('_verse: {\n  wash.red(1)\n}').code).toBe('const verse = null; if (0) {\n  wash.red(1)\n}');
  });

  it("mutes one line, Strudel's _$", () => {
    expect(rewriteLooks('_$: wash.red(sine)').code).toBe('if (0) wash.red(sine)');
  });

  it('mutes with a trailing underscore too', () => {
    expect(rewriteLooks('verse_: { a() }').code).toBe('const verse = null; if (0) { a() }');
  });

  it('knows which labels mute', () => {
    expect(isMuteLabel('_verse')).toBe(true);
    expect(isMuteLabel('verse_')).toBe(true);
    expect(isMuteLabel('_$')).toBe(true);
    expect(isMuteLabel('_')).toBe(false);
    expect(isMuteLabel('verse')).toBe(false);
  });
});

describe('what the editor marks', () => {
  it('reports where each look is named and what each mute covers', () => {
    const src = 'verse: {\n  a()\n}\n_chorus: {\n  b()\n}\n_$: c()';
    const out = rewriteLooks(src);
    expect(out.labels).toEqual([{ name: 'verse', from: 0, to: 5 }]);
    expect(out.muted).toEqual([
      { from: src.indexOf('_chorus'), to: src.indexOf('}\n_$') + 1 },
      { from: src.indexOf('_$'), to: src.length },
    ]);
  });
});

describe('what is left alone', () => {
  it('object keys, and labels inside a block', () => {
    const src = "defineFixture('bar', {\n  name: 'Bar',\n})\nconst o = { verse: { a: 1 } }";
    expect(rewriteLooks(src).code).toBe(src);
  });

  it("Strudel's $: on a single line, which runs as it always did", () => {
    expect(rewriteLooks('$: wash.red(sine)').code).toBe('$: wash.red(sine)');
  });

  it('a label inside a string or a comment', () => {
    const src = "// verse: {\nconst s = 'chorus: {'";
    expect(rewriteLooks(src).code).toBe(src);
  });

  it('a ternary carried onto the next line', () => {
    const src = 'const x = a\n  ? b\n  : c';
    expect(rewriteLooks(src).code).toBe(src);
  });

  it('a brace inside a regular expression', () => {
    const src = "verse: {\n  const re = /[{]/\n  wash.red(1)\n}\ncue(verse)";
    const out = rewriteLooks(src);
    expect(out.looks).toEqual(['verse']);
    expect(out.code).toContain('wash.red(1)\n};\ncue(verse)');
  });

  it('a slash that divides, which is not a regular expression', () => {
    const src = 'verse: {\n  wash.dim(a / 2)\n}';
    expect(rewriteLooks(src).code).toBe('const verse = function verse() {\n  wash.dim(a / 2)\n};');
  });
});

describe('what still parses', () => {
  it('a muted declaration', () => {
    const out = rewriteLooks('_$: const x = 1\nx');
    expect(out.code).toBe('if (0) var x = 1\nx');
    expect(() => new Function(out.code)).not.toThrow();
  });

  it('break out of a look, which becomes return', () => {
    const out = rewriteLooks('verse: {\n  if (a) break verse\n  b()\n}');
    expect(out.code).toBe('const verse = function verse() {\n  if (a) return\n  b()\n};');
    expect(() => new Function('a', 'b', out.code)).not.toThrow();
  });
});

describe('a chain that starts on a quoted pattern', () => {
  const pattern = (name: string): boolean => ['fast', 'slow', 'fadeOut'].includes(name);
  const spots = (src: string) => quotedReceivers(src, pattern).map(({ from, to }) => src.slice(from, to));

  it("finds Strudel's \"1 0\".fast(2), in either quote", () => {
    expect(spots(`wash.dim("1 0".fast(2))`)).toEqual(['"1 0"']);
    expect(spots("wash.dim('1 - - -'.fadeOut(2))")).toEqual(["'1 - - -'"]);
  });

  it('finds one carried onto the next line', () => {
    expect(spots("wash.dim('1 0'\n  .slow(2))")).toEqual(["'1 0'"]);
  });

  it("leaves a string's own methods, other names, and strings in comments alone", () => {
    expect(spots("'a b'.split(' ')")).toEqual([]);
    expect(spots("'a b'.nope(1)")).toEqual([]);
    expect(spots("// '1 0'.fast(2)")).toEqual([]);
    expect(spots("wash.dim('1 0')")).toEqual([]);
  });
});

describe('what the review found', () => {
  it('a ternary carried across lines is not a label', () => {
    const src = 'const cfg = big ?\n  small : { v: 0.5 }';
    expect(rewriteLooks(src).code).toBe(src);
    const muted = 'const x = night ?\n  _dark :\n  1';
    expect(rewriteLooks(muted).code).toBe(muted);
  });

  it('break verse written in a string or comment is left alone', () => {
    const out = rewriteLooks('verse: {\n  log("break verse") // break verse\n}');
    expect(out.code).toContain('"break verse"');
    expect(out.code).toContain('// break verse');
  });

  it('names the looks that are muted', () => {
    expect(rewriteLooks('_bridge: { a() }\n_$: b()').mutedLooks).toEqual(['bridge']);
  });
});

describe('a pattern handed to no light', () => {
  it('is found on a line of its own, quoted or from a signal', () => {
    expect(danglingPatternLines("const w = fixture(1, 'dim')\n'1 0'.fast(2)\nsine.slow(4)\nw.dim(saw)")).toEqual([2, 3]);
  });

  it('finds the editor-tagged form too', () => {
    expect(danglingPatternLines("m('1 0', 3).fast(2)")).toEqual([1]);
  });

  it('leaves lights, mutes, assignments and inline pictures alone', () => {
    const src = "'use strict'\nconst p = sine.slow(4)\n_verse: {\n  sine.slow(2)\n}\n_$: '1 0'\nsine._scope()\nmaster.dim(1)";
    expect(danglingPatternLines(src, ['_scope'])).toEqual([]);
  });

  it('is found behind a label and inside a look', () => {
    const src = "$: '1 0'\nkick: sine.slow(4)\nverse: {\n  w.dim(1)\n  '1 0'.fast(2)\n  $: saw\n}\n$: w.dim('1 0')";
    expect(danglingPatternLines(src)).toEqual([1, 2, 5, 6]);
  });
});

describe('a mute inside a look', () => {
  it('mutes its line, and the editor is told which', () => {
    const src = 'verse: {\n  _$: w.dim(1)\n  x.dim(1)\n}';
    const out = rewriteLooks(src);
    expect(out.code).toBe('const verse = function verse() {\n  if (0) w.dim(1)\n  x.dim(1)\n};');
    expect(out.muted).toEqual([{ from: src.indexOf('_$'), to: src.indexOf('\n  x') }]);
  });

  it('leaves object keys and deeper labels alone', () => {
    const src = '{\n  const o = { _a: 1 }\n  if (x) { _b: y() }\n}';
    expect(rewriteLooks(`verse: ${src}`).code).toBe(`const verse = function verse() ${src};`);
  });
});

describe('an old version kept muted beside the new one', () => {
  const parses = (code: string): void => {
    expect(() => new Function(`"use strict";\n${rewriteLooks(code).code}`)).not.toThrow();
  };

  it('is fine for a look, on either side', () => {
    parses('_verse: { a() }\nverse: { b() }\ncue(verse)');
    parses('verse: { b() }\n_verse: { a() }\nverse_: { c() }\ncue(verse)');
    expect(rewriteLooks('_verse: { a() }\nverse: { b() }').mutedLooks).toEqual([]);
  });

  it('is fine for a declaration, at the top and in a look', () => {
    parses('_$: const lvl = 1\nconst lvl = 0.5\nw.dim(lvl)');
    parses('verse: {\n  _$: const lvl = 1, other = 2\n  const lvl = 0.5\n}');
  });
});

describe("Strudel's solo, S$:", () => {
  it('mutes the other labelled lines, and nothing else', () => {
    const src = 'const w = fixture(1)\nS$: a()\n$: b()\nkick: c()\nverse: { d() }\ne()';
    const out = rewriteLooks(src);
    expect(out.code).toBe('const w = fixture(1)\nS$: a()\nif (0) b()\nif (0) c()\nconst verse = function verse() { d() };\ne()');
    expect(out.solo).toEqual([src.indexOf('S$')]);
    expect(out.muted).toHaveLength(2);
  });

  it('takes S_name, and leaves names that only start with S alone', () => {
    expect(rewriteLooks('S_kick: a()\n$: b()').code).toContain('if (0) b()');
    for (const src of ['Snare: a()\n$: b()', '_S$: a()\n$: b()']) expect(rewriteLooks(src).solo).toEqual([]);
    expect(rewriteLooks('Strobe: { a() }').looks).toEqual(['Strobe']);
  });
});

describe('look names', () => {
  it('can carry accents', () => {
    const out = rewriteLooks('café: {\n  if (x) break café\n  a()\n}\n_été: { b() }\ncue(café, été)');
    expect(out.looks).toEqual(['café']);
    expect(out.mutedLooks).toEqual(['été']);
    expect(out.code).toContain('if (x) return\n');
  });

  it('are found unused only when none of them is run', () => {
    expect(unrunLooks('verse: { a() }\nchorus: { b() }\n// verse', ['verse', 'chorus'])).toEqual(['verse', 'chorus']);
    expect(unrunLooks('verse: { a() }\nchorus: { b() }\ncue(verse)', ['verse', 'chorus'])).toEqual([]);
    expect(unrunLooks('verse: { a() }\nverse()', ['verse'])).toEqual([]);
  });
});

describe('what a syntax error is about', () => {
  const explain = (code: string): string => {
    try {
      new Function(`"use strict";\n${rewriteLooks(code).code}`);
    } catch (err) {
      const e = explainSyntaxError(code, (err as Error).message);
      return e === null ? '' : `${e.line}: ${e.message}`;
    }
    throw new Error('it parses');
  };

  it('a name declared twice, naming both lines', () => {
    expect(explain('const w = 1\n\nconst w = 2')).toMatch(/^3: w is already declared on line 1\./);
    expect(explain('verse: { a() }\nverse: { b() }')).toMatch(/^2: there are two looks called verse, here and on line 1\./);
  });

  it('two looks may each use a name, and one look may not use it twice', () => {
    expect(explain('a: {\n const l = 1\n}\nb: {\n const l = 1\n const l = 2\n}')).toMatch(/^6: l is already declared on line 5\./);
  });

  it('a look whose brace is never closed, naming where it opens', () => {
    expect(explain('verse: {\n  a()\n\nchorus: {\n  b()\n}\ncue(verse, chorus)')).toMatch(/^1: the look verse opens with \{ here/);
  });

  it('a look named with a word of JavaScript', () => {
    expect(explain('w()\nbreak: {\n  a()\n}')).toMatch(/^2: break is a word JavaScript keeps for itself.*breakLook/);
  });

  it('nothing, when the brackets pair up', () => {
    expect(explain('const = 1')).toBe('');
  });
});

describe('chains on text', () => {
  const pattern = (name: string): boolean => ['fast', 'add', 'sub'].includes(name);
  const quoted = (src: string) => quotedReceivers(src, pattern).map(({ from, to }) => src.slice(from, to));
  const named = (src: string) => namedReceivers(src, pattern).map(({ from, to }) => src.slice(from, to));

  it('carry on past a comment and past brackets that only group', () => {
    expect(quoted("w.dim('1 0' // kick\n  .fast(2))")).toEqual(["'1 0'"]);
    expect(quoted("w.dim(('1 0').fast(2))")).toEqual(["'1 0'"]);
    expect(quoted("f('1 0').fast(2)")).toEqual([]);
  });

  it("start with Strudel's combining forms", () => {
    expect(quoted("'0.2 0.4'.add.squeeze('0 .1')")).toEqual(["'0.2 0.4'"]);
    expect(quoted("'0.2 0.4'.add.length(1)")).toEqual([]);
  });

  it('take a template with a value in it only when asked', () => {
    const src = '`1 ${x}`.fast(2)';
    expect(quotedReceivers(src, pattern)).toEqual([]);
    expect(quotedReceivers(src, pattern, true)).toEqual([{ from: 0, to: 8 }]);
  });

  it('start on a name that holds text, or a list of it', () => {
    const src = "const kick = '1 0', hat = '0 1'\nconst beats = ['1 0', '0 1']\nconst w = fixture(1)\n"
      + 'w.dim(kick.fast(2))\nw.dim(hat.sub.out(1))\nw.dim(beats[n[0]].fast(2))\nw.fast(2)\no.kick.fast(2)\nkick.split(1)';
    expect(named(src)).toEqual(['kick', 'hat', 'beats[n[0]]']);
  });
});
