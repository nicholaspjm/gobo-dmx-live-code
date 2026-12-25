/**
 * What kind of device this is, where that decides which outputs can work.
 *
 * Read from the browser's own description of itself, because there is nothing
 * to test for: a phone gives no sign that it cannot run the connector until
 * somebody has downloaded it.
 */

interface Described {
  userAgent: string;
  maxTouchPoints?: number;
}

const here = (): Described => (typeof navigator === 'undefined' ? { userAgent: '' } : navigator);

/** A phone or a tablet, which cannot run the connector or open a USB box. */
export function isHandheld(nav: Described = here()): boolean {
  if (/Android|iPhone|iPad|iPod/i.test(nav.userAgent)) return true;
  // An iPad says it is a Mac. No Mac has a touch screen.
  return /Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1;
}

/** Safari on a Mac. Chrome and Edge say Safari as well. */
export function isMacSafari(nav: Described = here()): boolean {
  return /Macintosh.*Version\/\S+ Safari\//.test(nav.userAgent) && !isHandheld(nav);
}

/** A Mac, or an iPad or iPhone with a keyboard: cmd is the key for commands. */
export function hasCmdKey(nav: Described = here()): boolean {
  return /Mac OS X/.test(nav.userAgent);
}
