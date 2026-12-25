/** Opening with no internet, and never getting an old gobo or half of one. */
import { runInNewContext } from 'node:vm';
import { afterEach, describe, it, expect, vi } from 'vitest';

import { offlinePaths, serviceWorker } from '../offline-files.js';
import { keepOffline } from './offline.js';

const FILES = ['index.html', 'assets/app-abc.js', 'favicon.svg', 'docs/faq/index.html', 'og.png'];
const SITE = 'https://gobolive.cc';

/** A browser with caches that outlive a worker, and a network that can go. */
function browser() {
  const stores = new Map<string, Map<string, string>>();
  const path = (r: string | { url: string }): string => new URL(typeof r === 'string' ? r : r.url, SITE).pathname;
  const net = {
    files: new Map<string, string>(),
    mode: 'up' as 'up' | 'down' | 'slow' | 'broken',
    fetch: vi.fn((r: string | { url: string }) => {
      if (net.mode === 'down') return Promise.reject(new Error('offline'));
      if (net.mode === 'slow') return new Promise(() => {});
      const body = net.files.get(path(r));
      return Promise.resolve({ status: net.mode === 'broken' ? 503 : body === undefined ? 404 : 200, body });
    }),
  };
  const open = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    const match = (r: string): Promise<unknown> =>
      Promise.resolve(store.has(path(r)) ? { status: 200, body: store.get(path(r)), text: async () => store.get(path(r)) } : undefined);
    return {
      match,
      async addAll(requests: Array<{ url: string }>) {
        const got = await Promise.all(requests.map(async (r) => [path(r), await net.fetch(r)] as const));
        for (const [p, r] of got) if ((r as { status: number }).status !== 200) throw new Error(`no ${p}`);
        for (const [p, r] of got) store.set(p, (r as { body: string }).body);
      },
    };
  };
  const caches = {
    open: (name: string) => Promise.resolve(open(name)),
    keys: () => Promise.resolve([...stores.keys()]),
    delete: (name: string) => Promise.resolve(stores.delete(name)),
    async match(r: string) {
      for (const name of stores.keys()) {
        const hit = await open(name).match(r);
        if (hit !== undefined) return hit;
      }
      return undefined;
    },
  };

  /** Publish a build and have the browser take it, as it does on a visit. */
  async function release(name: string, page?: string) {
    const files = FILES.map((f) => f.replace('abc', name));
    net.files = new Map(files.map((f) => [f === 'index.html' ? '/' : `/${f.replace('index.html', '')}`, `${name}: ${f}`]));
    if (page !== undefined) net.files.set('/', page);
    const handlers: Record<string, (e: unknown) => void> = {};
    const source = serviceWorker(files, (f) => Buffer.from(net.files.get(offlinePaths([f])[0]) ?? ''));
    runInNewContext(source, {
      URL, Promise, Math, caches,
      // Looked up when called, so a test can put its own clock in.
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
      fetch: net.fetch,
      Request: class { url: string; constructor(p: string) { this.url = new URL(p, SITE).href; } },
      self: {
        location: { origin: SITE },
        addEventListener: (type: string, fn: (e: unknown) => void) => { handlers[type] = fn; },
        skipWaiting: () => Promise.resolve(),
        clients: { claim: () => Promise.resolve() },
      },
    });
    for (const type of ['install', 'activate']) {
      let done: Promise<unknown> = Promise.resolve();
      handlers[type]({ waitUntil: (p: Promise<unknown>) => { done = p; } });
      await done;
    }
    return async (url: string, mode = 'no-cors', method = 'GET'): Promise<unknown> => {
      let answer: Promise<unknown> | undefined;
      handlers.fetch({
        request: { url: new URL(url, SITE).href, mode, method },
        respondWith: (p: Promise<unknown>) => { answer = p; },
      });
      return answer === undefined ? 'left alone' : ((await answer) as { body?: string }).body;
    };
  }
  return { net, release, stores };
}

describe('the copy of gobo kept in the browser', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('opens with no internet, share links and docs included', async () => {
    const b = browser();
    const get = await b.release('one');
    b.net.mode = 'down';
    expect(await get('/', 'navigate')).toBe('one: index.html');
    expect(await get('/?utm=x', 'navigate')).toBe('one: index.html');
    expect(await get('/docs/faq/', 'navigate')).toBe('one: docs/faq/index.html');
    expect(await get('/assets/app-one.js')).toBe('one: assets/app-one.js');
  });

  it('takes a page from the network whenever there is one', async () => {
    const b = browser();
    const get = await b.release('one');
    b.net.files.set('/', 'newer');
    expect(await get('/', 'navigate')).toBe('newer');
  });

  it('gives up on a connection that goes nowhere, or a site that is down', async () => {
    const b = browser();
    const get = await b.release('one');
    b.net.mode = 'broken';
    expect(await get('/', 'navigate')).toBe('one: index.html');
    vi.useFakeTimers();
    b.net.mode = 'slow';
    const answer = get('/', 'navigate');
    await vi.advanceTimersByTimeAsync(3000);
    expect(await answer).toBe('one: index.html');
  });

  it('still has the parts of the last version, for a tab opened on it', async () => {
    const b = browser();
    await b.release('one');
    const get = await b.release('two');
    expect(await get('/assets/app-one.js')).toBe('one: assets/app-one.js');
    expect(await get('/favicon.svg')).toBe('two: favicon.svg');
    await b.release('three');
    expect(b.stores.size).toBe(2);
  });

  it('is not used when it did not all arrive', async () => {
    const b = browser();
    await b.release('one');
    b.net.mode = 'down';
    await expect(b.release('two')).rejects.toThrow();
  });

  it('keeps out of the way of the connector, and of anything sent', async () => {
    const get = await browser().release('one');
    expect(await get('http://localhost:3001/health')).toBe('left alone');
    expect(await get('/', 'no-cors', 'POST')).toBe('left alone');
    expect(await get('/og.png')).toBe('left alone');
  });

  it('is not used when the page came from another build', async () => {
    const b = browser();
    await b.release('one');
    await expect(b.release('two', '<script src="/assets/app-one.js">')).rejects.toThrow(/another build/);
    expect(b.stores.size).toBe(1);
  });

  it('takes a file that keeps its name from the network, like the page it goes with', async () => {
    const b = browser();
    const get = await b.release('one');
    b.net.files.set('/favicon.svg', 'newer');
    expect(await get('/favicon.svg')).toBe('newer');
    b.net.mode = 'down';
    expect(await get('/favicon.svg')).toBe('one: favicon.svg');
  });

  it('has a new version when any file changes, and only then', () => {
    const make = (body: string): string => serviceWorker(FILES, () => Buffer.from(body));
    expect(make('a')).toBe(make('a'));
    expect(make('a')).not.toBe(make('b'));
  });
});

describe('asking for the copy', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** A page running /assets/`mine`, on a site whose front page is now `next`. */
  function page(mine: string, next: string | null) {
    const on: Record<string, () => void> = {};
    const register = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { serviceWorker: { register, addEventListener: (t: string, f: () => void) => { on[t] = f; } } });
    vi.stubGlobal('document', { readyState: 'complete', querySelector: () => ({ getAttribute: () => `/assets/${mine}` }) });
    vi.stubGlobal('fetch', () => (next === null
      ? Promise.reject(new Error('offline'))
      : Promise.resolve({ ok: true, text: async () => `<script src="/assets/${next}">` })));
    return { register, takeOver: async () => { on.controllerchange(); await new Promise((r) => { setTimeout(r); }); } };
  }

  it('does without in a browser that has no such thing', () => {
    vi.stubGlobal('navigator', {});
    expect(() => keepOffline(() => {})).not.toThrow();
  });

  it.each([
    ['app-two.js', 1], ['app-one.js', 0], [null, 0],
  ])('mentions a new version only when a refresh would bring one (%s)', async (next, times) => {
    const said = vi.fn();
    const p = page('app-one.js', next);
    keepOffline(said);
    expect(p.register).toHaveBeenCalledWith('/sw.js');
    await p.takeOver();
    expect(said).toHaveBeenCalledTimes(times);
  });
});
