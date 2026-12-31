/**
 * Looks and mutes, written the way Strudel writes its blocks.
 *
 * A look is a state of the rig with a name: the verse is blue, the chorus is
 * red, and cue() switches between them. A look is a labelled block, the way
 * Strudel names one (`name:`), so a scene needs no function syntax, which says
 * nothing about light. An underscore mutes, also as in Strudel (`_name:` or
 * `name_:`):
 *
 *   verse: {                 a look called verse, run when cue() picks it
 *     wash.color(blue)
 *   }
 *   _chorus: { … }           muted: kept in view, not run
 *   _$: wash.red(sine)       one line muted, Strudel's own spelling
 *   cue(verse, chorus)
 *
 * This is a rewrite of the source just before it is compiled. A top-level
 * labelled block becomes a named function, and a muted label becomes
 * `if (0)`, so everything after it is ordinary JavaScript and the engine is
 * untouched. Nothing is added across lines, so the line numbers an error
 * names are the lines on screen.
 *
 * Looks are the labelled blocks at the top level of the scene. Mutes count
 * there and on the lines directly inside a look. Anywhere else, in a call or a
 * literal or a nested block, `name:` is someone else's syntax (an object key, a
 * nested label) and is left alone, as is anything inside a string or a comment.
 *
 * `S$:` is Strudel's solo: while a line carries it, the other labelled lines
 * beside it do not run.
 */

// JavaScript's own identifier classes, so a look can be called café.
const IDENT_START = /[\p{ID_Start}$_]/u;
const IDENT = /[\p{ID_Continue}$]/u;
/** An identifier at the start of a string. */
const NAME = /^[\p{ID_Start}$_][\p{ID_Continue}$]*/u;

/** Words JavaScript keeps for itself, which a look cannot be named after. */
const RESERVED = new Set((
  'break case catch class const continue debugger default delete do else enum export extends false finally for '
  + 'function if implements import in instanceof interface let new null package private protected public return '
  + 'static super switch this throw true try typeof var void while with yield'
).split(' '));

/** A label that solos: Strudel's S$, or S_name on a line. */
function isSoloLabel(name: string, block: boolean): boolean {
  // Strudel solos any label that starts with S, which catches Snare: and
  // Strobe: by accident.
  return name === 'S$' || (!block && /^S_./.test(name) && !isMuteLabel(name));
}

/** A label that mutes: Strudel's _name and name_. */
export function isMuteLabel(name: string): boolean {
  return name.length > 1 && (name.startsWith('_') || name.endsWith('_'));
}

/**
 * Positions in `code` that begin a top-level statement, found by walking it
 * once with enough knowledge of strings, comments and brackets not to be
 * fooled by them.
 */
/** Characters that, ending a line, say the statement carries on below. */
const CONTINUES = '?:=,+-*/%&|^!<>~(.[';

function topLevelStarts(code: string): number[] {
  const starts: number[] = [];
  let depth = 0;
  let atStart = true;
  /** The last character of code seen, for telling a new line from a carried one. */
  let last = '';
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (c === ';') {
      if (depth === 0) atStart = true;
      last = c;
      i++;
      continue;
    }
    if (c === '\n') {
      // A line that ends on an operator carries on: `big ?\n  small : {…}` is
      // one ternary, not a label on the second line. x++ and x-- still end.
      const carried = CONTINUES.includes(last) && !(code.slice(0, i).trimEnd().endsWith('++') || code.slice(0, i).trimEnd().endsWith('--'));
      if (depth === 0 && !carried) atStart = true;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (atStart && depth === 0) starts.push(i);
    atStart = false;
    if (c === '"' || c === "'" || c === '`') {
      i = skipString(code, i);
      last = c;
      continue;
    }
    if (c === '/' && opensRegex(code, i)) {
      i = skipRegex(code, i);
      last = 'x';
      continue;
    }
    last = c;
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && c === '}') atStart = true;
    }
    i++;
  }
  return starts;
}

/** The index just past the string literal that opens at `i`. */
export function skipString(code: string, i: number): number {
  const quote = code[i];
  let j = i + 1;
  let nest = 0;
  while (j < code.length) {
    const c = code[j];
    if (c === '\\') {
      j += 2;
      continue;
    }
    if (quote === '`') {
      if (c === '$' && code[j + 1] === '{') {
        nest++;
        j += 2;
        continue;
      }
      if (c === '}' && nest > 0) {
        nest--;
        j++;
        continue;
      }
    }
    if (c === quote && nest === 0) return j + 1;
    if (c === '\n' && quote !== '`') return j;
    j++;
  }
  return j;
}

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await']);

/**
 * Whether a `/` at `i` opens a regular expression rather than dividing: it
 * does where a value is expected, after an operator, an opening bracket, a
 * comma, the start of the scene or a word like return.
 */
export function opensRegex(code: string, i: number): boolean {
  let j = i - 1;
  while (j >= 0 && /\s/.test(code[j])) j--;
  if (j < 0) return true;
  const c = code[j];
  if ('(,=:[!&|?{};+-*%<>~^'.includes(c)) return true;
  if (!IDENT.test(c)) return false;
  let k = j;
  while (k >= 0 && IDENT.test(code[k])) k--;
  return REGEX_AFTER_WORD.has(code.slice(k + 1, j + 1));
}

/** The index just past the regular expression that opens at `i`. */
function skipRegex(code: string, i: number): number {
  let j = i + 1;
  let inClass = false;
  while (j < code.length) {
    const c = code[j];
    if (c === '\\') {
      j += 2;
      continue;
    }
    if (c === '\n') return j;
    if (inClass) {
      if (c === ']') inClass = false;
    } else if (c === '[') inClass = true;
    else if (c === '/') {
      j++;
      while (j < code.length && IDENT.test(code[j])) j++;
      return j;
    }
    j++;
  }
  return j;
}

/** `code` with strings and comments blanked to spaces, the same length. */
function codeOnly(code: string): string {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1];
    let end = i;
    if (c === '/' && next === '/') {
      end = code.indexOf('\n', i);
      if (end === -1) end = code.length;
    } else if (c === '/' && next === '*') {
      const close = code.indexOf('*/', i + 2);
      end = close === -1 ? code.length : close + 2;
    } else if (c === '"' || c === "'" || c === '`') {
      end = skipString(code, i);
    } else {
      out += c;
      i++;
      continue;
    }
    out += code.slice(i, end).replace(/[^\n]/g, ' ');
    i = end;
  }
  return out;
}

/** The index of the `}` that closes the `{` at `open`, or -1. */
function matchingBrace(code: string, open: number): number {
  let depth = 0;
  let i = open;
  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? code.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      i = skipString(code, i);
      continue;
    }
    if (c === '/' && opensRegex(code, i)) {
      i = skipRegex(code, i);
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/** Skip spaces and comments on the same statement, returning the next index. */
export function skipGap(code: string, i: number): number {
  for (;;) {
    while (i < code.length && /\s/.test(code[i])) i++;
    if (code.startsWith('//', i)) {
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }
    if (code.startsWith('/*', i)) {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? code.length : end + 2;
      continue;
    }
    return i;
  }
}

export interface LookRewrite {
  code: string;
  /** The looks the scene declared, in order. */
  looks: string[];
  /** Where each look's name is written, for the editor to mark. */
  labels: Array<{ name: string; from: number; to: number }>;
  /** What each mute covers, label to end of block or line, for the editor to dim. */
  muted: Array<{ from: number; to: number }>;
  /** The looks that are muted (_chorus: { … }), by the name cue() knows them by. */
  mutedLooks: string[];
  /** Where each soloed line (S$:) starts. */
  solo: number[];
}

/** A labelled statement: where its name and its body are. */
interface Label {
  name: string;
  from: number;
  /** Just past the name. */
  end: number;
  colon: number;
  /** Where the statement it labels starts. */
  body: number;
  /** Whether that statement is a block. */
  block: boolean;
}

/** The label that starts at `start`, or null when the statement has none. */
function labelAt(code: string, start: number): Label | null {
  if (!IDENT_START.test(code[start] ?? '')) return null;
  let end = start + 1;
  while (end < code.length && IDENT.test(code[end])) end++;
  const colon = skipGap(code, end);
  // A label is `name:` and not `name::` or `name :=`; the colon is all.
  if (code[colon] !== ':' || code[colon + 1] === ':') return null;
  const body = skipGap(code, colon + 1);
  return { name: code.slice(start, end), from: start, end, colon, body, block: code[body] === '{' };
}

/** The name a declaration statement at `at` gives, or null. */
function declaredAt(code: string, at: number): string | null {
  const m = /^(?:const|let|var|class|(?:async\s+)?function\s*\*?)\s+/.exec(code.slice(at, at + 40));
  return m ? NAME.exec(code.slice(at + m[0].length, at + m[0].length + 80))?.[0] ?? null : null;
}

/** The statements directly inside [from, to), as offsets into `code`. */
function statementsIn(code: string, from: number, to: number): number[] {
  return topLevelStarts(code.slice(from, to)).map((at) => at + from);
}

/** Whether a label names a look: a block, and a name a person would give one. */
function isLookLabel(label: Label): boolean {
  return label.block && !label.name.startsWith('$') && !isMuteLabel(label.name) && !isSoloLabel(label.name, true);
}

/** Rewrite top-level labelled blocks into looks, and muted labels into if (0). */
export function rewriteLooks(code: string): LookRewrite {
  type Edit = { from: number; to: number; text: string };
  const edits: Edit[] = [];
  const looks: string[] = [];
  const labels: LookRewrite['labels'] = [];
  const muted: LookRewrite['muted'] = [];
  const mutedLooks: string[] = [];
  const solo: number[] = [];

  /** One level of the scene: its top, or the inside of a look. */
  const level = (from: number, to: number, top: boolean, outer: ReadonlySet<string>): void => {
    const starts = statementsIn(code, from, to);
    const found = starts.map((at) => labelAt(code, at)).filter((l) => l !== null);
    // What this level declares and runs, which a muted line of the same name
    // must not declare again: the old look kept muted beside the new one.
    const live = new Set(outer);
    for (const at of starts) {
      const name = declaredAt(code, at);
      if (name !== null) live.add(name);
    }
    if (top) for (const l of found) if (isLookLabel(l)) live.add(l.name);
    const soloed = found.filter((l) => isSoloLabel(l.name, l.block));
    solo.push(...soloed.map((l) => l.from));

    for (const label of found) {
      const { name, from: start, end, colon, body, block } = label;
      const isMuted = isMuteLabel(name)
        || (soloed.length > 0 && !soloed.includes(label) && (!block || name.startsWith('$')));
      if (isMuted) {
        // A muted look still has a name, so cue(verse, chorus) goes on working
        // with _chorus: muted: the name is declared, as nothing, and cue()
        // leaves it out. A muted line ($:, or a label on one statement) has no
        // look to declare.
        const bare = name.replace(/^_+|_+$/g, '');
        const names = top && block && NAME.exec(bare)?.[0] === bare && !bare.startsWith('$') && !RESERVED.has(bare)
          && !live.has(bare) && !mutedLooks.includes(bare);
        if (names) mutedLooks.push(bare);
        edits.push({ from: start, to: colon + 1, text: `${names ? `const ${bare} = null; ` : ''}if (0)` });
        // `if (0) const x = 1` is not JavaScript, but `if (0) var x = 1` is: the
        // muted line still names x, as nothing, and a later use of it goes on
        // parsing. When x is declared elsewhere the keyword goes instead.
        const decl = /^(const|let)\b/.exec(code.slice(body, body + 6));
        if (decl) {
          edits.push({ from: body, to: body + decl[1].length, text: live.has(declaredAt(code, body) ?? '') ? '' : 'var' });
        }
        const blockEnd = block ? matchingBrace(code, body) : -1;
        const lineEnd = code.indexOf('\n', body);
        muted.push({ from: start, to: blockEnd !== -1 ? blockEnd + 1 : lineEnd === -1 ? code.length : lineEnd });
        continue;
      }
      if (!top || !block) continue;
      const close = matchingBrace(code, body);
      if (close === -1) continue;
      level(body + 1, close, false, live);
      // `$: { … }` stays a plain JavaScript label.
      if (!isLookLabel(label)) continue;
      edits.push({ from: start, to: colon + 1, text: `const ${name} = function ${name}()` });
      edits.push({ from: close + 1, to: close + 1, text: ';' });
      // `break verse` leaves the block early, which in a function is return.
      const breakOut = new RegExp(`(?<![\\p{ID_Continue}$])break\\s+${name.replace(/\$/g, '\\$')}(?![\\p{ID_Continue}$])`, 'gu');
      for (const m of codeOnly(code.slice(body, close)).matchAll(breakOut)) {
        const at = body + (m.index ?? 0);
        edits.push({ from: at, to: at + m[0].length, text: 'return' });
      }
      looks.push(name);
      labels.push({ name, from: start, to: end });
    }
  };
  level(0, code.length, true, new Set());

  muted.sort((a, b) => a.from - b.from);
  if (edits.length === 0) return { code, looks, labels, muted, mutedLooks, solo };
  edits.sort((a, b) => b.from - a.from || b.to - a.to);
  let out = code;
  for (const e of edits) out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return { code: out, looks, labels, muted, mutedLooks, solo };
}

/** The 1-based line an offset is on. */
export function lineOf(code: string, at: number): number {
  return code.slice(0, at).split('\n').length;
}

/**
 * The looks of a scene in which none is ever run: nothing names one again
 * after its label. One look left out of cue() is ordinary; all of them left
 * out is a scene that comes up dark.
 */
export function unrunLooks(code: string, looks: readonly string[]): string[] {
  if (looks.length === 0) return [];
  const bare = codeOnly(code);
  const named = (name: string): boolean => {
    const uses = new RegExp(`(?<![\\p{ID_Continue}$.])${name.replace(/\$/g, '\\$')}(?![\\p{ID_Continue}$])`, 'gu');
    return [...bare.matchAll(uses)].length > 1;
  };
  return looks.some(named) ? [] : [...looks];
}

/**
 * What a syntax error in `code` is about, where this file can tell better than
 * the engine: a look named with one of JavaScript's words, a name declared
 * twice, or a bracket that is never closed. Null when there is nothing to add.
 */
export function explainSyntaxError(code: string, message: string): { line: number; message: string } | null {
  const top = statementsIn(code, 0, code.length);
  for (const at of top) {
    const label = labelAt(code, at);
    if (label?.block && RESERVED.has(label.name)) {
      return {
        line: lineOf(code, at),
        message: `${label.name} is a word JavaScript keeps for itself, so a look cannot have that name. Call it ${label.name}Look: { … }.`,
      };
    }
  }

  const twice = /^Identifier '([^']+)' has already been declared/.exec(message);
  if (twice) {
    const name = twice[1];
    const sites = (starts: number[]): number[] => starts.filter((at) => {
      const label = labelAt(code, at);
      return label ? label.name === name && isLookLabel(label) : declaredAt(code, at) === name;
    });
    let at = sites(top);
    // The same name may be used once in each of several looks, so a look counts
    // only when it holds both.
    if (at.length < 2) {
      for (const start of top) {
        const label = labelAt(code, start);
        const close = label?.block ? matchingBrace(code, label.body) : -1;
        if (!label || close === -1) continue;
        const inside = sites(statementsIn(code, label.body + 1, close));
        if (inside.length > 1) at = inside;
      }
    }
    if (at.length === 0) return null;
    const line = lineOf(code, at[at.length - 1]);
    if (at.length === 1) return { line, message };
    const first = lineOf(code, at[at.length - 2]);
    const looks = at.every((a) => labelAt(code, a) !== null);
    return {
      line,
      message: looks
        ? `there are two looks called ${name}, here and on line ${first}. Rename one, or mute it with an underscore: _${name}: { … }.`
        : `${name} is already declared on line ${first}. Give one of them another name.`,
    };
  }

  if (/^Unexpected /.test(message)) {
    const open = unclosedBracket(code);
    if (open === null) return null;
    const look = top.map((at) => labelAt(code, at)).find((l) => l?.body === open);
    return {
      line: lineOf(code, look ? look.from : open),
      message: look && isLookLabel(look)
        ? `the look ${look.name} opens with { here and is never closed. Add the } after its last line.`
        : `the ${code[open]} opened here is never closed.`,
    };
  }
  return null;
}

/** The bracket that is opened and never closed, or null when they pair up. */
function unclosedBracket(code: string): number | null {
  const open: number[] = [];
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) {
      i = skipGap(code, i);
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      i = skipString(code, i);
      continue;
    }
    if (c === '/' && opensRegex(code, i)) {
      i = skipRegex(code, i);
      continue;
    }
    if (c === '(' || c === '[' || c === '{') open.push(i);
    else if (c === ')' || c === ']' || c === '}') {
      const at = open.pop();
      // One too many, which is a different mistake.
      if (at === undefined) return null;
      if (code[at] !== { ')': '(', ']': '[', '}': '{' }[c]) return at;
    }
    i++;
  }
  return open.length > 0 ? open[open.length - 1] : null;
}

/**
 * String methods from the early web ('x'.sub() wraps it in <sub> tags) that
 * nobody calls today and Strudel uses for its own: '1'.sub(0.3) is subtraction.
 */
const HTML_STRING_METHODS = new Set([
  'sub', 'sup', 'anchor', 'big', 'blink', 'bold', 'fixed', 'fontcolor', 'fontsize', 'italics', 'link', 'small', 'strike',
]);

/** The ways Strudel combines two patterns, written after a method: .add.squeeze('0 .1'). */
const HOWS = new Set(['in', 'out', 'mix', 'squeeze', 'squeezeout', 'reset', 'restart', 'poly']);

/** The method called on what ends at `end`, comments between allowed, or null. */
function chainedMethod(code: string, end: number): string | null {
  const word = (at: number): [string, number] | null => {
    if (code[at] !== '.') return null;
    const from = skipGap(code, at + 1);
    const name = NAME.exec(code.slice(from, from + 80))?.[0];
    return name ? [name, skipGap(code, from + name.length)] : null;
  };
  const method = word(skipGap(code, end));
  if (method === null) return null;
  if (code[method[1]] === '(') return method[0];
  const how = word(method[1]);
  return how !== null && HOWS.has(how[0]) && code[how[1]] === '(' ? method[0] : null;
}

/** Whether a method called on text is meant for the pattern the text spells. */
function chainsPattern(name: string | null, isMethod: (name: string) => boolean): boolean {
  return name !== null && (!(name in String.prototype) || HTML_STRING_METHODS.has(name)) && isMethod(name);
}

/** The end of the brackets around [from, to), when they only group it: ('1 0'). */
function pastGrouping(code: string, from: number, to: number): number {
  let end = to;
  let left = from - 1;
  for (;;) {
    const close = skipGap(code, end);
    while (left >= 0 && /\s/.test(code[left])) left--;
    if (code[close] !== ')' || code[left] !== '(') return end;
    // An opening bracket after a value is a call, whose answer is not the text.
    let k = left - 1;
    while (k >= 0 && /\s/.test(code[k])) k--;
    if (k >= 0 && (/[)\]'"`]/.test(code[k]) || (IDENT.test(code[k]) && !opensRegex(code, left)))) return end;
    end = close + 1;
    left--;
  }
}

/**
 * Quoted strings that are the start of a chain: `'1 0'.fast(2)`.
 *
 * In Strudel a quoted string is mini-notation, so a chain can start on one.
 * JavaScript sees a string there, which has no .fast(), so these are found and
 * wrapped in mini() before a run. `isMethod` says which names count: a pattern
 * method, and never one a string already has (`'a b'.split(' ')` is left
 * alone). Returns where each string literal sits, quotes included.
 *
 * A template with a `${}` in it is left out unless `templates` asks for it,
 * because its text is not known until it runs.
 */
export function quotedReceivers(
  code: string,
  isMethod: (name: string) => boolean,
  templates = false,
): Array<{ from: number; to: number }> {
  const found: Array<{ from: number; to: number }> = [];
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (c === '/' && opensRegex(code, i)) {
      i = skipRegex(code, i);
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const end = skipString(code, i);
      const plain = c !== '`' || templates || !code.slice(i, end).includes('${');
      if (plain && code[end - 1] === c && end - i >= 2
        && chainsPattern(chainedMethod(code, pastGrouping(code, i, end)), isMethod)) {
        found.push({ from: i, to: end });
      }
      i = end;
      continue;
    }
    i++;
  }
  return found;
}

/** Whether the code calls any of these functions, comments and strings aside. */
export function callsAny(code: string, names: ReadonlySet<string>): boolean {
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++;
    } else if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? code.length : end + 2;
    } else if (c === '/' && opensRegex(code, i)) {
      i = skipRegex(code, i);
    } else if (c === '"' || c === "'" || c === '`') {
      i = skipString(code, i);
    } else if (/[\w$]/.test(c)) {
      const word = /^[\w$]+/.exec(code.slice(i, i + 64))![0];
      if (names.has(word) && code[i - 1] !== '.' && /^\s*\(/.test(code.slice(i + word.length))) return true;
      i += word.length;
    } else {
      i++;
    }
  }
  return false;
}

/**
 * Names that hold text and start a chain: `const kick = '1 - - -'` and then
 * `kick.fast(2)`, or `beats[1].fast(2)` with a list of them.
 *
 * In Strudel a quoted string is a pattern wherever it is written, so a rhythm
 * can be named and reused. Returns where each name sits, index included. Only
 * the declaration is read, so by the time the line runs the name may hold
 * something else, and whoever wraps it must let that through.
 */
export function namedReceivers(code: string, isMethod: (name: string) => boolean): Array<{ from: number; to: number }> {
  const bare = codeOnly(code);
  const text = new Set<string>();
  const lists = new Set<string>();
  for (const m of bare.matchAll(/(?<![\p{ID_Continue}$.])(?:const|let|var)(?=\s)/gu)) {
    let at = skipGap(code, (m.index ?? 0) + m[0].length);
    for (;;) {
      const name = NAME.exec(code.slice(at, at + 80))?.[0];
      if (!name) break;
      const eq = skipGap(code, at + name.length);
      if (code[eq] !== '=') break;
      const value = skipGap(code, eq + 1);
      if (code[value] === '[' && /['"`]/.test(code[skipGap(code, value + 1)] ?? '')) lists.add(name);
      if (!/['"`]/.test(code[value] ?? '')) break;
      text.add(name);
      const after = skipGap(code, skipString(code, value));
      if (code[after] !== ',') break;
      at = skipGap(code, after + 1);
    }
  }
  const found: Array<{ from: number; to: number }> = [];
  if (text.size + lists.size === 0) return found;
  for (const m of bare.matchAll(/(?<![\p{ID_Continue}$.])[\p{ID_Start}$_][\p{ID_Continue}$]*/gu)) {
    const from = m.index ?? 0;
    let to = from + m[0].length;
    if (from < (found[found.length - 1]?.to ?? 0)) continue;
    if (!text.has(m[0])) {
      if (!lists.has(m[0]) || bare[to] !== '[') continue;
      let depth = 0;
      do {
        if (bare[to] === '[') depth++;
        else if (bare[to] === ']') depth--;
        to++;
      } while (depth > 0 && to < bare.length);
    }
    if (chainsPattern(chainedMethod(code, to), isMethod)) found.push({ from, to });
  }
  return found;
}

/** Names that start a pattern and nothing else, as the head of a statement. */
// m( is how the editor hands over a quoted pattern it has tagged for its
// outlines, so it counts only as a call, never as a name a scene chose.
const PATTERN_HEADS = /^((sine|cosine|saw|isaw|square|tri|rand|perlin|irand|cat|seq|stack|sequence|fastcat|slowcat|mini)\b|m\s*\()/;

/**
 * Lines that make a pattern and hand it to nothing: `'1 0'.fast(2)` or
 * `sine.slow(4)` as a statement of its own. In Strudel a line like that
 * plays; here a pattern only reaches light through a light, so the line does
 * nothing, and a scene pasted from Strudel is dark with no error. Returned as
 * 1-based line numbers, for a warning. `skip` names method calls that do
 * something with a bare pattern (the inline pictures), which are left alone.
 */
export function danglingPatternLines(code: string, skip: readonly string[] = []): number[] {
  const { muted } = rewriteLooks(code);
  const lines: number[] = [];
  const level = (from: number, to: number, top: boolean): void => {
    for (const start of statementsIn(code, from, to)) {
      if (muted.some((m) => start >= m.from && start < m.to)) continue;
      // Strudel's $: "1 0", and the lines inside a look.
      const label = labelAt(code, start);
      if (label?.block) {
        const close = top ? matchingBrace(code, label.body) : -1;
        if (close !== -1) level(label.body + 1, close, false);
        continue;
      }
      const at = label ? label.body : start;
      const rest = code.slice(at, to);
      const quoted = /^['"`]/.test(rest);
      if (!quoted && !PATTERN_HEADS.test(rest)) continue;
      if (/^(['"])use strict\1/.test(rest)) continue;
      // The statement, as far as the end of its line and any chained lines
      // after it (a line that starts with a dot carries on).
      const end = rest.search(/\n(?!\s*\.)/);
      const statement = end === -1 ? rest : rest.slice(0, end);
      // `sine = …` would be an assignment (and an error of its own), and a
      // statement that is not a chain or a call is not a pattern being made.
      if (/^\w+\s*=[^=]/.test(statement)) continue;
      if (skip.some((name) => statement.includes(`.${name}(`))) continue;
      lines.push(lineOf(code, at));
    }
  };
  level(0, code.length, true);
  return lines;
}
