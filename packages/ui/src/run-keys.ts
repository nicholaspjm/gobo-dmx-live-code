/**
 * Which key presses mean run, stop, tap, sync, save and open.
 *
 * Kept apart from the listeners in main.ts so the rules can be tested: they
 * decide whether a rig goes dark, and they differ by platform and layout.
 */

/** The parts of a KeyboardEvent the rules read. */
export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  repeat: boolean;
}

/**
 * 'run' is either Enter chord; the listener reads shift to tell them apart.
 *
 * Literal ctrl, matching the editor's 'Ctrl-' bindings, and cmd+enter, which is
 * what a hand on a Mac tries first. Alt as well, for Strudel's alt+enter and alt+., but never both,
 * because Windows sends ctrl+alt for AltGr, which types characters.
 */
export function runKey(e: KeyPress): 'run' | 'stop' | null {
  if (e.metaKey && !e.ctrlKey && !e.altKey && e.key === 'Enter') return 'run';
  const alt = e.altKey && !e.ctrlKey;
  if (e.metaKey || (!e.ctrlKey && !alt) || (e.ctrlKey && e.altKey)) return null;
  if (e.key === 'Enter') return 'run';
  // Space is read off `code` as well, because a keyboard layout can put a
  // different character on that key. Alt+Space is not a stop: it is the
  // window menu on Windows and a non-breaking space on a Mac.
  // Option+. types ≥ on a US Mac, so that is read as a period. The physical
  // key is not used: on other layouts it types something a scene may need.
  if (e.key === '.' || (alt && e.key === '≥')) return 'stop';
  if (!alt && (e.key === ' ' || e.code === 'Space')) return 'stop';
  return null;
}

/** Cmd+. and cmd+space, which stop too, on a Mac. */
export function isMetaStop(e: KeyPress): boolean {
  if (!e.metaKey) return false;
  return e.key === '.' || e.key === ' ' || e.code === 'Space';
}

/**
 * Whether this is the keyboard repeating a held run or stop key.
 *
 * Held keys repeat after half a second or so. Under 'freeze' a second stop is
 * the blackout, so a repeat counted as a press would darken a rig somebody
 * meant to hold, and a held ctrl+enter would run the scene thirty times a
 * second.
 */
export function isHeldRunKey(e: KeyPress): boolean {
  return e.repeat && (runKey(e) !== null || isMetaStop(e));
}

/** What a US Mac types for option and the letters below. */
const US_MAC_OPTION: Readonly<Record<string, string>> = { '†': 't', 'ß': 's' };

/**
 * Alt+T taps the tempo and alt+S puts the count back to one.
 *
 * Alt, because the hands are in the editor when the music changes and a bare
 * letter is typed there. Never with ctrl, which is how Windows sends AltGr.
 * A Latin letter is taken as typed, so Dvorak keeps its own T. Anything else,
 * which is what option makes on a Mac, is read by its place on the keyboard.
 */
export function tempoKey(e: KeyPress & { shiftKey: boolean }): 'tap' | 'sync' | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const latin = /^[a-z]$/i.test(e.key);
  const letter = latin ? e.key.toLowerCase() : US_MAC_OPTION[e.key] ?? e.code.replace(/^Key/, '').toLowerCase();
  return letter === 't' ? 'tap' : letter === 's' ? 'sync' : null;
}

/**
 * Save and open, which the browser would otherwise take as being about the
 * web page.
 *
 * Ctrl+S or cmd+S saves. Open is ctrl+O, except on a Mac, where ctrl+O splits
 * the line in every text field and cmd+O is what opens a file. With shift, both
 * are the browser's own.
 *
 * On a Cyrillic or Greek layout the key types no Latin letter, so there it is
 * read by its place on the keyboard, as the browser reads its own shortcuts.
 */
export function fileKey(e: KeyPress & { shiftKey: boolean }, mac: boolean): 'save' | 'open' | null {
  if (e.altKey || e.shiftKey || e.ctrlKey === e.metaKey) return null;
  if (e.metaKey && !mac) return null;            // the Windows key
  const latin = e.key.length === 1 && e.key.charCodeAt(0) < 0x80;
  const key = latin ? e.key.toLowerCase() : e.code.replace(/^Key/, '').toLowerCase();
  if (key === 's') return 'save';
  if (key === 'o' && (e.metaKey || !mac)) return 'open';
  return null;
}
