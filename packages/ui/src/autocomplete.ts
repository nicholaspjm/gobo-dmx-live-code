/**
 * Editor autocomplete for the gobo API.
 *
 * Two contexts are recognised:
 *
 *   1. Bare identifier (`sin|`): top-level commands (fixture, sine,
 *      artnet, setBPM, …) plus any light names the user has declared via
 *      `const X = fixture(…)` / `rgbStrip(…)` / `rgbwStrip(…)`.
 *
 *   2. After a dot (`wash.|`, `sine.slow(4).|`, `'1 0'.|`): common method names,
 *      meaning channel setters (.red, .dim, …), pattern chains (.slow,
 *      .range, …), pixel/strip ops (.pixel, .fill, …), and the viz
 *      methods (.viz, .flash, .glow, .wave). When the receiver is a light
 *      the document declares, the verbs that light answers to are
 *      ranked above the rest of the pool. Nothing is dropped: `.slow()` on
 *      a light is still offered, further down.
 *
 * The completion set is curated rather than derived at eval time: eval
 * runs in a sandbox and its fixture metadata is not available to the
 * editor. The lists here use the same names as the code-highlight plugin,
 * so colouring and suggestions agree.
 */

import {
  acceptCompletion,
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { keymap, type EditorView } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { HELP_ENTRIES, type HelpEntry } from './help-data.js';
import { findFunctions, functionSignature } from './declared-functions.js';
import { chainedLight, describeLight, findLight, lightNames, lightsInReach } from './declared-lights.js';
// The fixtures module on its own, as declared-lights.ts does: the package index
// also carries the bridge client, which reads `window` at import time.
import { findFixtureDef, listFixtures, type FixtureDef } from '@gobo/core/fixtures';
import { loadLibrary } from './light-library.js';
import { rewriteLooks } from '@gobo/core/looks';

// ─── Completion pools ────────────────────────────────────────────────────────
// Derived from the shared help index so signatures/examples are authored once
// and surface in both the autocomplete popup and the hover tooltip.

/**
 * How a completed name should be written out.
 *
 * Read from the signature, which is authored once in the help index:
 *
 *   'sine() => Pattern'          call, no arguments   → sine()
 *   '.red(value | pattern)'      call, takes one      → .red(⎸)
 *   'silence'                    not a call           → silence
 *   '.pixelCount => number'      a property           → .pixelCount
 *
 * Inserting only the bare name would leave `wash.red` looking finished while
 * it did nothing until the parentheses were typed by hand. A bare method
 * reference is also legal JavaScript, so the scene would run clean with a
 * channel that never got set.
 */
function callShape(e: HelpEntry): { call: boolean; takesArgs: boolean } {
  if (e.kind === 'property' || e.kind === 'variable') return { call: false, takesArgs: false };
  const m = /\(([^)]*)\)/.exec(e.signature);
  if (!m) return { call: false, takesArgs: false };
  return { call: true, takesArgs: m[1].trim().length > 0 };
}

/**
 * How much of what follows the cursor is the rest of the name being replaced.
 *
 * With the cursor inside re|d, accepting red has to take the d with it. A word
 * that only happens to follow, as in mi|wash, is somebody's code and stays.
 */
function restOfName(label: string, typed: string, after: string): number {
  const rest = /^[\w$]*/.exec(after)![0];
  if (rest === '') return 0;
  return label.startsWith(typed + rest) || label.endsWith(rest) ? rest.length : 0;
}

/** Build a CM Completion from a HelpEntry. The `info` field (the doc
 *  panel shown when an entry is selected) renders description plus
 *  example, so the example is visible before accepting the completion. */
function toCompletion(e: HelpEntry): Completion {
  const shape = callShape(e);
  return {
    label: e.label,
    type: e.kind,
    detail: e.signature,
    // Write the call, not just the name, and leave the cursor where the next
    // keystroke belongs: between the parentheses when there is an argument to
    // give, after them when there is not.
    apply: (view, _completion, from, to) => {
      const line = view.state.doc.lineAt(to);
      const end = to + restOfName(e.label, view.state.sliceDoc(from, to), view.state.sliceDoc(to, line.to));
      // Swapping one setter for another on a live line leaves the old
      // parentheses there, with the value in them.
      const existing = shape.call ? /^[ \t]*\(([ \t]*\))?/.exec(view.state.sliceDoc(end, line.to)) : null;
      const text = shape.call && !existing ? `${e.label}()` : e.label;
      const nameEnd = from + e.label.length;
      let cursor = from + text.length;
      if (existing) {
        const open = existing[0].indexOf('(') + 1;
        cursor = nameEnd + (shape.takesArgs || existing[1] === undefined ? open : existing[0].length);
      } else if (shape.call && shape.takesArgs) {
        cursor = nameEnd + 1;
      }
      view.dispatch({
        changes: { from, to: end, insert: text },
        selection: { anchor: cursor },
      });
    },
    info: () => {
      const root = document.createElement('div');
      root.className = 'gobo-completion-info';
      const desc = document.createElement('div');
      desc.textContent = e.description;
      desc.className = 'gobo-completion-info-desc';
      root.appendChild(desc);
      if (e.example) {
        const lbl = document.createElement('div');
        lbl.textContent = 'example';
        lbl.className = 'gobo-completion-info-ex-label';
        root.appendChild(lbl);
        const ex = document.createElement('pre');
        ex.textContent = e.example;
        ex.className = 'gobo-completion-info-ex';
        root.appendChild(ex);
      }
      return root;
    },
  };
}

// Only names that can be typed as code: the reference also lists keys, such
// as ctrl+shift+enter, and accepting one would write it into the scene.
const commandCompletions: Completion[] = HELP_ENTRIES
  .filter((e) => e.context === 'command' && /^[A-Za-z_$][\w$]*$/.test(e.label))
  .map(toCompletion);

const patternMethods: Completion[] = HELP_ENTRIES
  .filter((e) => e.context === 'pattern-method')
  .map(toCompletion);

const fixtureMethods: Completion[] = HELP_ENTRIES
  .filter((e) => e.context === 'fixture-method' || e.context === 'property')
  .map(toCompletion);

// Merged method pool. Everything in it is offered after any dot; what the
// receiver is changes the order, never the membership.
const allMethods: Completion[] = [...patternMethods, ...fixtureMethods];

/**
 * How well a label answers what has been typed, as a boost: an exact match
 * first, then prefix matches shortest-first, and nothing for a name only
 * CodeMirror's fuzzy matcher would let through. `q` is already lower-cased.
 */
function matchBoost(label: string, q: string): number {
  if (q === '') return 0;
  const l = label.toLowerCase();
  if (l === q) return 99;
  if (l.startsWith(q)) return Math.max(20, 80 - l.length * 2);
  return 0;
}

/**
 * Put the obvious answer at the top.
 *
 * CodeMirror scores a prefix hit on `channelCount` the same as one on `chase`
 * and then falls back to alphabetical, so typing `ch` would list channelCount
 * and channels before chase. Its fuzzy matcher also lets `punchcard` and
 * `startChannel` through on the same two letters.
 *
 * A boost is added to CodeMirror's own score, so this reorders without hiding
 * anything.
 */
export function rankFor(options: Completion[], typed: string): Completion[] {
  if (typed === '') return options;
  const q = typed.toLowerCase();
  return options.map((o) => {
    const boost = matchBoost(o.label, q);
    return boost === 0 ? o : { ...o, boost };
  });
}

// ─── Ranking a method pool for the thing it is called on ─────────────────────

// Verb name → the way describeLight writes the call, or '' when the verb is
// known only as a name. The signature is what lets a channel nothing in the
// shared pool describes still be offered with something useful beside it.
const NO_VERBS: ReadonlyMap<string, string> = new Map();
const ALL_FIXTURE_VERBS: ReadonlyMap<string, string> = new Map(fixtureMethods.map((o) => [o.label, '']));

/**
 * The verbs a light answers to, empty for a receiver that is not one.
 *
 * `describeLight` writes each command the way it is called: `red(v)`,
 * `color(r,g,b)`, `pixels.fill(r,g,b)`, `size`. The name is what precedes the
 * arguments; one carrying a dot belongs to a member rather than to the light
 * itself. So `wash.` is ranked on the names with no dot and `wash.pixels.` on
 * the ones written under `pixels`, which is why the receiver passed in is the
 * whole chain before the last dot rather than the last name in it.
 */
function verbsOn(doc: string, receiver: string): ReadonlyMap<string, string> {
  const dot = receiver.indexOf('.');
  const decl = findLight(doc, dot === -1 ? receiver : receiver.slice(0, dot));
  if (decl === undefined) return NO_VERBS;

  const { commands } = describeLight(decl, lightsInReach(doc));
  // A fixture whose id is not loaded, or is not written as a literal, lists no
  // commands at all. It is still a light, so the whole fixture pool goes above
  // the pattern methods: which channels it has is unknown, but it has some.
  if (commands.length === 0) return ALL_FIXTURE_VERBS;

  const path = dot === -1 ? '' : `${receiver.slice(dot + 1)}.`;
  const out = new Map<string, string>();
  for (const command of commands) {
    const paren = command.indexOf('(');
    const name = paren === -1 ? command : command.slice(0, paren);
    if (!name.startsWith(path)) continue;
    const verb = name.slice(path.length);
    if (!verb.includes('.')) out.set(verb, command.slice(path.length));
  }
  return out;
}

/**
 * Half of what CodeMirror documents for a boost (-99 to 99), so a band and a
 * match tier can be added together without leaving that range.
 */
const BAND = 50;

/**
 * Combine "this light answers to it" with "it answers what has been typed".
 *
 * Adding the band on top of the match tier would make belonging to the light
 * worth more than matching the query: typing `slo` on a light would put
 * .solo() above .slow(), because solo is one of that light's verbs and slow
 * only matches the letters. The band breaks ties and leaves the query in
 * charge.
 *
 * So a name the query reaches is ranked on the query, with a nudge for
 * belonging to this light, and only a name the query says nothing about falls
 * back to the band. With nothing typed, every tier is zero and the band
 * decides the whole list.
 */
function rankWith(tier: number, mine: boolean): number {
  if (tier > 0) return tier + (mine ? 10 : 0);
  return mine ? 5 : -BAND;
}

/**
 * The method pool as it would be offered after `receiver.` in this document.
 *
 * The pool after a dot is every pattern method and every fixture method at
 * once, while any one light answers to a dozen of them at most, so unranked,
 * `.chase` on a strip would sit below chain methods that strip has no use for.
 * The pool is ranked in two bands, the light's own verbs above everything
 * else, with the match tier deciding the order inside each band.
 *
 * Two bands rather than a filter, because the reading can be wrong: the
 * receiver is recognised from the text, `register()` adds chain methods at run
 * time, and a custom fixture's channels are not known until the scene has run.
 * A wrong guess that reorders costs a keystroke. A wrong guess that filtered
 * would hide a method that exists.
 */
export function methodsAfter(doc: string, receiver: string, typed: string): Completion[] {
  const own = verbsOn(doc, receiver);
  if (own.size === 0) return rankFor(allMethods, typed);
  const q = typed.toLowerCase();
  const ranked = allMethods.map((o) => {
    const tier = Math.floor(matchBoost(o.label, q) / 2);
    return { ...o, boost: rankWith(tier, own.has(o.label)) };
  });

  // Channels this light has that the shared pool does not list. The pool is
  // written by hand and covers the words most fixtures share: a spot head's
  // zoom, gobo, prism and focus are not in it, and a custom fixture's channels
  // cannot be, because they are defined after the pool is written. Ranking
  // cannot move up a name that is not in the list, so these are added as
  // entries of their own.
  const pooled = new Set(allMethods.map((o) => o.label));
  const own_only: Completion[] = [];
  for (const [verb, command] of own) {
    if (pooled.has(verb) || command === '') continue;
    own_only.push({
      label: verb,
      type: 'method',
      detail: command,
      info: 'A channel this light declares. Hover the light itself for its full map.',
      boost: rankWith(Math.floor(matchBoost(verb, q) / 2), true),
    });
  }
  return [...ranked, ...own_only];
}

/**
 * The method pool after something that is not a name: a call, a quoted string,
 * an index. What it is cannot be looked up, so it is taken for a pattern, which
 * is what nearly every chain is made of, unless the call patches a light.
 */
function methodsOnValue(before: string, typed: string): Completion[] {
  const light = /\b(fixture|rgbStrip|rgbwStrip|monoStrip|screen|group)\s*\([^()]*\)$/.test(chainedLight(before));
  const mine = new Set((light ? fixtureMethods : patternMethods).map((o) => o.label));
  const q = typed.toLowerCase();
  return allMethods.map((o) => (
    { ...o, boost: rankWith(Math.floor(matchBoost(o.label, q) / 2), mine.has(o.label)) }));
}

// ─── Completion source ───────────────────────────────────────────────────────

/**
 * The kind of light, inside the quotes of fixture(1, '…').
 *
 * Every legal value of this string is known, and it has to be spelled
 * exactly: par-rgbw-7ch is hard to type from memory. Offers every fixture
 * registered right now, built-in, public, saved and defined by the last run,
 * with its full name and size beside it.
 */
export function fixtureIdOptions(): Completion[] {
  return listFixtures().map((id) => idOption(id, findFixtureDef(id)));
}

function idOption(id: string, def: FixtureDef | undefined): Completion {
  return {
    label: id,
    type: 'enum',
    detail: def ? `${def.channelCount} ch` : undefined,
    info: def?.name,
    // The string holds one id, so whatever is left of the old one goes.
    apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
      const line = view.state.doc.lineAt(to);
      const rest = /^[\w.-]*/.exec(view.state.sliceDoc(to, line.to))![0].length;
      view.dispatch({ changes: { from, to: to + rest, insert: id }, selection: { anchor: from + id.length } });
    },
  };
}

/** The second argument of fixture(), as far as it is typed. */
const FIXTURE_ID = /\bfixture\s*\(\s*[^,()'"`]*,\s*['"`][\w.-]*$/;

/**
 * The lights in the library, in the same place. A source of its own because the
 * first time it is asked it has to be fetched, and what is here already should
 * not wait for it. It is thousands of ids, so it takes two letters to start.
 */
export async function libraryCompletions(context: CompletionContext): Promise<CompletionResult | null> {
  const typed = context.matchBefore(FIXTURE_ID);
  const word = typed === null ? '' : /[\w.-]*$/.exec(typed.text)![0];
  if (typed === null || word.length < 2) return null;
  const library = await loadLibrary().catch(() => null);
  if (library === null || context.aborted) return null;
  _libraryOptions ??= [...library.modes.values()].map((m) => idOption(m.id, m.def));
  return { from: typed.to - word.length, options: _libraryOptions.filter((o) => findFixtureDef(o.label) === undefined), validFor: /^[\w.-]*$/ };
}
let _libraryOptions: Completion[] | undefined;

export function goboCompletions(context: CompletionContext): CompletionResult | null {
  // Case 0: the second argument of fixture(), the fixture id.
  const idMatch = context.matchBefore(FIXTURE_ID);
  if (idMatch) {
    const quote = idMatch.text.search(/['"`][\w.-]*$/);
    return { from: idMatch.from + quote + 1, options: fixtureIdOptions(), validFor: /^[\w.-]*$/ };
  }

  // Skip inside strings and comments. Typing "re" in a comment shouldn't
  // pop the whole API up.
  const tree = syntaxTree(context.state);
  const nodeBefore = tree.resolveInner(context.pos, -1);
  const kind = nodeBefore.name;
  if (kind === 'String' || kind === 'TemplateString' || kind === 'LineComment' || kind === 'BlockComment') {
    return null;
  }

  // Case 1: method context, where a dot comes before the word at the cursor
  // (the word may be empty). Show the merged pattern + fixture method pool; the
  // autocomplete UI handles prefix filtering.
  const dotMatch = context.matchBefore(/\.\w*$/);
  if (dotMatch) {
    const doc = context.state.doc.toString();
    // A chain can carry on from the line above, so space before the dot is
    // skipped. So is the ? of ?. which changes nothing here.
    const written = doc.slice(0, dotMatch.from).trimEnd().replace(/\?$/, '');
    // wash.color('red'). is still wash.
    const before = chainedLight(written, lightNames(doc));
    // 0.5 and 1. are numbers. wash2. is a name.
    if (/(^|[^\w$])\d[\w]*$/.test(before) || /(^|[^\w$)\]'"`.])$/.test(before)) return null;
    if (!before.endsWith('.')) {
      const methodStart = dotMatch.from + 1;
      const typed = dotMatch.text.slice(1);
      // The whole chain of names, so that `bar.pixels.` can be recognised as a
      // strip. One that itself follows a call is not a name to look up.
      const receiver = /(^|[^\w$.])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)$/.exec(before)?.[2];
      // No validFor: the ranking depends on what has been typed so far, so the
      // list has to be rebuilt as it grows rather than filtered in place.
      return {
        from: methodStart,
        options: receiver === undefined ? methodsOnValue(before, typed) : methodsAfter(doc, receiver, typed),
      };
    }
  }

  // Case 2: bare identifier. Commands plus user-declared light names.
  const wordMatch = context.matchBefore(/[A-Za-z_$][\w$]*$/);
  if (!wordMatch) return null;
  if (wordMatch.from === wordMatch.to && !context.explicit) return null;

  // Lights the user declared, described from their own declaration. The
  // completion list is where you look to remember what you called something,
  // so each entry says what that light is.
  const doc = context.state.doc.toString();
  // Keyed by name so a name bound twice offers one entry, the later binding,
  // which is the one the running scene holds.
  const byName = new Map(lightsInReach(doc).map((d) => [d.name, d]));
  const lightOptions: Completion[] = [...byName.values()].map((decl) => {
    const info = describeLight(decl, [...byName.values()]);
    return {
      label: decl.name,
      type: 'variable',
      detail: info.signature,
      info: info.note ?? info.summary,
    };
  });

  // Looks the user wrote. In a performance file these are the names you type
  // to change what the rig is doing, and they differ in every document, so
  // they are the names most worth offering. Offered after the
  // lights and marked as this scene's, so a name from the file is never
  // mistaken for something gobo ships.
  const declaredHere = new Set([...byName.keys()]);
  const functionOptions: Completion[] = findFunctions(doc)
    // A light declared with a function-looking initialiser is already
    // described above, and described better.
    .filter((decl) => !declaredHere.has(decl.name))
    .map((decl) => ({
      label: decl.name,
      type: 'function',
      detail: functionSignature(decl),
      info: 'Declared in this scene.',
    }));

  // Looks this scene names as blocks, verse: { … }, which cue() takes.
  let lookOptions: Completion[] = [];
  try {
    lookOptions = rewriteLooks(doc).looks
      .filter((name) => !declaredHere.has(name))
      .map((name) => ({ label: name, type: 'function', detail: 'look', info: 'A look this scene names. cue() switches to it.' }));
  } catch {
    // The scan walks user text. If it throws, complete without the looks.
  }

  return {
    from: wordMatch.from,
    options: rankFor([...commandCompletions, ...lightOptions, ...functionOptions, ...lookOptions], wordMatch.text),
  };
}

// ─── Tab accepts the highlighted completion ──────────────────────────────────

/**
 * Tab, as a second accept key alongside Enter.
 *
 * Prec.highest, for the reason CodeMirror puts its own completion keymap there.
 * Every binding for a key is collected into one list ordered by precedence, and
 * the first command in it that returns true takes the key. So anything that
 * wants Tab for something else, `indentWithTab` being the obvious candidate,
 * should get it only once there is no completion to accept, and that means
 * acceptCompletion has to be asked first.
 *
 * Falling through is not a question of precedence. acceptCompletion returns
 * false when no popup is open, and CodeMirror calls preventDefault only when a
 * command returns true or a binding asks for it, so a false here leaves the
 * keystroke to whatever would have had it if this binding did not exist.
 *
 * Here that is the browser, unless "tab key indents" is on in settings, so Tab
 * moves focus out of the text area and a keyboard user can leave the editor.
 *
 * No `shift` here, also on purpose: a binding registers Shift-Tab as a separate
 * key and only if it names one, so leaving it off keeps Shift-Tab moving focus
 * backwards. This is the one line of difference from `indentWithTab`, which
 * declares `shift` and does capture it.
 *
 * Enter is untouched. The config below leaves `defaultKeymap` on, so
 * CodeMirror's completionKeymap still binds Enter to this same command.
 */
const acceptCompletionOnTab = Prec.highest(
  keymap.of([{ key: 'Tab', run: acceptCompletion }]),
);

/** CodeMirror extension: our source over the default JavaScript completions,
 *  plus Tab as an accept key. The two ship together because acceptCompletion
 *  reads state that only autocompletion() installs. */
export const goboAutocomplete = [
  autocompletion({
    override: [goboCompletions, libraryCompletions],
    activateOnTyping: true,
    closeOnBlur: true,
    maxRenderedOptions: 15,
  }),
  acceptCompletionOnTab,
];
