/**
 * Tagging a scene's mini-notation with where it is written.
 *
 * `@strudel/mini` ships two ways to build a pattern from a string.
 * `mini('1 0 1 0')` throws away where the string was; `m('1 0 1 0', offset)`
 * tags every leaf with the character range it came from, which is what the
 * editor needs to outline the live token. Strudel gets the offsets from a
 * full parse of the document. This has no parser: it only has to find the
 * calls and measure the strings.
 *
 * The rewrite is textual and length-preserving in the places it does not
 * touch (only the argument list of a matched call grows), and the offsets it
 * writes are into the ORIGINAL document, which is what the decorations are
 * placed against.
 *
 * Anything it is not sure about is left alone: a call whose argument is not a
 * plain quoted literal, a string carrying an escape or an interpolation, a call
 * inside a comment or inside another string. A missed call costs an
 * outline. A wrong rewrite costs the scene, and this runs on the path that
 * guarantees a mistyped paren leaves the rig as it was.
 */

import { chainedLight, lightNames } from './declared-lights.js';
import { stripNonCode } from './source-scan.js';
// The module on its own: the package index reads `window` at import time.
import { PATTERN_VIZ_METHOD_NAMES } from '@gobo/core/pattern-viz';
import { quotedReceivers } from '@gobo/core/looks';

/** What a rewrite produced, or the original when nothing was touched. */
export interface Rewritten {
  code: string;
  /** How many calls were given locations. Zero means nothing changed. */
  tagged: number;
}

/**
 * The offset of the first character of each line, for turning the stripped
 * line/column view back into a document offset.
 */
function lineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

/** A call we are willing to rewrite, and where its string argument sits. */
interface Call {
  /** Offset of the first character of the callee name. */
  nameStart: number;
  /** Offset of the `(` that opens the call. */
  open: number;
  /** Offset of the opening quote of the argument. */
  quote: number;
  /** Offset of the closing quote. */
  close: number;
  /** Offset just past the closing paren. */
  end: number;
}

/**
 * The quote that closes the literal opened at `quote`, or -1 when it is not a
 * plain one: an escape, an interpolation, or a line that ends first.
 */
function closingQuote(source: string, quote: number): number {
  const q = source[quote];
  for (let i = quote + 1; i < source.length; i++) {
    const c = source[i];
    if (c === q) return i;
    if (c === '\\') return -1;
    if (c === '\n' && q !== '`') return -1;
    if (c === '$' && q === '`' && source[i + 1] === '{') return -1;
  }
  return -1;
}

/**
 * Find `mini('…')` calls in code.
 *
 * The search runs over stripped source, where comment bodies and string
 * contents are blanked character for character, so a `mini(` written inside a
 * comment or inside another string is not found and the offsets still line up
 * with the original. The string contents are then read back out of the
 * original at the same offsets, because the stripped copy has none.
 */
function findMiniCalls(source: string): Call[] {
  const stripped = stripNonCode(source).join('\n');
  const starts = lineStarts(source);
  const calls: Call[] = [];

  // A bare `mini(` or `m(`, not a property access: `x.mini(` is somebody
  // else's method and not ours to rewrite.
  const re = /(^|[^.\w$])(mini|m)\s*\(/g;
  for (const match of stripped.matchAll(re)) {
    const nameStart = (match.index ?? 0) + match[1].length;
    const open = (match.index ?? 0) + match[0].length - 1;
    // Read the argument out of the ORIGINAL, where the string still has its
    // contents. Whitespace between the paren and the quote is allowed.
    let i = open + 1;
    while (i < source.length && (source[i] === ' ' || source[i] === '\t')) i++;
    const q = source[i];
    if (q !== "'" && q !== '"' && q !== '`') continue;   // not a plain literal
    const quote = i;
    const closed = closingQuote(source, quote);
    if (closed === -1) continue;
    // Only a single-argument call. A second argument means someone is already
    // passing an offset, or doing something this does not understand.
    let j = closed + 1;
    while (j < source.length && (source[j] === ' ' || source[j] === '\t')) j++;
    if (source[j] !== ')') continue;
    calls.push({ nameStart, open, quote, close: closed, end: j + 1 });
  }
  // `starts` is only needed to prove the two views share offsets; the stripped
  // copy is the same length by construction, so the offsets are already right.
  void starts;
  return calls;
}

/**
 * Rewrite every mini call so its leaves carry document offsets.
 *
 * `mini('1 0')` becomes `m('1 0', N)`. The rename matters: mini() has no
 * offset parameter (m() takes one), so a second argument to mini() would be
 * silently ignored and nothing would ever light up.
 *
 * N is the offset of the OPENING QUOTE, because @strudel/mini re-adds the
 * quote itself before parsing and counts from there. Passing the offset of the
 * first character inside the string would put every outline one column left.
 *
 * Applied back to front so each splice leaves the offsets of the ones before
 * it untouched.
 */
export function tagMiniLocations(source: string): Rewritten {
  return applyEdits(source, miniEdits(source));
}

/** One rewrite: replace [from, to) with `text`. Offsets are into the ORIGINAL. */
interface Edit {
  from: number;
  to: number;
  text: string;
}

/**
 * Apply rewrites back to front.
 *
 * Back to front so each splice leaves the offsets of the ones before it
 * untouched, which is what lets every offset written into the code refer to
 * the original document. Both kinds of tag depend on that, and it is why they
 * are applied together in one pass rather than one after the other: a second
 * pass over already-rewritten text would measure the wrong positions.
 */
function applyEdits(source: string, edits: Edit[]): Rewritten {
  if (edits.length === 0) return { code: source, tagged: 0 };
  const ordered = [...edits].sort((a, b) => a.from - b.from);
  let out = source;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const e = ordered[i];
    out = out.slice(0, e.from) + e.text + out.slice(e.to);
  }
  return { code: out, tagged: ordered.length };
}

/** `mini('…')` becomes `m('…', offsetOfTheQuote)`. */
function miniEdits(source: string): Edit[] {
  let calls: Call[];
  try {
    calls = findMiniCalls(source);
  } catch {
    // The stripper walks user text. If it ever throws, the scene runs without
    // outlines.
    return [];
  }
  return calls.map((c) => ({
    from: c.nameStart,
    to: c.end,
    text: `m(${source.slice(c.quote, c.close + 1)}, ${c.quote})`,
  }));
}

/**
 * Setters whose one argument is a level or a colour, where a quoted string is
 * mini-notation (string-patterns.ts in core). Only these: a method that takes
 * a plain name, .viz('strip') or .slots('color'), must be handed its string
 * untouched, so these are lists of what is known to take a pattern rather than
 * a guess at what does not.
 */
const PATTERN_SETTERS = [
  'dim', 'red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'color', 'mono', 'strobe',
  'pan', 'tilt', 'zoom', 'focus', 'speed', 'direction', 'struct', 'mask', 'velocity', 'gain',
  'across', 'each', 'fill',
];

/** Chain methods that take a pattern wherever they take a number. */
const PATTERN_METHODS = [
  'fast', 'slow', 'early', 'late', 'add', 'sub', 'mul', 'div', 'range', 'segment', 'ply', 'euclid',
  'euclidRot', 'when',
];

/** Methods that choose between the patterns in a list, or in an object of them. */
const CHOOSERS = [
  'pick', 'pickmod', 'pickOut', 'pickmodOut', 'pickRestart', 'pickmodRestart', 'pickReset', 'pickmodReset',
  'pickSqueeze', 'pickmodSqueeze', 'inhabit', 'inhabitmod', 'squeeze',
];

/** Free functions whose string arguments are patterns. */
const PATTERN_FUNCTIONS = [
  'stack', 'cat', 'seq', 'sequence', 'fastcat', 'slowcat', 'arrange', 'xfade', 'polymeter', 'pm', 'polyrhythm', 'pr',
  'smooth', 'stackLeft', 'stackRight', 'stackCenter', 'stackCentre', 'stackRepeat',
  'ch', 'uni', 'dim', 'rgb', 'hue', 'fast', 'slow', 'early', 'late', 'mul', 'add', 'sub', 'struct',
];

const PATTERN_CALLS = new RegExp(
  `\\.(?<setter>${PATTERN_SETTERS.join('|')})\\s*\\(`
  + `|\\.(?<method>${[...PATTERN_METHODS, ...CHOOSERS].join('|')})\\s*\\(`
  + `|\\b(?<fn>${PATTERN_FUNCTIONS.join('|')})\\s*\\(`,
  'g',
);

/** A quoted string that is a whole argument, or a whole entry of a list in one. */
interface StringArg {
  quote: number;
  close: number;
  /** Nothing else is in the call. */
  only: boolean;
}

/**
 * The strings handed straight to the call that opens at `open`.
 *
 * Lists and objects are looked into, for `arrange([2, '1 0'])` and
 * `.pick({ a: '1 0' })`. Anything inside a nested call belongs to that call.
 * `stripped` is stripNonCode() output, so a bracket in a comment or a string
 * is not there to be counted.
 */
function stringArgs(source: string, stripped: string, open: number): StringArg[] {
  const found: StringArg[] = [];
  const stack = ['('];
  /** Whether a string here would be a whole argument, not part of one. */
  let fresh = true;
  let commas = 0;
  let i = open + 1;
  for (; i < stripped.length && stack.length > 0; i++) {
    const c = stripped[i];
    const inside = stack[stack.length - 1];
    if (/\s/.test(c)) continue;
    if (c === "'" || c === '"' || c === '`') {
      const close = closingQuote(source, i);
      // An escape or an interpolation. The rest of the call cannot be measured
      // from here, so what was found before it stands.
      if (close === -1) return found.map((f) => ({ ...f, only: false }));
      const ends = /^\s*[,)\]}]/.test(stripped.slice(close + 1));
      if (fresh && ends && !stack.slice(1).includes('(')) found.push({ quote: i, close, only: false });
      i = close;
      fresh = false;
    } else if (c === '(' || c === '[' || c === '{') {
      stack.push(c);
      fresh = c === '[';
    } else if (c === ')' || c === ']' || c === '}') {
      stack.pop();
      fresh = false;
    } else if (c === ',') {
      if (stack.length === 1) commas++;
      fresh = inside !== '{';
    } else {
      fresh = c === ':' && inside === '{';
    }
  }
  const whole = found.length === 1 && commas === 0
    && stripped.slice(open + 1, found[0].quote).trim() === ''
    && stripped.slice(found[0].close + 1, i - 1).trim() === '';
  return found.map((f) => ({ ...f, only: whole }));
}

/** Whether what ends here is a pattern .add() belongs to: a chain, a quoted
 *  rhythm or a waveform. A name could hold a Set. */
function takesPatternAdd(before: string): boolean {
  if (/\bnew\s+[\w$.]+\s*(\([^()]*\))?\s*$/.test(before)) return false;
  return /[)'"`]\s*$/.test(before)
    || /\b(sine|cosine|saw|isaw|tri|square|rand|perlin|irand|time|signal)2?\s*$/.test(before);
}

/** Whether what ends here is a strip or its pixels, and not a list. */
function takesColourFill(before: string, lights: ReadonlySet<string>): boolean {
  before = chainedLight(before);
  if (/\.pixels\s*$/.test(before) || /\b(rgbStrip|rgbwStrip|monoStrip|group|screen)\s*\([^()]*\)\s*$/.test(before)) return true;
  const name = /(?:^|[^.\w$])([A-Za-z_$][\w$]*)\s*$/.exec(before);
  return name !== null && lights.has(name[1]);
}

/**
 * `wash.dim('1 - 1 -')` becomes `wash.dim(m('1 - 1 -', offsetOfTheQuote))`, so
 * a bare string gets the same live outline as mini('…'), and so do the strings
 * in stack('1 0', '0 1'), sine.fast('<1 2>') and '<0 1>'.pick(['1 0', '0 1']).
 */
function patternStringEdits(source: string): Edit[] {
  let stripped: string;
  try {
    stripped = stripNonCode(source).join('\n');
  } catch {
    return [];
  }
  const ownNames = new Set(
    [...stripped.matchAll(/\b(?:function\s*\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]),
  );
  const lights = lightNames(source);
  const edits: Edit[] = [];
  for (const match of stripped.matchAll(PATTERN_CALLS)) {
    const at = match.index ?? 0;
    // thing.stack('…') is somebody else's method.
    const { fn, method, setter } = match.groups ?? {};
    if (fn !== undefined && /[.$]/.test(stripped[at - 1] ?? '')) continue;
    // So is one the scene wrote under the same name.
    if (fn !== undefined && ownNames.has(fn)) continue;
    // JavaScript has an add() and a fill() of its own, which keep what they are
    // given, and nothing would fail: the scene would run and be wrong.
    const before = stripped.slice(Math.max(0, at - 160), at);
    if (method === 'add' && !takesPatternAdd(before)) continue;
    if (setter === 'fill' && !takesColourFill(before, lights)) continue;
    const open = at + match[0].length - 1;
    for (const arg of stringArgs(source, stripped, open)) {
      // With anything beside the string, a setter means something else.
      if (setter !== undefined && !arg.only) continue;
      const literal = source.slice(arg.quote, arg.close + 1);
      const body = literal.slice(1, -1);
      // A quoted number is that raw value ('128' is 128 of 255), not a step of
      // a pattern, and a slash that is not a speed ('red/blue', a wheel slot)
      // would not parse: both are left for the engine to read as written.
      if (/^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(body) || /\/(?!\s*[\d.<[])/.test(body) || /^\s*(#[\da-f]+\s*$|(rgb|hsl)a?\s*\()/i.test(body)) continue;
      edits.push({ from: arg.quote, to: arg.close + 1, text: `m(${literal}, ${arg.quote})` });
    }
  }
  return edits;
}

/**
 * `slider(0.5, …)` becomes `slider.at(offsetOfTheName)(0.5, …)`: Strudel's
 * unnamed slider, stamped with where it is written, so its handle lands on
 * this call and no other. A named slider, slider('level'), is left alone.
 */
function sliderEdits(source: string): Edit[] {
  let stripped: string;
  try {
    stripped = stripNonCode(source).join('\n');
  } catch {
    return [];
  }
  const edits: Edit[] = [];
  for (const match of stripped.matchAll(/(^|[^.\w$])slider\s*\(\s*(?=[-\d.])/g)) {
    const nameStart = (match.index ?? 0) + match[1].length;
    const open = stripped.indexOf('(', nameStart);
    edits.push({ from: nameStart, to: open + 1, text: `slider.at(${nameStart}, ${edits.length})(` });
  }
  return edits;
}

/**
 * `'1 0'.fast(2)` becomes `m('1 0', offsetOfTheQuote).fast(2)`: Strudel's chain
 * on a quoted pattern, outlined live like any other. The editor does not know
 * the engine's method list, so anything a string itself lacks counts; the
 * engine makes the same rewrite with its own list for code run without it.
 */
function receiverEdits(source: string): Edit[] {
  try {
    return quotedReceivers(source, () => true).map(({ from, to }) => ({
      from,
      to,
      text: `m(${source.slice(from, to)}, ${from})`,
    }));
  } catch {
    return [];
  }
}

/** The pattern-level viz methods, which take no arguments of their own. */
const PATTERN_VIZ = new RegExp(`\\.(${PATTERN_VIZ_METHOD_NAMES.join('|')})\\s*\\(\\s*\\)`, 'g');

/** The picture of a whole light, which takes the names of what to draw. */
const LIGHT_VIZ = /\.viz\s*\(/g;

/**
 * `.glow()` becomes `.glow(offsetOfTheDot)`, and `.viz('meter')` becomes
 * `.viz(offsetOfTheDot, 'meter')`.
 *
 * These have no name to be matched on the way slider() and pick() do, so the
 * offset is the only thing that can tie a registration to the line it was
 * written on. Without it the UI pairs them by counting, and a call inside a
 * look that did not run shifts every later widget onto the wrong line.
 *
 * A pattern viz is rewritten only with an EMPTY argument list. Those methods
 * take no arguments, so anything inside the parens is something this does not
 * understand, and a call left alone falls back to counting.
 */
function vizEdits(source: string): Edit[] {
  let stripped: string;
  try {
    stripped = stripNonCode(source).join('\n');
  } catch {
    return [];
  }
  const edits: Edit[] = [];
  for (const match of stripped.matchAll(PATTERN_VIZ)) {
    const dot = match.index ?? 0;
    edits.push({
      from: dot,
      to: dot + match[0].length,
      text: `.${match[1]}(${dot})`,
    });
  }
  for (const match of stripped.matchAll(LIGHT_VIZ)) {
    const dot = match.index ?? 0;
    // A trailing comma is allowed in a call, so .viz() needs no case of its own.
    edits.push({ from: dot, to: dot + match[0].length, text: `.viz(${dot}, ` });
  }
  return edits;
}

/**
 * Give a scene every location tag the editor can use, in one pass.
 *
 * One pass because both kinds of offset are into the original document, and a
 * rewrite moves everything after it: tagging mini calls and then scanning the
 * result for viz calls would measure the viz offsets against text that has
 * already shifted.
 */
export function tagLocations(source: string): Rewritten {
  return applyEdits(source, [...miniEdits(source), ...patternStringEdits(source), ...sliderEdits(source), ...receiverEdits(source), ...vizEdits(source)]);
}
