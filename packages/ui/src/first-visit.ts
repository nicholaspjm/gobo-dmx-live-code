/**
 * Whether to explain what gobo is.
 *
 * Somebody who has never run a scene here gets a line or two where the lamps
 * will appear. The first run puts lamps there instead, and that is the end of
 * it. A browser that already holds a scene from before this existed belongs to
 * somebody who knows.
 */

import { BUFFER_KEY } from './buffer.js';

const FIRST_VISIT_KEY = 'gobo-first-visit-v1';

let _pending = false;

/** Call before loadBuffer(), which writes a scene into an empty browser. */
export function noteVisit(): void {
  try {
    const seen = localStorage.getItem(FIRST_VISIT_KEY);
    _pending = seen === 'waiting' || (seen === null && localStorage.getItem(BUFFER_KEY) === null);
    // Kept, so a refresh before the first run does not lose the explanation.
    if (_pending) localStorage.setItem(FIRST_VISIT_KEY, 'waiting');
  } catch {
    // No storage to ask. The line goes at the first run of each visit.
    _pending = true;
  }
}

export function isFirstVisit(): boolean {
  return _pending;
}

/** A scene has run. */
export function endFirstVisit(): void {
  if (!_pending) return;
  _pending = false;
  try { localStorage.setItem(FIRST_VISIT_KEY, 'done'); } catch { /* asked again next visit */ }
}
