/**
 * The working buffer: one editor document, autosaved to the browser.
 *
 * gobo behaves like a text editor: one document open, saved to
 * localStorage as you type so a crash costs nothing. The durable
 * copy is the text itself, copied to the clipboard or carried whole in a
 * share link (share.ts). A browser key cannot be backed up.
 *
 * The buffer has no name. There is one document, it is always the one on
 * screen, and there is no other buffer for a name to tell it apart from.
 *
 * Storage keys are gobo-buffer-*. The legacy scene keys (from the
 * multi-scene store that preceded the buffer) are read here for the
 * one-time migration notice and are NEVER written. See listLegacyScenes()
 * below for why that matters.
 */

import { EXAMPLES } from './examples.js';

export const BUFFER_KEY = 'gobo-buffer-v1';
/** Snapshot of the buffer at the last moment it was known to be safe to
 *  discard. See isUnsavedSinceFileSave(). */
const FILE_REF_KEY = 'gobo-buffer-file-ref-v1';
/** The id of the bundled scene somebody last opened on purpose. See
 *  isStaleSeed(). */
const CHOSEN_KEY = 'gobo-buffer-chosen-v1';
const LEGACY_NOTICE_KEY = 'gobo-legacy-notice-dismissed-v1';

// ─── Storage helpers ─────────────────────────────────────────────────────────

/** Read a key, treating any failure as "absent". localStorage throws
 *  outright in some privacy configurations, and a boot that dies on a
 *  storage read would take the whole editor with it. */
function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Write a key, reporting failure instead of throwing. Called while someone
 *  types, so a full quota or private-browsing mode must degrade to "this
 *  session is in-memory only" and not throw into the editor's change
 *  handler. False when the browser refused. */
function writeKey(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // Quota exhausted or storage disabled. The scene still lives in the
    // editor, and a share link still carries it.
    return false;
  }
}

// ─── The buffer ──────────────────────────────────────────────────────────────

/**
 * Load the working buffer. On a browser that has never run gobo there is
 * nothing to load, so the buffer is seeded from the first bundled example
 * and written straight back. The next load is then an ordinary load, and
 * the seed is never re-applied over anything the user has typed.
 *
 * The exception is a returning browser holding an UNTOUCHED copy of a
 * bundled scene other than the opening example. That is a stale seed, and
 * it is replaced; otherwise a change to what gobo opens on would never
 * reach anyone who had visited before. Only exact, unedited matches against
 * the bundled scenes qualify, so nothing a person typed can be caught by it.
 */
export function loadBuffer(): { code: string } {
  const stored = readKey(BUFFER_KEY);
  if (stored !== null) {
    if (isStaleSeed(stored)) return seedBuffer();
    return { code: stored };
  }
  return seedBuffer();
}

/**
 * Is this buffer an old opening example that has never been edited?
 *
 * Byte-equality against a bundled scene is the whole test. Anything the user
 * changed, however slightly, stops matching and is left alone; so is anything
 * they wrote themselves, which was never going to equal a bundled scene.
 *
 * A bundled scene somebody opened on purpose is theirs to come back to, from
 * a short link most of all, so the id saveExample() recorded is left alone.
 */
function isStaleSeed(code: string): boolean {
  if (code === EXAMPLES[0].code) return false;   // already current
  const chosen = readKey(CHOSEN_KEY);
  return EXAMPLES.some((ex) => ex.code === code && ex.id !== chosen);
}

/** Write the opening example into the buffer and return it. */
function seedBuffer(): { code: string } {
  const seed = EXAMPLES[0];
  writeKey(BUFFER_KEY, seed.code);
  // Pristine example code is not the user's work, so record it as the
  // reference point: a freshly seeded buffer is not "unsaved changes" and
  // must not trigger the overwrite prompt on the first share link opened.
  writeKey(FILE_REF_KEY, seed.code);
  return { code: seed.code };
}

/**
 * Persist the buffer. One write, with no check against what is stored: when
 * to write, and which tab may, is buffer-saver.ts. False when the browser
 * refused.
 */
export function saveBuffer(code: string): boolean {
  return writeKey(BUFFER_KEY, code);
}

/**
 * Persist a bundled scene that was opened on purpose.
 *
 * It is also the reference point: untouched example text is not the user's
 * work, so whatever replaces it next has nothing to ask about, on this visit
 * or after a refresh.
 */
export function saveExample(id: string, code: string): boolean {
  writeKey(CHOSEN_KEY, id);
  writeKey(FILE_REF_KEY, code);
  return saveBuffer(code);
}

/**
 * True when the buffer differs from the last copy the user secured: the
 * last file they saved, or the pristine example a new buffer was seeded
 * from. This is the guard behind "you have unsaved work, replace it?"
 * before a share link or an example overwrites the buffer, so it errs
 * towards true. With no reference point recorded (storage was unwritable,
 * or the key was cleared), any non-empty buffer counts as unsaved.
 *
 * It compares the full text, so editing something and then undoing it
 * reads as "no changes".
 */
export function isUnsavedSinceFileSave(): boolean {
  const code = readKey(BUFFER_KEY) ?? '';
  const ref = readKey(FILE_REF_KEY);
  if (ref === null) return code.trim() !== '';
  return code !== ref;
}

/**
 * Record that `code` has been written to a file. It is passed in rather than
 * read back, because the stored buffer may be another tab's by now.
 * Call this only after the download has happened; calling it early
 * would tell the user their work is safe when it is not.
 */
export function markSavedToFile(code: string): void {
  writeKey(FILE_REF_KEY, code);
}

// ─── Legacy scenes (READ-ONLY) ───────────────────────────────────────────────

/** The pre-buffer scene store. Named here so the keys sit in one place,
 *  next to the read-only rule below. */
const LEGACY_SCENES_KEY = 'gobo-scenes-v1';
/** The same store under the project's earlier name. Nothing copies it
 *  forward to gobo-scenes-v1, so it is read as a fallback, under the same
 *  read-only rule. */
const LEGACY_SCENES_KEY_PRERENAME = 'lumen-scenes-v1';

/**
 * The user's scenes from the legacy scene store, for the one-time migration
 * notice.
 *
 * !!! READ-ONLY. NEVER WRITE OR DELETE THESE KEYS. !!!
 *
 * gobo-scenes-v1 (and its lumen-* predecessor, and the sibling
 * gobo-active-scene-v1 / gobo-scene-meta-v1) hold work that exists only
 * in this browser. There is no server copy to restore from. If the
 * buffer code has a bug, those keys are all that stands between the user
 * and losing months of work, so they are left as they are. Do not "clean
 * up" after the migration notice is dismissed; dismissing the notice is
 * not evidence the user saved anything.
 *
 * Returns [] for absent, empty, or malformed data. A broken blob shows up
 * as "nothing to migrate" in the notice rather than as a boot failure.
 */
export function listLegacyScenes(): Array<{ name: string; code: string }> {
  const raw = readKey(LEGACY_SCENES_KEY) ?? readKey(LEGACY_SCENES_KEY_PRERENAME);
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  // Must be a plain object of name → code. Arrays and primitives parse
  // fine as JSON but are not a scene map.
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const out: Array<{ name: string; code: string }> = [];
  for (const [name, code] of Object.entries(parsed as Record<string, unknown>)) {
    // Skip only the entries whose value is mangled: one bad key should not
    // hide the rest of the user's scenes.
    if (typeof code === 'string') out.push({ name, code });
  }
  // Sorted so the notice lists the same scenes in the same order every
  // time it is rendered; object key order is not something to rely on.
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** Whether the user has already dealt with the migration notice. Stored
 *  under a new key so the dismissal itself never touches legacy data. */
export function legacyNoticeDismissed(): boolean {
  return readKey(LEGACY_NOTICE_KEY) === '1';
}

/** Dismiss the migration notice permanently. Does not remove, alter or
 *  even read the legacy scenes; that data stays put (see
 *  listLegacyScenes). */
export function dismissLegacyNotice(): void {
  writeKey(LEGACY_NOTICE_KEY, '1');
}
