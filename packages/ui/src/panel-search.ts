/**
 * The search at the top of the panel, over everything in it: the reference,
 * the fixtures, the scenes, the outputs and the settings.
 *
 * What it finds comes in four parts, each only when there is something in it:
 * places to go, words to type, fixtures, and entries that mention the word.
 * On the fixtures tab the fixtures come first, because that is what somebody
 * standing there is after.
 */

import { escapeHtml, searchDocs } from './docs.js';

/** Somewhere a search can take you. */
export interface Place {
  /** What it is called, as it is on its own page. */
  name: string;
  /** Said beside it: what it is, or does. */
  about: string;
  /** The tab it is on. */
  tab: string;
  go: () => void;
}

/** How many places are shown for each tab. */
const PER_TAB = 3;

/**
 * The places a query names, best first within the order they came in. The name
 * counts for more than what is said about it, and every word has to be there.
 */
export function findPlaces(places: readonly Place[], query: string): Place[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const score = (p: Place): number => {
    const name = p.name.toLowerCase();
    const about = p.about.toLowerCase();
    let total = 0;
    for (const w of words) {
      if (name.startsWith(w)) total += 4;
      else if (new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(name)) total += 3;
      // One or two letters are in the middle of nearly every sentence.
      else if (w.length > 2 && new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(about)) total += 1;
      else return 0;
    }
    return total;
  };
  const seen = new Map<string, number>();
  return places
    .map((place, at) => ({ place, at, score: score(place) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .filter(({ place }) => {
      const n = (seen.get(place.tab) ?? 0) + 1;
      seen.set(place.tab, n);
      return n <= PER_TAB;
    })
    .map((x) => x.place);
}

/** Fixtures added by each press of "show more". */
const MORE_FIXTURES = 24;

const heading = (text: string): string => `<div class="doc-results-divider">${text}</div>`;

/** Returns what draws the results for a query, with `tab` the page behind it. */
export function mountPanelSearch(opts: {
  bodyEl: HTMLElement;
  places: () => Place[];
  /** Fixture rows as HTML, at most `limit`, and how many matched. */
  fixtures: (query: string, limit: number) => { html: string; found: number };
  /** Whether the search just drawn found anything. */
  onSearch?: (tab: string, found: boolean) => void;
}): (query: string, tab: string) => void {
  const { bodyEl } = opts;
  let found: Place[] = [];
  /** How many more fixtures were asked for, for this query. */
  let more = 0;
  let last: [query: string, tab: string] = ['', ''];

  bodyEl.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-more-fixtures]')) {
      const top = bodyEl.scrollTop;
      more += MORE_FIXTURES;
      draw(...last);
      bodyEl.scrollTop = top;
      return;
    }
    const at = (e.target as HTMLElement).closest<HTMLElement>('[data-place]')?.dataset.place;
    if (at !== undefined) found[Number(at)]?.go();
  });

  const draw = (query: string, tab: string): void => {
    found = findPlaces(opts.places(), query);
    const docs = searchDocs(query);
    const first = tab === 'fixtures';
    const limit = (first ? 12 : 4) + more;
    const fixtures = opts.fixtures(query, limit);
    const lights = fixtures.found === 0 ? '' : heading('fixtures') + fixtures.html
      + (fixtures.found > limit
        ? `<button type="button" class="scene-action doc-results-more" data-more-fixtures>show more · ${fixtures.found - limit} left</button>` : '');
    const go = found.length === 0 ? '' : `<div class="place-list">${found.map((p, i) => `
      <button type="button" class="doc-link" data-place="${i}">
        <span class="doc-link-label">
          <span class="doc-name">${escapeHtml(p.name)}</span>
          <span class="doc-signature">${escapeHtml(p.about)}</span>
        </span>
        <span class="doc-section-tag">${escapeHtml(p.tab)}</span>
      </button>`).join('')}</div>`;
    const html = (first ? [lights, go, docs.names, docs.mentions] : [go, docs.names, lights, docs.mentions]).join('');
    bodyEl.innerHTML = html === ''
      ? `<div class="doc-empty">Nothing matches “${escapeHtml(query.trim())}”. Try a shorter word.</div>`
      : `<div class="doc-results">${html}</div>`;
    bodyEl.scrollTop = 0;
    opts.onSearch?.(tab, tab === 'fixtures' ? fixtures.found > 0 : html !== '');
  };

  return (query, tab) => {
    if (query !== last[0] || tab !== last[1]) more = 0;
    last = [query, tab];
    draw(query, tab);
  };
}
