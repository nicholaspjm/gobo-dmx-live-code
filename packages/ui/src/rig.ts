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
  /** What it declares: names, and a fixture id or a register()ed word. */
  makes: string[];
  /** Every other name in it, and every quoted word. */
  uses: Set<string>;
  /** What it calls, when it is a call and nothing else. */
  call: string | null;
  light: boolean;
}

const LIGHT = /=\s*(?:fixture|rgbStrip|rgbwStrip|monoStrip|group|screen)\s*\(/;
/** Things a hand holds, which stay with the scene. */
const HANDLE = /(?<![\w$.])(?:slider|pick)\s*\(/;
const DECLARATIONS = new Set(['VariableDeclaration', 'FunctionDeclaration', 'ExpressionStatement']);

/** A string without its quotes. */
const unquoted = (s: string): string => s.slice(1, -1);

function statements(code: string): Statement[] {
  const bare = stripNonCode(code).join('\n');
  const out: Statement[] = [];
  const tree = javascriptLanguage.parser.parse(code);
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    if (!DECLARATIONS.has(node.name)) continue;
    // With the comment that ends its line, which often says which light it is.
    const comment = /^[ \t]*;?[ \t]*\/\/[^\n]*/.exec(code.slice(node.to))?.[0] ?? '';
    const text = code.slice(node.from, node.to) + comment;
    const own = bare.slice(node.from, node.to);
    const makes = node.getChildren('VariableDefinition').map((n) => code.slice(n.from, n.to));
    const call = node.name === 'ExpressionStatement' ? /^([A-Za-z_$][\w$]*)\s*\(/.exec(own)?.[1] ?? null : null;
    const quoted = [...code.slice(node.from, node.to).matchAll(/'[^'\n]*'|"[^"\n]*"/g)].map((m) => unquoted(m[0]));
    if ((call === 'defineFixture' || call === 'register') && quoted.length > 0) makes.push(quoted[0]);
    const uses = new Set([...[...own.matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]), ...quoted]);
    for (const name of makes) uses.delete(name);
    out.push({ text, makes, uses, call, light: node.name === 'VariableDeclaration' && LIGHT.test(own) });
  }
  return out;
}

/** `wanted`, and every statement they lean on, in the order they are written. */
function withNeeds(all: readonly Statement[], wanted: Iterable<Statement>): Statement[] {
  const chosen = new Set(wanted);
  for (const s of chosen) {                       // a Set visits what is added to it
    for (const other of all) if (other.makes.some((name) => s.uses.has(name))) chosen.add(other);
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
  const known = new Set(statements(rig).flatMap((s) => s.makes));
  const lights = all.filter((s) => s.light || /^(?:defineFixture|artnet|sacn|osc|usb|td)$/.test(s.call ?? ''));
  return withNeeds(all, lights)
    .filter((s) => !HANDLE.test(s.text) && !s.makes.some((name) => known.has(name)) && !rig.includes(s.text))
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
  // Everything the scene says, including inside a look or a loop.
  const said = new Set([
    ...[...stripNonCode(scene).join('\n').matchAll(/(?<![\w$])[A-Za-z_$][\w$]*/g)].map((m) => m[0]),
    ...[...scene.matchAll(/'[^'\n]*'|"[^"\n]*"/g)].map((m) => unquoted(m[0])),
  ]);
  const all = statements(rig);
  const needed = withNeeds(all, all.filter((s) => s.makes.some((name) => said.has(name) && !made.has(name))));
  if (needed.length === 0) return same;
  const clash = needed.flatMap((s) => s.makes).find((name) => made.has(name));
  if (clash !== undefined) return { ...same, clash };
  // The tempo is part of how it looks, unless the scene has one.
  const tempo = /^(?:setcpm|setcps|setCpm|setCps|setBPM|setbpm)$/;
  const lines = all.filter((s) => needed.includes(s) || (tempo.test(s.call ?? '') && !own.some((o) => tempo.test(o.call ?? ''))));
  // Under the comments at the top, where the title is.
  const at = LEADING_COMMENTS.exec(scene)?.[0].length ?? 0;
  const head = scene.slice(0, at).trimEnd();
  const code = `${head === '' ? '' : `${head}\n\n`}// my rig\n${lines.map((s) => s.text).join('\n')}\n\n${scene.slice(at)}`;
  return { code, added: lines.length };
}
