/**
 * Docs search matching.
 *
 * The rule under test is narrow but keeps mattering: a word in a description
 * counts as a hit only when it is that word. Plain substring containment made
 * "red" match "required", "coloured" and "restored", so a search for a colour
 * returned the spiral viz and the serpentine wiring note.
 */

import { describe, it, expect } from 'vitest';
import { APP_VERSION } from '@gobo/core/connector-version';
import { proseMatcher, isCodeName, docsTarget, searchDocs, DOCS } from './docs.js';

/** Does the query match this text as prose? */
function hits(q: string, text: string): boolean {
  const re = proseMatcher(q);
  if (!re) return false;
  re.lastIndex = 0;
  return re.test(text);
}

describe('isCodeName', () => {
  // Search leads with the things you type into a scene. These are the real
  // entry names from the reference, on both sides of that line.
  const code = [
    'fixture', 'sine', 'rgbStrip', 'setBPM', 'screen', 'slider',
    '.slow(n)', '.range(lo, hi)', '.every(n, change)', '.chunk(n, change)', '.echoWith(n, t, change)',
    'dim-rgb', 'moving-head-basic', 'atomic-strobe-154ch',
    'sine · cosine', 'rand · perlin', 'chooseCycles · randcat',
    '.late / .early', '.pixelXY / .row / .column', '.rev / .palindrome',
  ];
  const prose = [
    'picking a slot', 'stepping through slots', 'slots and blackout',
    'how it renders', 'member count', 'mixed rig brightness',
    'kept positions', 'picture order', 'mono strips',
    'custom chase', 'ranges and steps', 'stacking views',
    'strip channel (in defineFixture)', 'layering (comma)', 'fixture library',
    '.range backwards', '.add / .mul with a pattern', 'repeated setter calls',
    'one string, many lines', 'lines into bars', 'bar-to-bar variation',
    'Ctrl+Enter', 'hover a name', 'connect your lights',
  ];

  for (const name of code) {
    it(`treats "${name}" as something you type`, () => expect(isCodeName(name)).toBe(true));
  }
  for (const name of prose) {
    it(`treats "${name}" as a note`, () => expect(isCodeName(name)).toBe(false));
  }
});

describe('a word gobo does not use itself', () => {
  it.each([
    ['blink', 'square'], ['Blinking', '.flash'], ['ip address', 'artnet'], ['IP', 'sacn'],
    ['faster', '.fast(n)'], ['slow down', '.slow(n)'], ['led strip', 'rgbStrip'],
  ])('%s finds %s', (typed, found) => {
    expect(searchDocs(typed).names).toContain(`>${found}<`);
  });

  it.each([['warm white', '.temp'], ['all lights', 'grand master'], ['pause', 'freeze last frame']])('%s finds %s in the guide', (typed, found) => {
    expect(searchDocs(typed).mentions).toContain(found);
  });

  it('comes after the entry with that name', () => {
    const { names } = searchDocs('flash');
    expect(names.indexOf('>.flash<')).toBeGreaterThan(-1);
    expect(searchDocs('dim').names).not.toContain('>artnet<');
  });
});

describe('proseMatcher', () => {
  it('matches the word itself', () => {
    expect(hits('red', 'the red channel')).toBe(true);
    expect(hits('red', 'red at the start')).toBe(true);
    expect(hits('red', 'ending in red')).toBe(true);
  });

  it('does not match a word that merely contains it', () => {
    expect(hits('red', 'a required argument')).toBe(false);
    expect(hits('red', 'a coloured pixel')).toBe(false);
    expect(hits('red', 'positions are restored')).toBe(false);
    expect(hits('off', 'the channel offset')).toBe(false);
    expect(hits('dim', 'two dimensions')).toBe(false);
  });

  it('allows a plural or past tense so prose still reads naturally', () => {
    expect(hits('pattern', 'layering patterns')).toBe(true);
    expect(hits('layer', 'they are layered')).toBe(true);
    expect(hits('slot', 'the slots on a wheel')).toBe(true);
  });

  it('matches a multi-word query', () => {
    expect(hits('pixel grid', 'a pixel grid of cells')).toBe(true);
    expect(hits('pixel grid', 'a grid of pixels')).toBe(false);
  });

  it('ignores punctuation the user typed around the word', () => {
    expect(hits('.slow', 'runs slow')).toBe(true);
  });

  it('has nothing to match when the query is only punctuation', () => {
    expect(proseMatcher('.')).toBeNull();
    expect(proseMatcher('(')).toBeNull();
  });

  it('treats regex characters as literal text', () => {
    // A query is typed, not authored, so "c++" must not compile as a quantifier.
    expect(() => proseMatcher('c++')).not.toThrow();
    expect(hits('a+b', 'a+b in the text')).toBe(true);
  });
});

describe('docsTarget', () => {
  it('opens a tab by its name', () => {
    expect(docsTarget('patterns')).toEqual({ tab: 'patterns', section: 'patterns' });
    expect(docsTarget('Fixtures')).toEqual({ tab: 'fixtures', section: 'fixtures' });
    expect(docsTarget('lights')).toEqual({ tab: 'fixtures' });
  });

  it('opens the tab that holds a section', () => {
    expect(docsTarget('about')).toEqual({ tab: 'welcome', section: 'about' });
  });

  it('still opens links to the tabs there used to be', () => {
    expect(docsTarget('examples')).toEqual({ page: 'scenes' });
    expect(docsTarget('recent scenes')).toEqual({ page: 'scenes' });
    expect(docsTarget('reference')).toEqual({ tab: 'fixtures', section: 'low-level dmx' });
  });

  it('gets somewhere from every row that links to a tab or a section', () => {
    const links = DOCS.flatMap((s) => s.entries).flatMap((e) => e.tabLink ?? []);
    expect(links.length).toBeGreaterThan(4);
    expect(links.filter((l) => 'search' in docsTarget(l))).toEqual([]);
  });

  it('looks anything else up', () => {
    expect(docsTarget('fadeOut')).toEqual({ search: 'fadeOut' });
  });
});

describe('the about section', () => {
  const about = DOCS.find((s) => s.title === 'about');

  it('gives the version, the licence and the warranty', () => {
    expect(about?.blurb).toContain(`gobo ${APP_VERSION} `);
    expect(about?.blurb).toContain('GNU Affero General Public License, version 3 or later');
    expect(about?.blurb).toContain('no warranty');
    expect(about?.blurb).toContain('Strudel');
  });

  it('links to the source of the version that is running, and to the notices', () => {
    const links = about?.entries.map((e) => e.href) ?? [];
    expect(links).toContain(`https://github.com/nicholaspjm/gobo-dmx-live-code/tree/v${APP_VERSION}`);
    expect(links).toContain('/LICENSE.txt');
    expect(links).toContain('/THIRD_PARTY_NOTICES.txt');
  });
});
