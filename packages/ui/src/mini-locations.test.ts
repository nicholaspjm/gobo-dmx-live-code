/**
 * Rewriting mini() so its leaves know where they came from.
 *
 * This runs on the path that guarantees a mistyped paren leaves the rig
 * exactly as it was, so the bar is not "does it tag things" but "does it ever
 * change the meaning of a scene". Everything it is unsure of it must leave
 * alone: a missed call costs an outline, a wrong rewrite costs the show.
 */

import { describe, it, expect } from 'vitest';

import { tagLocations, tagMiniLocations } from './mini-locations.js';

describe('tagMiniLocations', () => {
  it('renames the call, because mini() has no offset parameter', () => {
    // Adding a second argument to mini() would be silently ignored and nothing
    // would ever light up. It has to become m().
    const out = tagMiniLocations("bar.dim(mini('1 0'))");
    expect(out.tagged).toBe(1);
    expect(out.code).toContain("m('1 0', ");
    expect(out.code).not.toContain('mini(');
  });

  it('passes the offset of the opening quote', () => {
    // @strudel/mini re-adds the quote before parsing and counts from there,
    // so the offset of the first character inside would be one column left.
    const src = "x(mini('1 0'))";
    const quote = src.indexOf("'");
    expect(tagMiniLocations(src).code).toContain(`, ${quote})`);
  });

  it('leaves a call inside a comment alone', () => {
    const src = "// bar.dim(mini('1 0'))\nbar.full()";
    expect(tagMiniLocations(src)).toEqual({ code: src, tagged: 0 });
  });

  it('leaves a call inside a string alone', () => {
    const src = `const s = "bar.dim(mini('1 0'))"`;
    expect(tagMiniLocations(src)).toEqual({ code: src, tagged: 0 });
  });

  it('leaves a method call of the same name alone', () => {
    // someone.mini(…) is not ours to rewrite.
    const src = "thing.mini('1 0')";
    expect(tagMiniLocations(src)).toEqual({ code: src, tagged: 0 });
  });

  it('leaves a call that is already passing an offset alone', () => {
    const src = "x(m('1 0', 4))";
    expect(tagMiniLocations(src)).toEqual({ code: src, tagged: 0 });
  });

  it('leaves a non-literal argument alone', () => {
    const src = 'x(mini(pattern))';
    expect(tagMiniLocations(src)).toEqual({ code: src, tagged: 0 });
  });

  it('leaves a string with an escape alone', () => {
    const src = "x(mini('a\\'b'))";
    expect(tagMiniLocations(src)).toEqual({ code: src, tagged: 0 });
  });

  it('leaves a multi-argument mini alone', () => {
    // mini('a', 'b') sequences two strings; m() takes one.
    const src = "x(mini('1 0', '0 1'))";
    expect(tagMiniLocations(src)).toEqual({ code: src, tagged: 0 });
  });

  it('handles several calls on one line without shifting the later offsets', () => {
    const src = "a(mini('1 0')); b(mini('0 1'))";
    const firstQuote = src.indexOf("'");
    const secondQuote = src.indexOf("'", src.indexOf('b('));
    const out = tagMiniLocations(src);
    expect(out.tagged).toBe(2);
    expect(out.code).toContain(`, ${firstQuote})`);
    expect(out.code).toContain(`, ${secondQuote})`);
  });

  it('takes double quotes as readily as single', () => {
    expect(tagMiniLocations('x(mini("1 0"))').tagged).toBe(1);
  });

  it('changes nothing in a scene with no mini at all', () => {
    const src = "const wash = fixture(1, 'rgb')\nwash.color(red)";
    expect(tagMiniLocations(src)).toEqual({ code: src, tagged: 0 });
  });
});

describe('.viz() on a light', () => {
  it('is stamped with where it is written, ahead of its own arguments', () => {
    const src = "wash.viz('color')\nbar.viz()";
    expect(tagLocations(src).code).toBe(`wash.viz(4, 'color')\nbar.viz(${src.lastIndexOf('.')}, )`);
  });
});

describe("Strudel's names for the inline visuals", () => {
  it('tags them with their offset the same way', () => {
    const src = "wash.dim(sine._scope())";
    const out = tagLocations(src).code;
    expect(out).toContain(`._scope(${src.indexOf('._scope')})`);
  });
});

describe('a bare string handed to a setter', () => {
  it('is tagged like a mini call, so it gets the live outline', () => {
    const src = "wash.dim('1 - 1 -')";
    expect(tagLocations(src).code).toBe(`wash.dim(m('1 - 1 -', ${src.indexOf("'")}))`);
  });

  it('leaves a string that is a name, not a pattern, alone', () => {
    const src = "head.slots('color')\nconst w = fixture(1, 'rgb')";
    expect(tagLocations(src).code).toBe(src);
  });

  it('leaves a call with more than the string in it alone', () => {
    const src = "wash.set('dim', 0.5)";
    expect(tagLocations(src).code).toBe(src);
  });
});

describe('strings among the arguments of a pattern function', () => {
  it('are each tagged with where they are, in lists and objects too', () => {
    const src = "arrange([2, '1 0'], [1, \"0 1\"])\n'<a b>'.pick({ a: '1 0', b: `0 1` })";
    const { code } = tagLocations(src);
    for (const s of ["'1 0'", '"0 1"', "'<a b>'", '`0 1`']) {
      expect(code).toContain(`m(${s}, ${src.indexOf(s)})`);
    }
  });

  it('are left alone inside another call, a comment or a longer expression', () => {
    for (const src of [
      "stack(load('1 0'))",
      "stack(1 /* '1 0' */, 2)",
      "ch(1, '1 0' + x)",
      "ch(1, on ? '1 0' : '0 1')",
      'ch(1, `${a} 0`)',
      "ch(1, '1 0'",
      "rig.stack('1 0')",
    ]) {
      expect(tagLocations(src).code).toBe(src);
    }
  });
});

describe("Strudel's unnamed slider", () => {
  it('is stamped with where it is written, so its handle lands on that call', () => {
    const src = 'wash.dim(slider(0.5))\nstrb.dim(slider(0.2, 0, 1))';
    const out = tagLocations(src).code;
    expect(out).toContain(`slider.at(${src.indexOf('slider(0.5')}, 0)(0.5)`);
    expect(out).toContain(`slider.at(${src.lastIndexOf('slider(')}, 1)(0.2, 0, 1)`);
  });

  it('leaves a named slider, and one in a comment, alone', () => {
    const src = "wash.dim(slider('level', 0.5))\n// slider(0.5)";
    expect(tagLocations(src).code).toBe(src);
  });
});

describe('a chain that starts on a quoted pattern', () => {
  it('is tagged like mini(), so the steps light up', () => {
    const src = 'wash.dim("1 0".fast(2))';
    expect(tagLocations(src).code).toBe(`wash.dim(m("1 0", ${src.indexOf('"')}).fast(2))`);
  });
});

describe('strings the editor leaves for the engine', () => {
  it('a quoted number, a slash that is not a speed, a hex colour, and Array fill', () => {
    for (const src of ["Array(4).fill('1 0')", "Array.from([1, 2]).map(f).concat([3]).fill('red', 1)", "w.dim('128')", "h.color('red/blue')", "p.color('#ff8800')", "Array(4).fill('1')"]) {
      expect(tagLocations(src).code).toBe(src);
    }
  });
});

describe('names JavaScript or the scene already has a use for', () => {
  it('leaves a Set, a list held in a name and the scene\'s own function alone', () => {
    for (const src of [
      "const on = new Set(); on.add('front')",
      "new Set().add('front')",
      "const s = []; s.fill('on')",
      "function seq(k) { return levels[k] ?? 0 }\nw.dim(seq('front'))",
      "const add = k => k + 1; add('front')",
    ]) expect(tagLocations(src).code).toBe(src);
  });

  it('still tags the pattern and the strip', () => {
    for (const src of [
      "sine.add('0 1')", "mini('0 1').add('1 0')", "s.mul(2).add('0 1')", "const s = rgbStrip(1, 8)\ns.fill('red blue')",
      "bar.pixels.fill('red blue')", "rgbStrip(1, 8).fill('red blue')", "seq('1 0', '0 1')",
    ]) expect(tagLocations(src).tagged, src).toBeGreaterThan(0);
  });
});

describe('strings after a chained setter', () => {
  it('are tagged like the first', () => {
    const src = "wash.color('red').dim('1 0')";
    expect(tagLocations(src).code).toBe("wash.color(m('red', 11)).dim(m('1 0', 22))");
  });

  it('are a colour for .fill() at the end of a strip', () => {
    const src = "const bar = rgbStrip(1, 8)\nbar.viz('strip').fill('red blue')";
    expect(tagLocations(src).code).toContain(".fill(m('red blue',");
    const list = "names.map(String).fill('red blue')";
    expect(tagLocations(list).code).toBe(list);
  });

  it('leave one hex colour and a CSS mix for the engine, and take a pattern of them', () => {
    for (const s of ["wash.color('#ff6600')", "wash.color('rgb(255, 0, 0)')"]) expect(tagLocations(s).code).toBe(s);
    expect(tagLocations("wash.color('#f00 #0f0')").code).toBe("wash.color(m('#f00 #0f0', 11))");
  });
});
