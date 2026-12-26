/**
 * The docs on the site: gobolive.cc/docs/.
 *
 * The app needs JavaScript and shows one scene, so a search engine finds one
 * page with nothing on it. These are plain pages that need no script: the
 * markdown in docs/, which also reads well on the repository, and the reference
 * out of the app's own docs panel. The one script on them counts the visit. See
 * privacy.md.
 *
 * A block of code marked `js scene` gets a link that opens it in gobo.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { runnerImport, type Plugin } from 'vite';

const HERE = dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = join(HERE, '../../docs');
const REPO = 'https://github.com/nicholaspjm/gobo-dmx-live-code/blob/main/';
const SITE = 'https://gobolive.cc';

export interface DocsPage {
  /** Where it is under /docs/. '' is the front one. */
  slug: string;
  /** The file it comes from, or null for the reference. */
  file: string | null;
  /** What it is called in the row of links at the top. */
  label: string;
  /** What a search result says about it. */
  about: string;
}

export const DOCS_PAGES: DocsPage[] = [
  { slug: '', file: 'README.md', label: 'docs', about: 'Guides and reference for gobo, live-coded DMX lighting in the browser.' },
  { slug: 'first-ten-minutes', file: 'first-ten-minutes.md', label: 'first ten minutes', about: 'Learn to live-code stage lights in ten minutes, in the browser, with no lights needed.' },
  { slug: 'faq', file: 'faq.md', label: 'questions', about: 'What gobo runs on, which DMX interfaces it works with, following music, and where scenes are kept.' },
  { slug: 'reference', file: null, label: 'reference', about: 'Every function, pattern method, fixture and output in gobo, with examples.' },
  { slug: 'download', file: 'download.md', label: 'download', about: 'gobo as an app for Mac and Windows. It sends Art-Net, sACN and OSC straight to your lights.' },
  { slug: 'touchdesigner', file: 'touchdesigner.md', label: 'touchdesigner', about: 'Drive TouchDesigner from live-coded DMX patterns, over OSC or a WebSocket.' },
  { slug: 'privacy', file: 'privacy.md', label: 'privacy', about: 'What gobo sends about how it is used, what it never sends, and how to turn it off.' },
];

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The path of a page on the site. */
export const pathOf = (slug: string): string =>
  // Short enough to say out loud.
  slug === '' ? '/docs/' : slug === 'download' ? '/download/' : `/docs/${slug}/`;

/** GitHub's own rule for a heading's anchor, so one link works in both places. */
export const headingId = (text: string): string =>
  text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

/**
 * A link in the markdown, as it has to be on the site: another page here, or
 * the file on the repository when it is not one of these. Throws for a file
 * that does not exist.
 */
export function siteLink(href: string): string {
  if (/^(?:[a-z]+:|#)/i.test(href)) return href.startsWith(`${SITE}/`) ? href.slice(SITE.length) : href;
  const [path, hash] = href.split('#');
  const page = DOCS_PAGES.find((p) => p.file === path);
  const tail = hash === undefined ? '' : `#${hash}`;
  if (page !== undefined) return pathOf(page.slug) + tail;
  if (!existsSync(join(DOCS_DIR, path))) throw new Error(`the docs link to ${href}, which is not there`);
  return new URL(path, `${REPO}docs/`).href + tail;
}

/** The words of a heading, without the markdown in it. */
const plain = (s: string): string => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');

/** Markdown to the inside of a page. `openLink` makes the address that opens a scene. */
export async function renderMarkdown(text: string, openLink: (code: string) => Promise<string>): Promise<string> {
  const opens = new Map<string, string>();
  const md = new Marked({
    async: true,
    async walkTokens(token) {
      if (token.type === 'link') token.href = siteLink(token.href as string);
      if (token.type === 'code' && token.lang === 'js scene') {
        opens.set(token.text as string, await openLink(token.text as string));
      }
    },
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        return `<h${depth} id="${headingId(plain(inner))}">${inner}</h${depth}>\n`;
      },
      code({ text: code }) {
        const open = opens.get(code);
        const link = open === undefined ? '' : `<a class="open" href="${escape(open)}">open in gobo</a>`;
        return `<div class="code"><pre><code>${escape(code)}</code></pre>${link}</div>\n`;
      },
    },
  });
  return md.parse(text);
}

/** What usage-contract.json calls a page. */
const countedAs = (page: DocsPage): string => page.slug === '' ? 'docs' : page.slug;

/** A whole page. The colours are gobo's own opening theme. `script` is the file that counts the visit. */
export function pageHtml(page: DocsPage, body: string, script = ''): string {
  const heading = plain(/<h1[^>]*>(.*?)<\/h1>/.exec(body)?.[1] ?? 'docs');
  const title = page.slug === '' ? heading : `${heading} · gobo`;
  const url = SITE + pathOf(page.slug);
  const nav = DOCS_PAGES.map((p) =>
    `<a href="${pathOf(p.slug)}"${p === page ? ' aria-current="page"' : ''}>${p.label}</a>`).join('\n      ');
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escape(title)}</title>
    <meta name="description" content="${escape(page.about)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="gobo" />
    <meta property="og:title" content="${escape(title)}" />
    <meta property="og:description" content="${escape(page.about)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${SITE}/og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="theme-color" content="#1a1714" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="stylesheet" href="/docs/docs.css" />${script === '' ? '' : `
    <script type="module" src="/${script}"></script>`}
  </head>
  <body data-page="${countedAs(page)}">
    <header>
      <a class="mark" href="/"><span aria-hidden="true">█▓▒░</span> gobo</a>
      <nav>
      ${nav}
      </nav>
    </header>
    <main${page.file === null ? ' class="reference"' : ''}>
${body}
    </main>
    <footer><a href="/">open gobo</a></footer>
  </body>
</html>
`;
}

/** Every page, by the file it is served from. */
export async function buildDocs(script = ''): Promise<Record<string, string>> {
  // The app's modules look at the browser they are in as they load, and there
  // is none here. Taken away again, so nothing else in the build sees it.
  const stand: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : stand),
    apply: () => stand,
    construct: () => stand as object,
    set: () => true,
  });
  const g = globalThis as Record<string, unknown>;
  const stubs: Record<string, unknown> = {
    window: { location: new URL(`${SITE}/`), addEventListener() {}, document: stand },
    document: stand,
    location: new URL(`${SITE}/`),
  };
  const added = Object.keys(stubs).filter((k) => g[k] === undefined);
  for (const k of added) g[k] = stubs[k];
  try {
    const load = async <T>(file: string): Promise<T> =>
      (await runnerImport<T>(join(HERE, 'src', file), { root: HERE, configFile: false, logLevel: 'error' })).module;
    const [{ referenceHtml }, { encodeShareLink }] = await Promise.all([
      load<typeof import('./src/docs-page.js')>('docs-page.ts'),
      load<typeof import('./src/share.js')>('share.ts'),
    ]);
    const open = async (code: string): Promise<string> => `/${new URL(await encodeShareLink(`${code}\n`)).hash}`;
    const out: Record<string, string> = {};
    for (const page of DOCS_PAGES) {
      const body = page.file === null
        ? referenceHtml()
        : await renderMarkdown(readFileSync(join(DOCS_DIR, page.file), 'utf8'), open);
      out[`${pathOf(page.slug).slice(1)}index.html`] = pageHtml(page, body, script);
    }
    return out;
  } finally {
    for (const k of added) delete g[k];
  }
}

/** The list of pages for search engines. */
export function sitemap(): string {
  const urls = ['/', ...DOCS_PAGES.map((p) => pathOf(p.slug))];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE}${u}</loc></url>`).join('\n')}
</urlset>
`;
}

/** Serves the pages in development and writes them out in a build. */
export function docsPages(): Plugin {
  let building = false;
  let script = '';
  return {
    name: 'gobo-docs-pages',
    configResolved(config) { building = config.command === 'build'; },
    // Only in a build: nothing is counted on a development server.
    buildStart() {
      if (building) script = this.emitFile({ type: 'chunk', id: join(HERE, 'src/usage-page.ts'), name: 'usage-page' });
    },
    async generateBundle() {
      for (const [fileName, source] of Object.entries(await buildDocs(this.getFileName(script)))) {
        this.emitFile({ type: 'asset', fileName, source });
      }
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap() });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split(/[?#]/)[0];
        if (!DOCS_PAGES.some((p) => pathOf(p.slug) === path)) { next(); return; }
        // Made afresh each time, so an edit shows on a refresh.
        buildDocs().then((pages) => {
          const html = pages[`${path.slice(1)}index.html`];
          if (html === undefined) { next(); return; }
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
        }, next);
      });
    },
  };
}
