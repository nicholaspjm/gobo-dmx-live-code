/**
 * What lets gobo open with no internet, at a venue say, once it has been opened
 * before. offline-files.ts fills in the two constants and writes it as /sw.js.
 *
 * The network always comes first for a page, so with a connection nobody runs
 * an old gobo. The rules that matter:
 *
 *   - A cache holds one build, whole: a page and the files that go with it.
 *     A build that did not download completely, or came partly from another
 *     one because a deploy was still spreading, is never used.
 *   - The build before is kept, because a tab opened on it is still running,
 *     and asks for parts of it later: the formatter is only fetched when used.
 *   - It never reloads anything. A reload in the middle of a set takes the
 *     lights down.
 */

const VERSION = '__VERSION__';
const FILES = __FILES__;

const CACHE = `gobo-${VERSION}`;
const KEEP = 2;
/** How long to wait on a bad connection before opening the copy kept here. */
const PATIENCE_MS = 3000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Files under /assets/ are named after their contents, so a copy the
    // browser has already is the right one. The others have to be asked for.
    try {
      await cache.addAll(FILES.map((path) =>
        new Request(path, { cache: path.startsWith('/assets/') ? 'default' : 'reload' })));
      const html = await (await cache.match('/')).text();
      const parts = html.match(/\/assets\/[\w.-]+/g) ?? [];
      if (!parts.every((path) => FILES.includes(path))) throw new Error('that page is from another build');
    } catch (err) {
      // An empty one left behind would count as the build to keep.
      await caches.delete(CACHE);
      throw err;                                  // the browser tries again on a later visit
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // In the order they were made.
    const ours = (await caches.keys()).filter((name) => name.startsWith('gobo-') && name !== CACHE);
    await Promise.all(ours.slice(0, Math.max(0, ours.length - (KEEP - 1))).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // The connector and TouchDesigner are other addresses, and none of this.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/assets/')) event.respondWith(file(request, url));
  else if (request.mode === 'navigate' || FILES.includes(url.pathname)) event.respondWith(page(request, url));
});

/** A page, or a file whose name stays the same when it changes: from the
 *  network, or the copy here if that fails or drags. */
async function page(request, url) {
  const kept = await (await caches.open(CACHE)).match(url.pathname);
  const fresh = fetch(request);
  if (kept === undefined) return fresh;
  let timer;
  const patience = new Promise((resolve) => { timer = setTimeout(() => resolve(kept), PATIENCE_MS); });
  try {
    return await Promise.race([fresh.then((r) => (r.status >= 500 ? kept : r)), patience]);
  } catch {
    return kept;
  } finally {
    clearTimeout(timer);
  }
}

/** A file named after its contents, so it means the same in any build: from
 *  this one, or the one a tab was opened on, or the network. */
async function file(request, url) {
  const own = await (await caches.open(CACHE)).match(url.pathname);
  if (own !== undefined) return own;
  return (await caches.match(url.pathname)) ?? fetch(request);
}
