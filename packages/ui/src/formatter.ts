/**
 * Code formatter: Prettier, loaded on demand.
 *
 * Prettier's standalone browser build is ~1 MB of JS (core, parser and
 * plugins). In the initial bundle it would slow first paint for a feature
 * most sessions don't use, so it is lazy-imported the first time the user
 * hits Ctrl+Shift+F and cached after that.
 *
 * Format options are baked in; there is no per-scene Prettier config. The
 * defaults match the codebase's own style (2-space indent, single quotes,
 * 80 columns) so a formatted sample scene looks like the rest of the
 * project.
 */

import type { ChangeSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { stripNonCode } from './source-scan.js';

/** Minimal type for Prettier v3's format() to avoid importing its
 *  types eagerly. */
interface PrettierLike {
  format(code: string, options: Record<string, unknown>): Promise<string>;
}

let _cached: { prettier: PrettierLike; plugins: unknown[] } | null = null;

async function loadPrettier(): Promise<{ prettier: PrettierLike; plugins: unknown[] }> {
  if (_cached) return _cached;
  // The babel parser handles the superset of ES2020+ we run in the eval
  // sandbox. estree is the shared printer plugin the JS parsers depend on.
  // Dynamic imports so the bundler code-splits these out of the main chunk.
  const [prettierMod, babelMod, estreeMod] = await Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/estree'),
  ]);
  // Vite wraps CJS-ish modules, so exports can land on .default or on the
  // root. Try both.
  const prettier = (prettierMod.default ?? prettierMod) as unknown as PrettierLike;
  const babel = (babelMod.default ?? babelMod) as unknown;
  const estree = (estreeMod.default ?? estreeMod) as unknown;
  _cached = { prettier, plugins: [babel, estree] };
  return _cached;
}

/**
 * Format a chunk of gobo code. Resolves to the formatted string, or
 * rejects with the parser's error. Callers should catch it and surface the
 * message in the UI; for syntax errors Prettier throws "unexpected token
 * at line N".
 */
export async function formatGoboCode(src: string): Promise<string> {
  const { prettier, plugins } = await loadPrettier();
  const { code, words } = hideLabelledDeclarations(src);
  const formatted = await prettier.format(code, {
    parser: 'babel',
    plugins,
    tabWidth: 2,
    useTabs: false,
    singleQuote: true,
    semi: false,
    printWidth: 80,
    trailingComma: 'all',
    arrowParens: 'always',
  });
  return restoreLabelledDeclarations(formatted, words);
}

/** `_$: const x`: a label straight before a declaration, at the start of a line. */
const LABELLED_DECLARATION = /^([ \t]*[A-Za-z_$][\w$]*[ \t]*:\s*)(const|let|var)\b/gm;

/**
 * Write every labelled declaration as a `var`, and say what each one was.
 *
 * gobo runs `_$: const x = 1`, a muted line, and JavaScript allows only `var`
 * after a label, so the parser refuses the scene. Formatting keeps the order
 * of statements, which is what lets the words be put back by counting.
 */
function hideLabelledDeclarations(src: string): { code: string; words: string[] } {
  const words: string[] = [];
  let code = '';
  let last = 0;
  for (const m of stripNonCode(src).join('\n').matchAll(LABELLED_DECLARATION)) {
    const at = (m.index ?? 0) + m[1].length;
    words.push(m[2]);
    code += `${src.slice(last, at)}var`;
    last = at + m[2].length;
  }
  return { code: code + src.slice(last), words };
}

function restoreLabelledDeclarations(src: string, words: readonly string[]): string {
  if (words.length === 0) return src;
  let out = '';
  let last = 0;
  let n = 0;
  for (const m of stripNonCode(src).join('\n').matchAll(LABELLED_DECLARATION)) {
    const at = (m.index ?? 0) + m[1].length;
    out += src.slice(last, at) + (words[n++] ?? m[2]);
    last = at + m[2].length;
  }
  return out + src.slice(last);
}

/** Past this many differences the texts are treated as unrelated. */
const MAX_DIFFERENCES = 3000;

/**
 * The edits that turn `before` into `after`, word by word.
 *
 * Replacing the whole document would move the cursor and drop every widget,
 * fold and outline on it, and mark every line as not running. Formatting
 * mostly moves space around, so most of the text is untouched by these.
 */
export function formatChanges(before: string, after: string): ChangeSpec[] {
  const split = (s: string): string[] => s.match(/[\w$]+|\s+|[^\w$\s]/g) ?? [];
  const a = split(before);
  const b = split(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;

  // Myers' shortest edit: `reach` holds, for each diagonal, how far into `a`
  // the best path with d edits gets. Kept per d so the path can be read back.
  const history: Int32Array[] = [];
  let reach = new Int32Array(3);
  let found = -1;
  for (let d = 0; d <= Math.min(n + m, MAX_DIFFERENCES) && found < 0; d++) {
    const next = new Int32Array(2 * d + 3);
    for (let k = -d; k <= d; k += 2) {
      // `reach` is offset by d, the size it had one round earlier.
      const down = k === -d || (k !== d && reach[k - 1 + d] < reach[k + 1 + d]);
      let x = d === 0 ? 0 : down ? reach[k + 1 + d] : reach[k - 1 + d] + 1;
      let y = x - k;
      while (x < n && y < m && a[head + x] === b[head + y]) { x++; y++; }
      next[k + d + 1] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
    history.push(next);
    reach = next;
  }

  /** Whether each word is kept, in either text. */
  const keptA = new Uint8Array(a.length).fill(1);
  const keptB = new Uint8Array(b.length).fill(1);
  if (found < 0) {
    keptA.fill(0, head, head + n);
    keptB.fill(0, head, head + m);
  }
  for (let d = found, x = n, y = m; d > 0; d--) {
    const prev = history[d - 1];
    const k = x - y;
    const down = k === -d || (k !== d && prev[k - 1 + d] < prev[k + 1 + d]);
    const fromX = down ? prev[k + 1 + d] : prev[k - 1 + d];
    const fromK = down ? k + 1 : k - 1;
    if (down) keptB[head + fromX - fromK] = 0;
    else keptA[head + fromX] = 0;
    x = fromX;
    y = fromX - fromK;
  }

  const changes: ChangeSpec[] = [];
  for (let i = 0, j = 0, pos = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && keptA[i] && keptB[j]) {
      pos += a[i].length;
      i++;
      j++;
      continue;
    }
    const from = pos;
    let insert = '';
    while (i < a.length && !keptA[i]) pos += a[i++].length;
    while (j < b.length && !keptB[j]) insert += b[j++];
    changes.push({ from, to: pos, insert });
  }
  return changes;
}

/**
 * Format what is in the editor.
 *
 * Formatting takes a moment, and the first use downloads the formatter, so the
 * text can change while it works. A result for the older text is dropped, not
 * written over what was typed. The newer text is then formatted, unless `once`
 * is set: a run started from the text as it was, and is waiting.
 *
 * Rejects with the parser's error when the scene does not parse.
 */
export async function formatEditor(view: EditorView, opts: { once?: boolean } = {}): Promise<'formatted' | 'unchanged' | 'changed'> {
  for (;;) {
    const doc = view.state.doc;
    const src = doc.toString();
    const formatted = await formatGoboCode(src);
    if (!view.state.doc.eq(doc)) {
      if (opts.once) return 'changed';
      continue;
    }
    if (formatted === src) return 'unchanged';
    view.dispatch({ changes: formatChanges(src, formatted) });
    return 'formatted';
  }
}
