/**
 * Keeping a copy of gobo in the browser, so it opens with no internet.
 *
 * The work is in service-worker.js. This asks for it, and main.ts calls it on
 * the website only: a page served from this computer needs no copy, and one
 * kept there would get in the way of whoever is working on gobo.
 */

/** `onNewVersion` is called when a newer gobo is ready for the next refresh. */
export function keepOffline(onNewVersion: () => void): void {
  const workers = (globalThis.navigator as Navigator | undefined)?.serviceWorker;
  if (workers === undefined) return;
  // With none in charge yet, the first one to take over is this same version.
  let had = workers.controller !== null;
  workers.addEventListener('controllerchange', () => {
    if (had) onNewVersion();
    had = true;
  });
  // After the page is up. It fetches a couple of megabytes, and the first run
  // should not wait behind that.
  const ask = (): void => {
    workers.register('/sw.js').catch((err: unknown) => {
      // Private windows and some settings refuse. gobo works without it.
      console.log(`[gobo] no copy kept for offline use: ${(err as Error).message}`);
    });
  };
  if (document.readyState === 'complete') ask();
  else window.addEventListener('load', ask, { once: true });
}
