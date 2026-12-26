import { describe, expect, it } from 'vitest';
import { findPlaces, type Place } from './panel-search.js';

const place = (tab: string, name: string, about = ''): Place => ({ tab, name, about, go: () => {} });
const names = (places: Place[], query: string): string[] => findPlaces(places, query).map((p) => p.name);

describe('where a search can go', () => {
  const places = [
    place('settings', 'text size', 'size of the code, for a dark room'),
    place('settings', 'font', 'the typeface of the code'),
    place('settings', 'line numbers', 'numbers in the left gutter'),
    place('outputs', 'artnet()', 'Sends Art-Net to nodes on your network.'),
    place('scenes', 'dark room set', 'a whole set'),
  ];

  it('puts a name before a mention', () => {
    expect(names(places, 'dark')).toEqual(['dark room set', 'text size']);
    expect(names(places, 'Size')).toEqual(['text size']);
  });

  it('needs every word', () => {
    expect(names(places, 'dark set')).toEqual(['dark room set']);
    expect(names(places, 'dark banana')).toEqual([]);
  });

  it('matches the start of a word, not the middle of one', () => {
    expect(names(places, 'net')).toEqual(['artnet()']);   // Art-Net, and network
    expect(names(places, 'umber')).toEqual([]);
  });

  it('does not match one letter against a sentence', () => {
    expect(names(places, 'a')).toEqual(['artnet()']);
  });

  it('shows a few for each tab', () => {
    const many = [1, 2, 3, 4, 5].map((n) => place('scenes', `chase ${n}`));
    expect(names([...many, place('settings', 'chase speed')], 'chase')).toHaveLength(4);
  });

  it('takes a query with regex in it', () => {
    expect(names(places, 'artnet(')).toEqual(['artnet()']);
    expect(names(places, '   ')).toEqual([]);
  });
});
