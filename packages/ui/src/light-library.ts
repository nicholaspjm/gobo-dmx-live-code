/**
 * The bundled library of real lights, by make and model.
 *
 * It is a file of its own, three megabytes unpacked, so nothing waits for it
 * until it is wanted: when a search looks for a light, when the fixtures tab
 * lists the makers, and before a scene that names one of its ids is run. The
 * offline copy of gobo includes it.
 */

import type { FixtureDef } from '@gobo/core';
import { defineFixture, findFixtureDef } from '@gobo/core/fixtures';
import { unpackLibrary, type LightMode, type PackedLibrary } from '@gobo/core/import';
import libraryUrl from '../../../fixtures/library/lights.json?url';

/** One light, with every mode it can be set to on its menu. */
export interface LibraryLight {
  name: string;
  manufacturer: string;
  modes: LightMode[];
}

export interface LightLibrary {
  /** Every mode of every light, by id. */
  modes: ReadonlyMap<string, LightMode>;
  /** The lights in order of maker and name. */
  lights: readonly LibraryLight[];
}

let loading: Promise<LightLibrary> | null = null;
let loaded: LightLibrary | null = null;

async function download(): Promise<PackedLibrary> {
  const response = await fetch(libraryUrl);
  if (!response.ok) throw new Error(`the light library did not load (${response.status})`);
  return await response.json() as PackedLibrary;
}

export function openLibrary(packed: PackedLibrary): LightLibrary {
  const modes = unpackLibrary(packed);
  const lights: LibraryLight[] = [];
  let last = '';
  for (const mode of modes.values()) {
    // The modes of one light come one after another, under one id but for the
    // channel count.
    const name = mode.def.name.replace(/ \(\d+ch(?:, [\s\S]*)?\)?$/, '');
    const key = `${mode.def.manufacturer}\n${name}`;
    if (key === last) lights[lights.length - 1].modes.push(mode);
    else lights.push({ name, manufacturer: mode.def.manufacturer, modes: [mode] });
    last = key;
  }
  return { modes, lights };
}

/** The library, fetched the first time and kept. A failure is not kept. */
export function loadLibrary(read: () => Promise<PackedLibrary> = download): Promise<LightLibrary> {
  loading ??= read().then((packed) => (loaded = openLibrary(packed))).catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}

/** The library if it is here already. */
export function libraryIfLoaded(): LightLibrary | null {
  return loaded;
}

/** An id from the library, as a scene writes it: every one ends in a count. */
const LIBRARY_ID = /(['"`])([a-z0-9][a-z0-9-]*-\d+ch(?:-\d+)?)\1/g;

/** The ids in a scene that nothing has defined yet and the library may have. */
export function unknownIds(code: string): string[] {
  const ids = new Set<string>();
  for (const m of code.matchAll(LIBRARY_ID)) if (findFixtureDef(m[2]) === undefined) ids.add(m[2]);
  return [...ids];
}

/** Make one light of the library a fixture scenes can patch. */
export function useLight(id: string): FixtureDef | undefined {
  const known = findFixtureDef(id);
  if (known !== undefined) return known;
  const mode = loaded?.modes.get(id);
  if (mode === undefined) return undefined;
  defineFixture(id, mode.def);
  return findFixtureDef(id);
}

/** Ids already looked for and not in the library: a scene's own, most likely. */
const missing = new Set<string>();

/**
 * Get a scene's lights out of the library before it runs. Null when there is
 * nothing to wait for, which is every run but the first one that needs it.
 */
export function lightsFor(code: string, read?: () => Promise<PackedLibrary>): Promise<void> | null {
  const ids = unknownIds(code).filter((id) => !missing.has(id));
  if (ids.length === 0) return null;
  const define = (): void => { for (const id of ids) if (useLight(id) === undefined) missing.add(id); };
  if (loaded !== null) { define(); return null; }
  return loadLibrary(read).then(define);
}

// ─── Finding a light ─────────────────────────────────────────────────────────

const fold = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
const wordsOf = (s: string): string[] => s.toLowerCase().normalize('NFKD').split(/[^a-z0-9]+/).filter(Boolean);

interface Findable {
  light: LibraryLight;
  words: string[];
  whole: string;
  counts: Set<number>;
  kinds: Set<string>;
}

let findable: { of: LightLibrary; list: Findable[] } | null = null;

/** Other names people know a maker by. */
const ALSO: Readonly<Record<string, string>> = { 'American DJ': 'adj', 'Clay Paky': 'claypaky', 'High End Systems': 'highend' };

function findableLights(library: LightLibrary): Findable[] {
  if (findable?.of !== library) {
    findable = {
      of: library,
      list: library.lights.map((light) => ({
        light,
        words: wordsOf(`${light.manufacturer} ${ALSO[light.manufacturer] ?? ''} ${light.name}`),
        whole: fold(`${light.manufacturer} ${light.name}`),
        counts: new Set(light.modes.map((m) => m.def.channelCount)),
        kinds: new Set(light.modes.flatMap((m) => [fold(m.def.type), ...wordsOf(m.def.type)])),
      })),
    };
  }
  return findable.list;
}

/** Lights a query finds, best first. Every word has to match something: the
 *  make, the model, a channel count or the kind of light. */
export function findLights(library: LightLibrary, query: string): LibraryLight[] {
  const terms = query.toLowerCase().split(/\s+/).map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')).filter(Boolean)
    // "7 channels" is one question, and so is 7ch.
    .flatMap((t) => (/^(?:ch|chans?|channels?)$/.test(t) ? [] : [t]));
  // One letter finds half of them.
  if (terms.join('').length < 2) return [];
  const all = fold(query);
  const hits: Array<{ light: LibraryLight; score: number }> = [];
  for (const { light, words, whole, counts, kinds } of findableLights(library)) {
    let score = whole.endsWith(all) || whole === all ? 6 : whole.includes(all) ? 3 : 0;
    let every = true;
    for (const term of terms) {
      const count = /^(\d+)(?:ch(?:an(?:nels?)?)?s?)?$/.exec(term);
      if (words.includes(term)) score += 8;
      else if (count !== null && counts.has(Number(count[1]))) score += 5;
      else if (words.some((w) => w.startsWith(term))) score += 5;
      else if (kinds.has(fold(term))) score += 2;
      else if (term.length > 2 && whole.includes(fold(term))) score += 3;
      else { every = false; break; }
    }
    // The shorter name is the closer match.
    if (every) hits.push({ light, score: score - whole.length / 100 });
  }
  return hits.sort((a, b) => b.score - a.score || a.light.name.localeCompare(b.light.name, 'en', { numeric: true })).map((h) => h.light);
}
