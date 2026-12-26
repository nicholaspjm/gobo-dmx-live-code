/**
 * Scene files: save the working buffer to disk, read one back.
 *
 * The editor holds a single working buffer that autosaves to the browser.
 * That covers a refresh, but the copy still lives in one origin on one
 * machine and a cleared cache loses it. A file is the durable copy the user
 * owns, can open in the editor they already use, and can back up.
 *
 * A saved scene is the code and nothing else, written as a `.js` file.
 *
 * A JSON envelope would escape the source into a single unreadable line, and
 * the file could not be read, edited, diffed or syntax-highlighted outside
 * gobo. The name is the filename, the save time is the file's own mtime, and
 * plain code has no format to version. `.js` because the content is
 * JavaScript, so editors highlight it and formatters and diffs understand it.
 *
 * Opening also accepts the legacy JSON envelope (name, code, timestamp) that
 * builds up to 0.2.0 wrote (see readLegacyEnvelope). The decision is made on
 * CONTENT, not on the extension, so a `.gobo` file someone renamed still
 * opens and a `.js` file that happens to hold an old envelope still restores
 * its name. Anything else is raw code, named after the file it came from.
 */

/**
 * On-disk shape of a scene saved by builds up to 0.2.0. READ ONLY: nothing
 * writes this shape; it exists so those files still open.
 */
export interface LegacySceneFile {
  goboScene: 1;
  name: string;
  code: string;
  savedAt: string;
}

/** The only envelope version that ever shipped. */
const LEGACY_SCENE_FILE_VERSION = 1;

const FILE_EXTENSION = '.js';

/** Extensions offered in the picker. `.gobo` is here for files written by
 *  builds up to 0.2.0; `.txt` because people paste sets into scratch files. None of
 *  them are trusted: parseSceneText decides on content. */
const ACCEPTED_EXTENSIONS = '.js,.txt,.gobo';

/**
 * Extensions stripped when deriving a scene name from a filename. Anchored to
 * the end and matched once, so only the LAST one goes: `act 2.5 final.js`
 * opens as `act 2.5 final`, not as `act 2`. A known list rather than
 * "everything after the last dot", so a scene called `ultratronics 11.2`
 * keeps its name even with no extension on the file.
 */
const KNOWN_EXTENSIONS = /\.(gobo|js|mjs|txt|json)$/i;

/**
 * Path separators plus the printable characters Windows forbids in a
 * filename. Replaced with a space rather than deleted so `a/b` reads as
 * `a b` instead of collapsing to `ab`. Control codes are handled separately
 * by stripControlChars().
 */
const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*]/g;

/** Windows refuses these as filenames whatever the extension. */
const RESERVED_FILENAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Filenames are capped well under the ~255-byte limit so there is room for
 *  the extension plus whatever " (1)" suffix the browser adds on collision. */
const MAX_FILENAME_BASE = 64;

/** Scene names are shown on the status bar, so a pasted essay gets trimmed. */
const MAX_SCENE_NAME = 80;

const FALLBACK_FILENAME = 'scene';
const FALLBACK_SCENE_NAME = 'untitled';

/** What a save suggests until the scene has a file, or an example, to be called after. */
export const DEFAULT_SCENE_NAME = 'gobo-scene';

/** Everything ahead of the first line of code: blank lines and comments. */
export const LEADING_COMMENTS = /^(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/;

/**
 * The title a scene gives itself, or '' when it has none.
 *
 * Written as Strudel writes it, in a comment at the top: `// @title Night
 * drive`, or `// "Night drive"`. It names the browser tab, and the file the
 * first time the scene is saved.
 */
export function sceneTitle(code: string): string {
  const head = LEADING_COMMENTS.exec(code)?.[0] ?? '';
  const tagged = /@title[ \t]+([^\n@]*)/.exec(head)?.[1].replace(/\*\/.*$/, '');
  return cleanSceneName(tagged ?? /^\s*\/[/*]\s*"([^"\n]+)"/.exec(head)?.[1]);
}

// ─── Save ────────────────────────────────────────────────────────────────────

/**
 * A file somebody picked in the save dialog, which can be written to again.
 * The parts used here of what only Chromium has, and TypeScript's DOM types
 * leave out.
 */
export interface SceneFile {
  name: string;
  getFile(): Promise<{ lastModified: number }>;
  createWritable(): Promise<{ write(text: string): Promise<void>; close(): Promise<void> }>;
}

/** A file gobo has written the scene to. */
export interface WrittenFile {
  handle: SceneFile;
  /** Its modification time just after that. A later one means something else
   *  has written to it since. */
  modified: number;
}
type SavePicker = (opts: {
  suggestedName: string;
  types: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<SceneFile>;

/** What became of a save. */
export interface SavedScene {
  /** The file's name without its extension, to suggest at the next save. */
  name: string;
  filename: string;
  /** The file, to write to again. Null for a download, which is handed to the
   *  browser and never heard of again. */
  file: WrittenFile | null;
}

/**
 * Save the scene to a file. Null when the person closed the dialog.
 *
 * The scene has no name on screen, so this is where it gets one: Chrome and
 * Edge, and the desktop app, ask what to call the file and where to put it.
 * The other browsers have no such dialog for a page, and download it under
 * `name`.
 *
 * `last` is the file the same scene was saved to before. It is written to
 * without asking. The dialog comes up if that no longer works, or if the file
 * has been changed outside gobo, which writing to it would undo.
 *
 * Rejects when a file was chosen and could not be written. It does not fall
 * back to a download then, which would look like the save that was asked for.
 */
export async function saveSceneFile(
  name: string, code: string, last: WrittenFile | null = null,
): Promise<SavedScene | null> {
  if (last !== null) {
    try {
      if ((await last.handle.getFile()).lastModified <= last.modified) {
        return await writeScene(last.handle, code);
      }
    } catch {
      // Moved, deleted or locked since. Ask where to put it instead.
    }
  }
  const filename = sceneFilename(name);
  const picker = (globalThis as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (picker) {
    let file: SceneFile | null = null;
    try {
      file = await picker.call(globalThis, {
        suggestedName: filename,
        types: [{ description: 'gobo scene', accept: { 'text/javascript': [FILE_EXTENSION] } }],
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') return null;
      // Refused by a policy, or because the page is inside another one. The
      // download below still works.
    }
    if (file !== null) return writeScene(file, code);
  }
  downloadScene(name, code);
  return { name, filename, file: null };
}

/** Write the scene over what the file holds. The old text stays until the new
 *  is complete, because the browser swaps them on close(). */
async function writeScene(file: SceneFile, code: string): Promise<SavedScene> {
  const out = await file.createWritable();
  await out.write(code);
  await out.close();
  // Not knowing the time is no reason to call the save a failure. The next one
  // asks, because every file is newer than 0.
  const modified = await file.getFile().then((f) => f.lastModified, () => 0);
  return {
    name: sceneNameFromFilename(file.name),
    filename: file.name,
    file: { handle: file, modified },
  };
}

/**
 * Write the buffer to a `.js` file and hand it to the browser's downloader.
 *
 * The blob is the code verbatim, with no envelope, no re-indentation and no
 * trailing newline added. What the user sees in the editor is what lands in
 * the file, byte for byte. `name` only decides what the file is called.
 *
 * Fire-and-forget: there is no way to observe whether the user kept the file,
 * so callers should treat the call itself as the save point.
 */
export function downloadScene(name: string, code: string): void {
  // charset is spelled out because the code may carry non-ASCII (fixture
  // labels, comments) and a downloaded file has no page encoding to inherit.
  const blob = new Blob([code], { type: 'text/javascript;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sceneFilename(name);
  // Appended before clicking: a detached anchor's click is ignored by Firefox.
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking synchronously can cancel the download before the browser has
  // finished reading the blob, so defer past the point where it has started.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Turn a scene name into a filename that is legal on Windows, macOS and
 * Linux: no path separators (a name containing `/` must not be able to steer
 * where the file lands), none of the characters Windows rejects, no control
 * codes, no trailing dot or space, not a reserved device name, and not
 * absurdly long. Falls back to a generic name when nothing usable survives.
 *
 * The name lives ONLY in the filename, so this function and
 * sceneNameFromFilename() are a matched pair, and they must settle.
 * Sanitising can rename a scene once (`50/50` saves as
 * `50 50.js` and reopens as `50 50`), but re-saving that reopened name
 * produces the identical filename, so a name cannot drift further on every
 * save/open cycle. Every rewrite is visible to the user, in the filename
 * they were just handed.
 *
 * Exported for tests, and for main.ts to tell the user which file it wrote.
 */
export function sceneFilename(name: string): string {
  let base = stripControlChars(String(name ?? ''))
    .replace(ILLEGAL_FILENAME_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (base.length > MAX_FILENAME_BASE) base = base.slice(0, MAX_FILENAME_BASE).trim();

  // Windows silently drops a trailing dot or space, which turns "v1." into a
  // name that doesn't match what the user typed. Trim after the length cap so
  // a truncation that lands on a dot is caught too.
  base = base.replace(/[. ]+$/, '');

  // `con.js` is unopenable on Windows: the OS resolves it to the console
  // device. Suffixing is friendlier than falling back to a generic name.
  if (RESERVED_FILENAMES.test(base)) base = `${base}-scene`;

  if (!base) base = FALLBACK_FILENAME;

  return base + FILE_EXTENSION;
}

// ─── Open ────────────────────────────────────────────────────────────────────

export type ParsedScene =
  | { ok: true; name: string; code: string }
  | { ok: false; reason: string };

/**
 * Parse the text of an opened file. Never throws; every failure comes back
 * as `{ ok: false, reason }` with a sentence the UI can show verbatim.
 *
 * Raw code is the normal path; the legacy envelope is also read. Decided by
 * content, never by the extension:
 *
 *   - Parses as a JSON object carrying a `goboScene` key → an envelope from
 *     an older build, validated before use. A wrong version or a
 *     missing/non-string `code` is an error, because the file is claiming to
 *     be something it isn't and silently loading it as source would drop a
 *     wall of JSON into the editor.
 *   - Anything else → the whole text is the code, and the name comes from the
 *     filename minus its extension. This includes JSON that is *not* an
 *     envelope: a scene is JavaScript, and `{ a: 1 }` is a legal program.
 */
export function parseSceneText(text: string, filename: string): ParsedScene {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, reason: 'That file is empty.' };
  }

  const read = readLegacyEnvelope(text);
  if (read.kind === 'invalid') return { ok: false, reason: read.reason };
  if (read.kind === 'envelope') {
    // A missing or non-string name is not worth rejecting the file over.
    // The filename is a good name and the code is what matters.
    return {
      ok: true,
      name: cleanSceneName(read.name) || sceneNameFromFilename(filename),
      code: read.code,
    };
  }
  return { ok: true, name: sceneNameFromFilename(filename), code: text };
}

/** A scene read from a file. */
export interface OpenedScene {
  /** The file's name without its extension. */
  name: string;
  filename: string;
  code: string;
}

/**
 * Show a file picker and read the chosen scene. Resolves `null` when the
 * user cancels.
 *
 * REJECTS (rather than resolving null) when a file was chosen but isn't a
 * scene that can be opened. The rejection message is the reason from
 * parseSceneText, ready to show. Callers must try/catch: `null` means "user
 * changed their mind, say nothing", a throw means "tell them why it failed".
 */
export async function openSceneFile(): Promise<OpenedScene | null> {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ACCEPTED_EXTENSIONS;
  input.style.display = 'none';
  // Some browsers ignore .click() on an element outside the document.
  document.body.appendChild(input);

  let file: File | null;
  try {
    file = await pickFile(input);
  } finally {
    input.remove();
  }
  return file === null ? null : readSceneFile(file);
}

/** Read one file as a scene. Rejects with a message to show when it is not one. */
export async function readSceneFile(file: Pick<File, 'name' | 'text'>): Promise<OpenedScene> {
  const result = parseSceneText(await file.text(), file.name);
  if (!result.ok) throw new Error(result.reason);
  return { name: result.name, filename: file.name, code: result.code };
}

/** What a file dropped on the page has to end in. The picker above only
 *  suggests its extensions; a drop has no picker to suggest them. */
const DROPPED_SCENE = /\.(js|mjs|txt|gobo)$/i;

/**
 * Read the scene among files dropped on the page, or reject with why there is
 * none. Judged by name before anything is read: a dropped video would
 * otherwise be read into memory whole and put in the editor as text.
 */
export async function readDroppedScene(files: ReadonlyArray<Pick<File, 'name' | 'text'>>): Promise<OpenedScene> {
  const file = files.find((f) => DROPPED_SCENE.test(f.name));
  if (file) return readSceneFile(file);
  const name = files[0]?.name ?? 'that';
  throw new Error(/\.json$/i.test(name)
    ? `${name} is not a scene. A fixture file is imported on the fixtures tab.`
    : `${name} is not a scene. gobo opens .js, .txt and .gobo files.`);
}

/**
 * Grace period after the window regains focus before treating it as a
 * cancel. Generous because guessing wrong drops a file the user did pick,
 * which is worse than a second of nothing happening on a real cancel.
 */
const CANCEL_GRACE_MS = 1000;

/**
 * Open the picker and resolve the chosen File, or null if the user dismissed
 * the dialog.
 *
 * Detecting the dismissal is the awkward part: `<input type=file>` fires no
 * event at all on cancel in older engines. Two signals are used together:
 *
 *   1. The `cancel` event, which is unambiguous but only exists from Chrome
 *      113 / Firefox 109 / Safari 16.4, so it cannot be the only signal.
 *   2. Window focus. The picker is modal, so focus returns to the page only
 *      once it has closed; if no `change` has arrived a beat after that, the
 *      user picked nothing.
 *
 * Whichever fires first wins, and `settled` keeps the promise single-shot.
 * The File System Access API (`showOpenFilePicker`) reports cancellation
 * directly but is Chromium-only, so this path would still be needed for
 * every other browser: two implementations of one dialog.
 */
function pickFile(input: HTMLInputElement): Promise<File | null> {
  return new Promise((resolve) => {
    let settled = false;

    const finish = (file: File | null): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onFocus);
      resolve(file);
    };

    const onFocus = (): void => {
      window.setTimeout(() => finish(null), CANCEL_GRACE_MS);
    };

    input.addEventListener('change', () => finish(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => finish(null), { once: true });

    input.click();
    // Registered after the click so the click itself can't be mistaken for
    // the picker closing.
    window.addEventListener('focus', onFocus);
  });
}

// ─── Internals ───────────────────────────────────────────────────────────────

type EnvelopeRead =
  | { kind: 'envelope'; name: unknown; code: string }
  | { kind: 'not-envelope' }
  | { kind: 'invalid'; reason: string };

/**
 * Decide whether `text` is a legacy scene envelope, and validate it if so.
 *
 * `goboScene` is the marker: presence of the KEY, not the extension, because
 * a legacy file may have been renamed since it was written. Once it is
 * there the file is claiming to be a scene file, so a problem from that point
 * on is an error rather than a reason to fall back to treating it as code.
 */
function readLegacyEnvelope(text: string): EnvelopeRead {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'not-envelope' }; // ordinary source code
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { kind: 'not-envelope' }; // a bare string / number / array literal
  }

  const env = parsed as Record<string, unknown>;
  if (!('goboScene' in env)) return { kind: 'not-envelope' }; // some other JSON

  if (env.goboScene !== LEGACY_SCENE_FILE_VERSION) {
    return {
      kind: 'invalid',
      reason:
        `This scene file says it is version ${describeVersion(env.goboScene)}, ` +
        `but the only scene-file format gobo ever wrote was version ${LEGACY_SCENE_FILE_VERSION}. ` +
        'Open it in a text editor and copy the code out.',
    };
  }
  if (typeof env.code !== 'string') {
    return {
      kind: 'invalid',
      reason: "This scene file is damaged: its 'code' is missing or isn't text.",
    };
  }
  return { kind: 'envelope', name: env.name, code: env.code };
}

/** Render a rejected version value for an error message. */
function describeVersion(value: unknown): string {
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value) ?? 'unknown';
}

/**
 * Replace C0 control codes and DEL with spaces.
 *
 * Done by code point rather than a regex character class, because control
 * characters in a source file are invisible to the next reader and a mangled
 * escape here would silently stop sanitising.
 */
function stripControlChars(value: string): string {
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 0x20 || code === 0x7f ? ' ' : ch;
  }
  return out;
}

/**
 * Normalise a scene name: no control codes, no runs of whitespace, trimmed,
 * length-capped. Returns '' when nothing usable is left, so callers can use
 * `||` to reach for their own fallback.
 *
 * Does NOT strip characters that are merely illegal in filenames. A scene
 * may be called "50/50", and sceneFilename() handles the filesystem's
 * objections at download time.
 */
function cleanSceneName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const cleaned = stripControlChars(value).replace(/\s+/g, ' ').trim();
  return cleaned.length > MAX_SCENE_NAME ? cleaned.slice(0, MAX_SCENE_NAME).trim() : cleaned;
}

/** Derive a scene name from the file's name: last path segment, known
 *  extension removed, normalised. The inverse of sceneFilename(); see the
 *  settling property documented there. */
function sceneNameFromFilename(filename: string): string {
  const base = String(filename ?? '').split(/[\\/]/).pop() ?? '';
  return cleanSceneName(base.replace(KNOWN_EXTENSIONS, '')) || FALLBACK_SCENE_NAME;
}
