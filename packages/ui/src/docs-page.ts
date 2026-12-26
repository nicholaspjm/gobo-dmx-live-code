/**
 * The reference as a page of the site, for reading and linking to without
 * opening the app. The same entries as the docs panel, so neither can fall
 * behind the other. Built by docs-pages.ts, and not part of the app.
 */

import { DOC_TABS, DOCS, escapeHtml, type DocEntry } from './docs.js';

/** A word as an anchor: `.fadeOut(beats)` is #fadeout. */
export function anchor(name: string): string {
  return name.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Rows that only go somewhere inside the app have nothing to say here. */
const readable = (e: DocEntry): boolean =>
  !e.loadExample && !e.sceneAction && !e.tabLink && !e.panelLink && !e.href;

export function referenceHtml(): string {
  const used = new Set<string>();
  const id = (name: string): string => {
    const base = anchor(name) || 'entry';
    let at = base;
    for (let n = 2; used.has(at); n++) at = `${base}-${n}`;
    used.add(at);
    return at;
  };
  const contents: string[] = [];
  const parts: string[] = [];
  for (const tab of DOC_TABS) {
    const sections = DOCS.filter((s) => (s.category ?? 'patterns') === tab.id)
      .map((s) => ({ ...s, entries: s.entries.filter(readable) }))
      .filter((s) => s.entries.length > 0 || s.blurb);
    if (sections.length === 0) continue;
    parts.push(`<h2 id="${id(tab.label)}">${escapeHtml(tab.label)}</h2>`);
    const links: string[] = [];
    for (const s of sections) {
      const at = id(s.title);
      links.push(`<a href="#${at}">${escapeHtml(s.title)}</a>`);
      parts.push(`<h3 id="${at}">${escapeHtml(s.title)}</h3>`);
      if (s.blurb) parts.push(`<p>${escapeHtml(s.blurb)}</p>`);
      for (const e of s.entries) {
        const here = id(e.name);
        parts.push(`<section class="entry" id="${here}">`
          + `<h4><a href="#${here}">${escapeHtml(e.name)}</a>${e.signature && e.signature !== e.name ? ` <code>${escapeHtml(e.signature)}</code>` : ''}</h4>`
          + (e.description ? `<p>${escapeHtml(e.description)}</p>` : '')
          + (e.example ? `<pre><code>${escapeHtml(e.example)}</code></pre>` : '')
          + '</section>');
      }
    }
    contents.push(`<li><strong>${escapeHtml(tab.label)}</strong> ${links.join(' · ')}</li>`);
  }
  const examples = DOCS.filter((s) => s.entries.some((e) => e.loadExample)).map((s) => `<h3>${escapeHtml(s.title)}</h3>
<ul>${s.entries.map((e) =>
    `<li><a href="/#example=${e.loadExample}">${escapeHtml(e.name)}</a>: ${escapeHtml(e.description)}</li>`).join('\n')}</ul>`).join('\n');
  return `<h1>Every word gobo knows</h1>
<p>The same reference as the docs panel in the app, where an example goes into your scene with one click. New here? Start with <a href="/docs/first-ten-minutes/">your first ten minutes</a>.</p>
<ul class="contents">${contents.join('\n')}</ul>
${parts.join('\n')}
<h2 id="${id('bundled scenes')}">bundled scenes</h2>
${examples}`;
}
