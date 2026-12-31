/** The docs on the site: every scene in them runs, and every link goes somewhere. */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, it, expect, vi } from 'vitest';

import { DOCS_PAGES, headingId, pageHtml, pathOf, renderMarkdown, siteLink, sitemap } from '../docs-pages.js';

const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert };
g.document ??= inert;

const read = (file: string): string => readFileSync(new URL(`../../../docs/${file}`, import.meta.url), 'utf8');
const scenes = (file: string): string[] => [...read(file).matchAll(/^```js scene\n([\s\S]*?)^```$/gm)].map((m) => m[1]);

const pages = new Map<string, string>();
let core: typeof import('@gobo/core');

beforeAll(async () => {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  core = await import('@gobo/core');
  await core.initStrudel();
  const { referenceHtml } = await import('./docs-page.js');
  for (const page of DOCS_PAGES) {
    const body = page.file === null ? referenceHtml() : await renderMarkdown(read(page.file), () => Promise.resolve('/#s1=x'));
    pages.set(pathOf(page.slug), pageHtml(page, body));
  }
}, 30_000);

describe('the docs pages', () => {
  it('have scenes that run, light something and have nothing to complain about', () => {
    const all = DOCS_PAGES.flatMap((p) => (p.file === null ? [] : scenes(p.file)));
    expect(all.length).toBeGreaterThan(5);
    for (const code of all) {
      const r = core.evalCode(code);
      expect(r, code).toEqual({ success: true });
      const lit = [0, 0.1, 0.3, 0.6].some((t) => { core.tick(t); return core.getUniverseBuffer(0).some((v) => v > 0); });
      expect(lit, code).toBe(true);
    }
  });

  it('and the README have scenes that run', () => {
    const all = scenes('../README.md');
    expect(all.length).toBeGreaterThan(2);
    for (const code of all) {
      expect(core.evalCode(code), code).toEqual({ success: true });
      expect(code).not.toContain('=>');
    }
  });

  it('have the rhythms the first page suggests', () => {
    for (const m of read('first-ten-minutes.md').matchAll(/^- `('.*?')`/gm)) {
      expect(core.evalCode(`const w = fixture(1, 'dim-rgb')\nw.color(red)\nw.dim(${m[1]})`), m[1]).toEqual({ success: true });
    }
  });

  it('never show a function being written', () => {
    for (const p of DOCS_PAGES) if (p.file !== null) for (const code of scenes(p.file)) expect(code).not.toContain('=>');
  });

  it('link to pages and headings that are there', () => {
    const missing: string[] = [];
    for (const [from, html] of pages) {
      const ids = (at: string): Set<string> => new Set([...(pages.get(at) ?? '').matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
      for (const [, href] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
        if (/^https?:/.test(href) || href === '/' || href.startsWith('/#')) continue;
        const [path, hash] = href.split('#');
        const at = path === '' ? from : path;
        if (!pages.has(at) || (hash !== undefined && !ids(at).has(hash))) missing.push(`${from} → ${href}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('have one heading at the top, a description and no script', () => {
    for (const [at, html] of pages) {
      expect(html.match(/<h1/g), at).toHaveLength(1);
      expect(html, at).toMatch(/<meta name="description" content="[^"]{40,}"/);
      expect(html, at).not.toMatch(/<script/);
      expect(sitemap()).toContain(`https://gobolive.cc${at}<`);
    }
  });

  it('put each word on the reference page under one address', () => {
    const ids = [...pages.get('/docs/reference/')!.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['fixture', 'slider', 'midi-clock', 'my-rig']));
  });
});

describe('a link in the markdown', () => {
  it('goes to the page here, or to the repository', () => {
    expect(siteLink('faq.md#where-do-my-scenes-go')).toBe('/docs/faq/#where-do-my-scenes-go');
    expect(siteLink('../README.md#installation')).toBe('https://github.com/nicholaspjm/gobo-dmx-live-code/blob/main/README.md#installation');
    expect(siteLink('https://gobolive.cc/docs/reference/')).toBe('/docs/reference/');
    expect(siteLink('https://strudel.cc')).toBe('https://strudel.cc');
    expect(() => siteLink('nope.md')).toThrow(/not there/);
  });

  it('finds a heading the way GitHub does', () => {
    expect(headingId("My light isn't in the list. What do I do?")).toBe('my-light-isnt-in-the-list-what-do-i-do');
  });
});
