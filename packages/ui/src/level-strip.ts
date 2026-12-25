/**
 * Which universe the level strip shows, and which ones it offers.
 *
 * The strip has room for one universe of 512 levels. It shows the lowest the
 * scene uses until another is picked, and a picked one stays picked for as
 * long as the scene uses it. DOM-free, so the rules can be tested.
 */

/**
 * Every universe worth offering, lowest first: those with a pattern on them,
 * and those with a light patched, which may be dark because nothing drives it
 * yet. `except` is the universe the page itself is lit from.
 */
export function stripUniverses(active: number[], patched: number[], except: number): number[] {
  return [...new Set([...active, ...patched])]
    .filter((u) => u !== except)
    .sort((a, b) => a - b);
}

/** The one to show. */
export function shownUniverse(offered: number[], picked: number | null): number {
  if (picked !== null && offered.includes(picked)) return picked;
  return offered[0] ?? 0;
}

/**
 * The universe a USB box is sent, for a scene that does not name one: the
 * lowest it drives. A stopped rig drives none, and the box goes on with the one
 * it had, or it would be sent another universe's zeros and swing its heads.
 */
export function createBoxUniverse(): (active: number[]) => number {
  let last = 0;
  return (active) => {
    if (active.length > 0) last = shownUniverse(active, null);
    return last;
  };
}

/** Whether a row that scrolls sideways has something past its right edge. The
 *  few pixels of slack absorb browser zoom, which leaves fractions behind. */
export function hasMoreRight(el: { scrollWidth: number; clientWidth: number; scrollLeft: number }): boolean {
  return el.scrollWidth - el.clientWidth - el.scrollLeft > 4;
}
