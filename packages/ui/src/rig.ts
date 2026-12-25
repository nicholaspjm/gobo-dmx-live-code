/**
 * My rig: the lights somebody owns, patched once.
 *
 * Every scene used to start by patching the same pars at the same addresses.
 * They go here instead, on the fixtures tab, as the lines they were in the
 * scene, and every scene has them. A scene that patches its own lights still
 * does, and gets the address. Running it is core's side: evalCode({ rig }).
 *
 * It lives in this browser. A scene that leaves it takes along the lines it
 * needs, because the person who opens the link has another rig.
 */

import { javascriptLanguage } from '@codemirror/lang-javascript';

import { setRigLights } from './declared-lights.js';
import { LEADING_COMMENTS } from './scene-file.js';
import { stripNonCode } from './source-scan.js';

export const RIG_KEY = 'gobo-rig-v1';

let _rig: string | null = null;

/** The rig as it is written, '' when there is none. */
export function getRig(): string {
  return _rig ?? readRig();
}

/** Read it again, because another tab has changed it. */
export function readRig(): string {
  try {
    _rig = localStorage.getItem(RIG_KEY) ?? '';
  } catch {
    _rig ??= '';
  }
  setRigLights(_rig);
  return _rig;
}

/** Keep a rig. False when the browser refused, which leaves it to this visit. */
export function setRig(text: string): boolean {
  _rig = text;
  setRigLights(text);
  try {
    localStorage.setItem(RIG_KEY, text);
    return true;
  } catch {
    return false;
  }
}

// ─── Statements ──────────────────────────────────────────────────────────────

/** One statement at the top level of a scene or a rig. */
interface Statement {
  text: string;
  /** The names it declares. */
  makes: string[];
  /** The word it adds: a fixture id, or a register()ed method. */
  word: string | null;
  /** The names it takes from outside itself. */
  uses: Set<string>;
  /** Every word in it, quoted or not, for finding the ones above. */
  words: Set<string>;
  /** What it calls, when it is a call and nothing else. */
  call: string | null;
  /** Makes a light, or puts one in a list. */
  light: boolean;
  /** Declares nothing, so it is here for what it does to a name that is: a
   *  loop that fills a list of lights. */
  loose: boolean;
}

const LIGHT = /(?<![\w$.])(?:fixture|rgbStrip|rgbwStrip|monoStrip|group|screen)\s*\(/;
const FILLS_A_LIST = /\.push\s*\(/;
/** Things a hand holds, which stay with the scene. */
const HANDLE = /(?<![\w$.])(?:slider|pick)\s*\(/;
/** Lines that are somebody's room or speed rather than their lights. */
const OUTPUT = /^(?:artnet|sacn|osc|usb|td)$/;
const TEMPO = /^(?:setcpm|setcps|setCpm|setCps|setBPM|setbpm)$/;
const DECLARATIONS = new Set(['VariableDeclaration', 'FunctionDeclaration', 'ClassDeclaration']);
/** What a name declared inside it stays inside. */
const SCOPES = new Set([
  'Script', 'Block', 'ArrowFunction', 'FunctionExpression', 'FunctionDeclaration', 'MethodDeclaration', 'Property',
  'ForStatement', 'CatchClause', 'ClassExpression',
]);

type Node = ReturnType<typeof javascriptLanguage.parser.parse>['topNode'];

/** A string without its quotes. */
const unquoted = (s: string): string => s.slice(1, -1);

/** `{ wash }`, in a pattern or an object, where the key is the name as well. */
const isShorthand = (node: Node): boolean =>
  node.parent !== null && !node.parent.getChild(':') && !node.parent.getChild('ParamList') && !node.parent.getChild('[');

/** The names declared in `node`, leaving out those that stay inside a part of it. */
function declaredIn(node: Node, code: string, into = new Set<string>()): Set<string> {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'VariableDefinition' || (child.name === 'PropertyName' && node.name === 'PatternProperty' && isShorthand(child))) {
      into.add(code.slice(child.from, child.to));
    } else if (child.name === 'FunctionDeclaration' || child.name === 'ClassDeclaration') {
      const name = child.getChild('VariableDefinition');
      if (name) into.add(code.slice(name.from, name.to));
    } else if (!SCOPES.has(child.name)) {
      declaredIn(child, code, into);
    }
  }
  return into;
}

/** The names `node` uses that nothing in it declares. */
function usedIn(node: Node, code: string, known: ReadonlyArray<ReadonlySet<string>> = [], into = new Set<string>()): Set<string> {
  const inside = SCOPES.has(node.name) ? [...known, declaredIn(node, code)] : known;
  if (node.name === 'VariableName' || (node.name === 'PropertyDefinition' && node.parent?.name === 'Property' && isShorthand(node))) {
    const name = code.slice(node.from, node.to);
    if (!inside.some((names) => names.has(name))) into.add(name);
  }
  for (let child = node.firstChild; child; child = child.nextSibling) usedIn(child, code, inside, into);
  return into;
}

/** Every word in a piece of code, and everything it has in quotes. */
function wordsOf(code: string, bare: string): Set<string> {
  return new Set([
    ...[...bare.matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]),
    ...[...code.matchAll(/'[^'\n]*'|"[^"\n]*"/g)].map((m) => unquoted(m[0])),
  ]);
}

function statements(code: string): Statement[] {
  const bare = stripNonCode(code).join('\n');
  const out: Statement[] = [];
  const top = javascriptLanguage.parser.parse(code).topNode;
  for (let node = top.firstChild; node; node = node.nextSibling) {
    if (!DECLARATIONS.has(node.name) && !/Statement$|^Block$/.test(node.name)) continue;
    // With the comment that ends its line, which often says which light it is.
    const comment = /^[ \t]*;?[ \t]*\/\/[^\n]*/.exec(code.slice(node.to))?.[0] ?? '';
    const source = code.slice(node.from, node.to);
    const own = bare.slice(node.from, node.to);
    const loose = !DECLARATIONS.has(node.name);
    const name = node.name === 'VariableDeclaration' ? null : node.getChild('VariableDefinition');
    const makes = loose ? [] : name ? [code.slice(name.from, name.to)] : [...declaredIn(node, code)];
    const call = node.name === 'ExpressionStatement' ? /^([A-Za-z_$][\w$]*)\s*\(/.exec(own)?.[1] ?? null : null;
    const word = call === 'defineFixture' || call === 'register' ? /'[^'\n]*'|"[^"\n]*"/.exec(source)?.[0] : undefined;
    const uses = usedIn(node, code);
    for (const made of makes) uses.delete(made);
    out.push({
      text: source + comment, makes, word: word === undefined ? null : unquoted(word), uses, words: wordsOf(source, own), call, loose,
      light: LIGHT.test(own) && (node.name === 'VariableDeclaration' || (loose && FILLS_A_LIST.test(own))),
    });
  }
  return out;
}

/** `wanted`, and every statement they lean on, in the order they are written.
 *  `fills` picks the loose ones that belong with a name they are about. */
function withNeeds(all: readonly Statement[], wanted: Iterable<Statement>, fills: (s: Statement) => boolean): Statement[] {
  const chosen = new Set(wanted);
  for (const s of chosen) {                       // a Set visits what is added to it
    for (const other of all) {
      if (other.makes.some((name) => s.uses.has(name)) || (other.word !== null && s.words.has(other.word))
        || (other.loose && fills(other) && s.makes.some((name) => other.uses.has(name)))) chosen.add(other);
    }
  }
  return all.filter((s) => chosen.has(s));
}

/**
 * The lines of `scene` that say what its lights are, but for what `rig` has
 * already: the patches, the fixtures defined for them, the numbers they are
 * worked out from, and the output.
 */
export function lightsOf(scene: string, rig = ''): string[] {
  const all = statements(scene);
  const known = new Set(statements(rig).flatMap((s) => [...s.makes, ...(s.word === null ? [] : [s.word])]));
  const lights = all.filter((s) => s.light || s.call === 'defineFixture' || OUTPUT.test(s.call ?? ''));
  // Only what fills a list of lights. Any other loose line may light one.
  return withNeeds(all, lights, (s) => s.light)
    .filter((s) => !HANDLE.test(s.text) && !s.makes.some((name) => known.has(name))
      && !(s.word !== null && known.has(s.word)) && !rig.includes(s.text))
    .map((s) => s.text);
}

/**
 * A scene with the lights it uses out of the rig written into it, for somebody
 * whose rig is another one. The output stays behind: it is an address on the
 * network here.
 *
 * `clash` is set when it cannot be done: the scene has its own version of a
 * name that one of those lines needs.
 */
export function withRig(scene: string, rig: string): { code: string; added: number; clash?: string } {
  const same = { code: scene, added: 0 };
  if (rig.trim() === '' || scene.trim() === '') return same;
  const own = statements(scene);
  const made = new Set(own.flatMap((s) => s.makes));
  // What it takes from outside, inside a look or a loop as well. A loop with an
  // `a` of its own is not asking for the light called a.
  const uses = usedIn(javascriptLanguage.parser.parse(scene).topNode, scene);
  const words = wordsOf(scene, stripNonCode(scene).join('\n'));
  const all = statements(rig);
  const ownWords = new Set(own.map((s) => s.word));
  const asked = all.filter((s) => s.makes.some((name) => uses.has(name))
    || (s.word !== null && words.has(s.word) && !ownWords.has(s.word)));
  // Nothing in a rig lights anything, so a loose line is there to set one up.
  const needed = withNeeds(all, asked, (s) => !OUTPUT.test(s.call ?? '') && !TEMPO.test(s.call ?? ''));
  if (needed.length === 0) return same;
  const clash = needed.flatMap((s) => s.makes).find((name) => made.has(name));
  if (clash !== undefined) return { ...same, clash };
  // The tempo is part of how it looks, unless the scene has one.
  const lines = all.filter((s) => needed.includes(s) || (TEMPO.test(s.call ?? '') && !own.some((o) => TEMPO.test(o.call ?? ''))));
  // Under the comments at the top, where the title is.
  const at = LEADING_COMMENTS.exec(scene)?.[0].length ?? 0;
  const head = scene.slice(0, at).trimEnd();
  const code = `${head === '' ? '' : `${head}\n\n`}// my rig\n${lines.map((s) => s.text).join('\n')}\n\n${scene.slice(at)}`;
  return { code, added: lines.length };
}
