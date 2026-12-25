/**
 * Keeping a copy of gobo in the browser, so it opens with no internet.
 *
 * The work is in service-worker.js. This asks for it, and main.ts calls it on
 * the website only: a page served from this computer needs no copy, and one
 * kept there would get in the way of whoever is working on gobo.
 */

/** Whether the gobo a refresh would open is not the one on this page. The
 *  script is named after its contents, so its address tells. */
async function isAnother(): Promise<boolean> {
  const mine = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  if (!mine) return false;
  try {
    const next = await fetch('/', { cache: 'no-cache' });
    return next.ok && !(await next.text()).includes(mine);
  } catch {
    return false;
  }
}

/** `onNewVersion` is called when a newer gobo is ready for the next refresh. */
export function keepOffline(onNewVersion: () => void): void {
  const workers = (globalThis.navigator as Navigator | undefined)?.serviceWorker;
  if (workers === undefined) return;
  // A page usually comes from the network, so when a new copy takes over it is
  // often the version already on screen. Only another one is worth a word.
  workers.addEventListener('controllerchange', () => {
    void isAnother().then((yes) => { if (yes) onNewVersion(); });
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
