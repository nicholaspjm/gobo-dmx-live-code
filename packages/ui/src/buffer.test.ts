/**
 * Working-buffer tests.
 *
 * Two things here are safety properties rather than features, and they are
 * the reason this suite exists:
 *
 *   1. The legacy scene keys are the user's only copy of work made under
 *      the old multi-scene model. Every test that touches the buffer also
 *      asserts those keys are byte-identical afterwards. If a future edit
 *      to buffer.ts "tidies up" after the migration notice, this fails.
 *
 *   2. isUnsavedSinceFileSave() is what stops an incoming share link from
 *      silently overwriting a set. A false negative here loses work, so
 *      the transitions are pinned individually, including the awkward
 *      cases: no reference point recorded, and an edit undone by hand.
 *
 * The suite runs in the default node environment, so localStorage is
 * stubbed below. buffer.ts touches storage only inside its functions, never
 * at module load, which is what makes the stub-then-import order safe.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

import {
  loadBuffer,
  saveBuffer,
  saveExample,
  isUnsavedSinceFileSave,
  markSavedToFile,
  listLegacyScenes,
  legacyNoticeDismissed,
  dismissLegacyNotice,
} from './buffer.js';

import { EXAMPLES, exampleWithCode } from './examples.js';

// ─── localStorage stub ───────────────────────────────────────────────────────

/** Minimal Storage implementation. `failWrites` simulates an exhausted
 *  quota or private mode, which browsers signal by throwing from setItem. */
class MemoryStorage {
  private map = new Map<string, string>();
  failWrites = false;

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(key, String(value));
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  key(i: number): string | null {
    return Array.from(this.map.keys())[i] ?? null;
  }

  get length(): number {
    return this.map.size;
  }
}

let store: MemoryStorage;

beforeEach(() => {
  store = new MemoryStorage();
  vi.stubGlobal('localStorage', store);
});

const BUFFER_KEY = 'gobo-buffer-v1';
const SCENES_KEY = 'gobo-scenes-v1';
const ACTIVE_KEY = 'gobo-active-scene-v1';
const META_KEY = 'gobo-scene-meta-v1';

// ─── first run ───────────────────────────────────────────────────────────────

describe('first run', () => {
  it('seeds the buffer from the first bundled example', () => {
    const { code } = loadBuffer();
    expect(code).toBe(EXAMPLES[0].code);

  });

  it('persists the seed so the next load is an ordinary load', () => {
    loadBuffer();
    expect(store.getItem(BUFFER_KEY)).toBe(EXAMPLES[0].code);

    // Edit, then load again: the seed must not come back over the edit.
    saveBuffer('artnet("2.0.0.100")');
    expect(loadBuffer().code).toBe('artnet("2.0.0.100")');
  });

  it('does not re-seed a buffer the user has emptied', () => {
    saveBuffer('');
    expect(loadBuffer().code).toBe('');
  });

  it('treats a freshly seeded buffer as not needing a save prompt', () => {
    loadBuffer();
    expect(isUnsavedSinceFileSave()).toBe(false);
  });

  it('survives storage that refuses every write', () => {
    store.failWrites = true;
    expect(() => loadBuffer()).not.toThrow();
    expect(loadBuffer().code).toBe(EXAMPLES[0].code);
  });
});

// ─── a returning browser holding an old opening example ──────────────────────
//
// Changing what gobo opens on would otherwise reach nobody who had visited
// before, because their buffer persists. These pin the line between "stale
// seed, safe to replace" and "someone's work, never touch".

describe('stale seeds', () => {
  /** A bundled scene that is not the current opening example. */
  const olderDemo = EXAMPLES[1];

  it('replaces an untouched copy of an older bundled scene', () => {
    saveBuffer(olderDemo.code);
    const { code } = loadBuffer();
    expect(code).toBe(EXAMPLES[0].code);

  });

  it('leaves the current opening example alone', () => {
    saveBuffer(EXAMPLES[0].code);
    expect(loadBuffer().code).toBe(EXAMPLES[0].code);
  });

  it('leaves an edited copy alone, however small the edit', () => {
    // One trailing newline is enough to mean someone touched it.
    const edited = `${olderDemo.code}\n`;
    saveBuffer(edited);
    expect(loadBuffer().code).toBe(edited);
  });

  it('leaves work that was never a bundled scene alone', () => {
    saveBuffer("const wash = fixture(1, 'rgb')\nwash.red(1)");
    expect(loadBuffer().code).toBe("const wash = fixture(1, 'rgb')\nwash.red(1)");
  });

  it('still does not re-seed an emptied buffer', () => {
    // '' matches no bundled scene, so the existing guarantee is unaffected.
    saveBuffer('');
    expect(loadBuffer().code).toBe('');
  });

  it('only replaces once, then behaves like an ordinary buffer', () => {
    saveBuffer(olderDemo.code);
    expect(loadBuffer().code).toBe(EXAMPLES[0].code);
    // Now edit it: the replacement must not happen again over the edit.
    saveBuffer('ch(1, 1)');
    expect(loadBuffer().code).toBe('ch(1, 1)');
  });
});

// ─── a bundled scene opened on purpose ───────────────────────────────────────

describe('a chosen example', () => {
  const showcase = EXAMPLES[EXAMPLES.length - 1];

  it('is still there after a refresh', () => {
    loadBuffer();
    saveExample(showcase.id, showcase.code);
    expect(loadBuffer().code).toBe(showcase.code);
    expect(loadBuffer().code).toBe(showcase.code);
  });

  it('is nobody\'s unsaved work until it is edited', () => {
    saveBuffer('my scene');
    saveExample(showcase.id, showcase.code);
    expect(isUnsavedSinceFileSave()).toBe(false);
    saveBuffer(`${showcase.code}\nwash.dim(1)`);
    expect(isUnsavedSinceFileSave()).toBe(true);
  });

  // A link and a file carry the text and not the id, so the text finds it.
  it('is recognised by its text, however it arrived', () => {
    const opened = exampleWithCode(showcase.code);
    expect(opened).toBe(showcase);
    saveExample(opened!.id, showcase.code);
    expect(loadBuffer().code).toBe(showcase.code);
    expect(exampleWithCode(`${showcase.code}\n`)).toBeUndefined();
  });

  it('does not shelter a different bundled scene', () => {
    saveExample(showcase.id, showcase.code);
    saveBuffer(EXAMPLES[1].code);
    expect(loadBuffer().code).toBe(EXAMPLES[0].code);
  });
});

// ─── save / load ─────────────────────────────────────────────────────────────

describe('save and load', () => {
  it('round-trips the code', () => {
    saveBuffer('sine().slow(4)');
    const loaded = loadBuffer();
    expect(loaded.code).toBe('sine().slow(4)');
  });

  it('keeps nothing but the code, so nothing else can go stale', () => {
    // A buffer had a name until 0.5.0 and it named nothing: there is one
    // document, it is the one on screen, and no second buffer exists for a
    // name to tell it apart from. Its key is not written any more.
    saveBuffer('sine().slow(4)');
    const written = Array.from({ length: store.length }, (_, i) => store.key(i));
    expect(written).toEqual([BUFFER_KEY]);
  });

  it('does not throw when the quota is full', () => {
    store.failWrites = true;
    expect(() => saveBuffer('anything')).not.toThrow();
    expect(saveBuffer('anything')).toBe(false);
    expect(saveExample('hello', 'anything')).toBe(false);
    expect(() => markSavedToFile('anything')).not.toThrow();
  });
});

// ─── unsaved-since-file-save ─────────────────────────────────────────────────

describe('isUnsavedSinceFileSave', () => {
  it('walks the full seed → edit → save → edit cycle', () => {
    loadBuffer();
    expect(isUnsavedSinceFileSave()).toBe(false);

    saveBuffer(EXAMPLES[0].code + '\nwash.red(1)');
    expect(isUnsavedSinceFileSave()).toBe(true);

    markSavedToFile(EXAMPLES[0].code + '\nwash.red(1)');
    expect(isUnsavedSinceFileSave()).toBe(false);

    saveBuffer('something else entirely');
    expect(isUnsavedSinceFileSave()).toBe(true);
  });

  it('reads as saved again when an edit is undone by hand', () => {
    saveBuffer('original');
    markSavedToFile('original');
    saveBuffer('original + typo');
    expect(isUnsavedSinceFileSave()).toBe(true);

    saveBuffer('original');
    expect(isUnsavedSinceFileSave()).toBe(false);
  });

  it('stays true when another tab has stored something else since', () => {
    saveBuffer('from the other tab');
    markSavedToFile('from this tab');
    expect(isUnsavedSinceFileSave()).toBe(true);
  });

  it('assumes unsaved work when no reference point was ever recorded', () => {
    // Buffer written by a build that never got to record a reference, or
    // the reference key cleared by hand. Content must be treated as the
    // user's until proven otherwise.
    store.setItem(BUFFER_KEY, 'a set nobody has a copy of');
    expect(isUnsavedSinceFileSave()).toBe(true);
  });

  it('does not claim unsaved work for an empty buffer with no reference', () => {
    expect(isUnsavedSinceFileSave()).toBe(false);
    store.setItem(BUFFER_KEY, '   \n  ');
    expect(isUnsavedSinceFileSave()).toBe(false);
  });

  it('stays true when the quota blocked the reference write', () => {
    saveBuffer('work in progress');
    store.failWrites = true;
    markSavedToFile('work in progress');
    // The download may have succeeded, but the reference was not recorded,
    // so keep prompting rather than risk discarding the buffer.
    expect(isUnsavedSinceFileSave()).toBe(true);
  });
});

// ─── legacy scenes ───────────────────────────────────────────────────────────

/** The user's real-world shape: a scene map plus its two sibling keys. */
const LEGACY_SCENES = JSON.stringify({
  'ultratronics 11': '// live template\nsetBPM(108)\n',
  default: '// default\n',
  'four-color-bar demo': '// bar\n',
});
const LEGACY_ACTIVE = 'ultratronics 11';
const LEGACY_META = JSON.stringify({ 'ultratronics 11': { lastAccessedAt: 1710000000000 } });

function seedLegacy(scenes: string = LEGACY_SCENES): void {
  store.setItem(SCENES_KEY, scenes);
  store.setItem(ACTIVE_KEY, LEGACY_ACTIVE);
  store.setItem(META_KEY, LEGACY_META);
}

/** Byte-for-byte comparison of every legacy key. */
function expectLegacyUntouched(scenes: string = LEGACY_SCENES): void {
  expect(store.getItem(SCENES_KEY)).toBe(scenes);
  expect(store.getItem(ACTIVE_KEY)).toBe(LEGACY_ACTIVE);
  expect(store.getItem(META_KEY)).toBe(LEGACY_META);
}

describe('legacy scenes', () => {
  it('lists the old scenes for the migration notice', () => {
    seedLegacy();
    expect(listLegacyScenes()).toEqual([
      { name: 'default', code: '// default\n' },
      { name: 'four-color-bar demo', code: '// bar\n' },
      { name: 'ultratronics 11', code: '// live template\nsetBPM(108)\n' },
    ]);
  });

  it('reads the pre-rename key when the renamed one is absent', () => {
    // Nothing copies lumen-* forward once scenes.ts is gone, so the old
    // name has to be readable directly, still without writing it.
    store.setItem('lumen-scenes-v1', JSON.stringify({ 'old set': '// old\n' }));
    expect(listLegacyScenes()).toEqual([{ name: 'old set', code: '// old\n' }]);
    expect(store.getItem(SCENES_KEY)).toBeNull();
    expect(store.getItem('lumen-scenes-v1')).toBe(JSON.stringify({ 'old set': '// old\n' }));
  });

  it('never mutates the legacy keys, whatever the buffer does', () => {
    seedLegacy();
    expectLegacyUntouched();

    loadBuffer();
    expectLegacyUntouched();

    saveBuffer('new work');
    expectLegacyUntouched();

    markSavedToFile('new work');
    expectLegacyUntouched();

    isUnsavedSinceFileSave();
    expectLegacyUntouched();

    listLegacyScenes();
    expectLegacyUntouched();

    dismissLegacyNotice();
    expectLegacyUntouched();

    legacyNoticeDismissed();
    expectLegacyUntouched();
  });

  it('does not hand out a live reference to the stored scenes', () => {
    seedLegacy();
    const scenes = listLegacyScenes();
    scenes[0].code = 'clobbered';
    scenes.length = 0;
    expectLegacyUntouched();
    expect(listLegacyScenes()).toHaveLength(3);
  });

  it('returns nothing when there are no legacy scenes at all', () => {
    expect(listLegacyScenes()).toEqual([]);
  });

  it('returns nothing for an empty scene map', () => {
    seedLegacy('{}');
    expect(listLegacyScenes()).toEqual([]);
    expectLegacyUntouched('{}');
  });

  it('survives a malformed blob without throwing or deleting it', () => {
    for (const bad of ['not json at all', '{"unclosed": ', '[1,2,3]', 'null', '42', '"a string"']) {
      seedLegacy(bad);
      expect(listLegacyScenes()).toEqual([]);
      // The corrupt value is still the user's data. Leave it for a future
      // build (or the user) to recover.
      expectLegacyUntouched(bad);
    }
  });

  it('keeps the good entries when one value is mangled', () => {
    const mixed = JSON.stringify({ good: '// code\n', broken: { nested: true }, alsoBroken: 7 });
    seedLegacy(mixed);
    expect(listLegacyScenes()).toEqual([{ name: 'good', code: '// code\n' }]);
    expectLegacyUntouched(mixed);
  });
});

// ─── migration notice dismissal ──────────────────────────────────────────────

describe('migration notice', () => {
  it('starts undismissed and stays dismissed once dismissed', () => {
    expect(legacyNoticeDismissed()).toBe(false);
    dismissLegacyNotice();
    expect(legacyNoticeDismissed()).toBe(true);
  });

  it('persists the dismissal under its own key, not a legacy one', () => {
    seedLegacy();
    dismissLegacyNotice();
    expect(store.getItem('gobo-legacy-notice-dismissed-v1')).toBe('1');
    expectLegacyUntouched();
  });

  it('reports undismissed when the dismissal could not be stored', () => {
    store.failWrites = true;
    dismissLegacyNotice();
    // Better to show the notice again than to hide the user's only route
    // to their old scenes.
    expect(legacyNoticeDismissed()).toBe(false);
  });
});
