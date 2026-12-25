/**
 * Keeping the computer awake while the rig is lit.
 *
 * A scene can run for hours with nobody touching the keyboard. A computer that
 * goes to sleep takes the page and the bridge with it, and the rig keeps
 * whatever it was last told.
 */

/** A scene can be dark for a while between two looks and still be running. */
export const AWAKE_AFTER_DARK_MS = 5 * 60 * 1000;

export interface AwakeOpts {
  /** Stop the computer sleeping. Returns something `release` understands. */
  hold: () => number;
  release: (id: number) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** Returns what to call when the rig lights, and when it goes dark. */
export function createAwake(opts: AwakeOpts): (driving: boolean) => void {
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let held: number | null = null;
  let letGo: unknown = null;

  return (driving) => {
    if (letGo !== null) {
      clearTimer(letGo);
      letGo = null;
    }
    if (driving) {
      held ??= opts.hold();
    } else if (held !== null) {
      letGo = setTimer(() => {
        letGo = null;
        if (held !== null) opts.release(held);
        held = null;
      }, AWAKE_AFTER_DARK_MS);
    }
  };
}
