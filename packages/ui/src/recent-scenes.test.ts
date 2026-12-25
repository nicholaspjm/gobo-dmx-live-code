/** The recent scenes list: what goes in it, what is one scene, and what goes. */
import { describe, it, expect } from 'vitest';

import { ago, RecentScenes, recentName, type RecentStore } from './recent-scenes.js';

const EXAMPLE = "par.dim('1 0')";
let clock = 1_000_000;

/** One browser's storage, with room for `room` characters. */
function browser(room = Infinity) {
  let stored: string | null = null;
  const store: RecentStore = {
    read: () => stored,
    write: (value) => {
      if (value.length > room) return false;
      stored = value;
      return true;
    },
  };
  return {
    put(value: string) { stored = value; },
    tab: () => new RecentScenes(store, (code) => code === EXAMPLE, () => (clock += 1000)),
  };
}
const codes = (r: RecentScenes): string[] => r.list().map((s) => s.code);

describe('recent scenes', () => {
  it('lists a scene once another is in the editor, newest first', () => {
    const r = browser().tab();
    r.keep('one');
    expect(codes(r)).toEqual([]);            // it is on screen already
    r.landed('two');
    r.keep('two');
    r.landed('three');
    expect(codes(r)).toEqual(['two', 'one']);
  });

  it('keeps one entry for a scene however much it changes', () => {
    const r = browser().tab();
    r.keep('a');
    r.keep('a b');
    r.keep('a b c');
    r.landed('');
    expect(codes(r)).toEqual(['a b c']);
  });

  it('carries on with the same entry after a refresh, and after opening it from the list', () => {
    const b = browser();
    b.tab().keep('mine');
    const r = b.tab();
    r.landed('mine');
    r.keep('mine, edited');
    r.landed('other');
    r.keep('other');
    r.landed('mine, edited');
    r.keep('mine, edited twice');
    r.landed('');
    expect(codes(r)).toEqual(['mine, edited twice', 'other']);
  });

  it('leaves out blank scenes and untouched examples', () => {
    const r = browser().tab();
    expect(r.keep('  \n')).toBe(true);
    expect(r.keep(EXAMPLE)).toBe(true);
    r.landed('');
    expect(r.list()).toEqual([]);
  });

  it('puts two tabs that started from one scene side by side', () => {
    const b = browser();
    const first = b.tab();
    const second = b.tab();
    first.keep('scene');
    second.landed('scene');
    first.keep('scene, first tab');
    second.keep('scene, second tab');
    first.landed('');
    expect(codes(first).sort()).toEqual(['scene, first tab', 'scene, second tab']);
  });

  it('moves a scene to the top when it runs again a while later', () => {
    const r = browser().tab();
    r.keep('old');
    r.landed('new');
    r.keep('new');
    r.landed('old');
    clock += 120_000;
    r.keep('old', true);
    r.landed('');
    expect(codes(r)).toEqual(['old', 'new']);
  });

  it('drops the oldest when the browser runs out of room', () => {
    const r = browser(2500).tab();
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) {
      r.landed('');
      expect(r.keep(name.repeat(700))).toBe(true);
    }
    r.landed('');
    expect(codes(r)[0]).toBe('f'.repeat(700));
    expect(codes(r).length).toBeLessThan(4);
  });

  it('says so when nothing could be kept', () => {
    expect(browser(10).tab().keep('a scene')).toBe(false);
  });

  it('keeps no more than forty', () => {
    const r = browser().tab();
    for (let i = 0; i < 60; i++) { r.landed(''); r.keep(`scene ${i}`); }
    r.landed('');
    expect(codes(r)).toHaveLength(40);
    expect(codes(r)[0]).toBe('scene 59');
  });

  it('removes one, and reads around anything mangled', () => {
    const b = browser();
    b.put('[{"id":"x","code":"kept","at":5},null,{"id":3},"no"]');
    const r = b.tab();
    expect(codes(r)).toEqual(['kept']);
    r.remove('x');
    expect(r.list()).toEqual([]);
    b.put('{');
    expect(r.list()).toEqual([]);
  });
});

describe('what a recent scene is called', () => {
  it('is its title, then its first words', () => {
    expect(recentName('// @title Night drive\nx')).toBe('Night drive');
    expect(recentName('// ─────\n\n// for friday\nconst a = 1')).toBe('for friday');
    expect(recentName("const wash = fixture(1, 'par')")).toBe("const wash = fixture(1, 'par')");
    expect(recentName('//\n/* */')).toBe('untitled');
  });
});

describe('how long ago', () => {
  const now = Date.UTC(2026, 11, 26, 12);
  it('is short', () => {
    expect(ago(now - 20_000, now)).toBe('just now');
    expect(ago(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(ago(now - 3_700_000, now)).toBe('an hour ago');
    expect(ago(now - 26 * 3_600_000, now)).toBe('yesterday');
    expect(ago(now - 40 * 86_400_000, now)).toMatch(/2026/);
  });
});
