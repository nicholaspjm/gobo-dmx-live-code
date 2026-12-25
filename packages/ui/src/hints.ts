/**
 * How to say "run" and "stop" to the person at this screen.
 *
 * A phone has no ctrl key, so a hint that names one is no help there. Anything
 * with a mouse or a trackpad gets the keys, a touch laptop included.
 */

export function isTouchOnly(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/**
 * For the middle of a sentence: `press ${runKeys()} to run it`.
 *
 * `swapped` is the "block on ctrl+enter" setting, which moves the whole scene
 * to the shifted chord.
 */
export function runKeys(touch = isTouchOnly(), swapped = false): string {
  if (touch) return '▶';
  return swapped ? 'ctrl+shift+enter' : 'ctrl+enter';
}

export function stopKeys(touch = isTouchOnly()): string {
  return touch ? '■' : 'ctrl+.';
}

/** The line the status bar waits on once the engine is ready. */
export function readyHint(touch = isTouchOnly(), swapped = false): string {
  return touch
    ? '▶ to run  ·  ■ to stop'
    : `${runKeys(false, swapped)} to run  ·  ctrl+space / ctrl+. to stop  ·  alt+m for minimal view`;
}

/** What the sim says in place of lamps on somebody's first visit. */
export function firstVisitLine(touch = isTouchOnly(), swapped = false): string {
  return 'gobo is live coding for stage lights: the code above drives the lamps that appear here. '
    + `Press ${runKeys(touch, swapped)} to run it, then change a colour or a number and run it again. `
    + 'No lights needed.';
}
