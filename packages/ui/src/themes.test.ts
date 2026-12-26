/**
 * Every theme is readable: text, muted text and every syntax colour clear
 * WCAG AA (4.5:1) against the theme's own ground, and the accessible ones
 * clear AAA (7:1).
 */

import { describe, it, expect } from 'vitest';

import { COLORS, THEME_LIST, THEME_GROUPS, themeVars, type ThemeVars } from './themes.js';
import { contrast } from './theme-gen.js';

describe('themes', () => {
  it('there are three times the original thirteen', () => {
    expect(THEME_LIST.length).toBe(39);
  });

  for (const theme of THEME_LIST) {
    it(`${theme.label} clears 4.5:1 for text and every syntax colour`, () => {
      const { bg } = theme.vars;
      const low: string[] = [];
      for (const [key, value] of Object.entries(theme.vars)) {
        if (!(key === 'text' || key === 'textMuted' || key.startsWith('syn'))) continue;
        const c = contrast(value.slice(0, 7), bg);
        if (c < 4.5) low.push(`${key} ${value} ${c.toFixed(2)}`);
      }
      expect(low).toEqual([]);
    });
  }

  it('the default theme clears 4.5:1 for small text on a panel', () => {
    // COLORS starts as the default theme with its derived colours filled in.
    // Muted text and errors are read on `surface`, which is lighter than `bg`.
    for (const key of ['text', 'textMuted', 'error', 'accent'] as const) {
      expect(contrast(COLORS[key], COLORS.surface), key).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('every theme can be read on a panel, on the current line and in a block of code', () => {
    const low: string[] = [];
    for (const { id } of THEME_LIST) {
      for (const black of [false, true]) {
        const v = themeVars(id, { black });
        const check = (key: keyof ThemeVars, ground: keyof ThemeVars): void => {
          const c = contrast(v[key].slice(0, 7), v[ground]);
          if (c < 4.5) low.push(`${id}${black ? ' on black' : ''}: ${key} on ${ground} ${c.toFixed(2)}`);
        };
        for (const key of ['text', 'textMuted', 'accent', 'accent2', 'sage', 'error'] as const) {
          check(key, 'bg');
          check(key, 'surface');
        }
        for (const key of Object.keys(v) as Array<keyof ThemeVars>) {
          if (!key.startsWith('syn')) continue;
          for (const ground of ['bg', 'surface', 'lineHighlight', 'codeBg'] as const) check(key, ground);
        }
        // The text of a chosen button is the page's colour on the accent.
        check('bg', 'accent');
        // A panel, and a code block on it, can be told from the page.
        expect(new Set([v.bg, v.surface, v.codeBg]).size, id).toBe(3);
      }
    }
    expect(low).toEqual([]);
  });

  it('the high-contrast themes clear 7:1 everywhere', () => {
    for (const theme of THEME_LIST.filter((t) => t.id.startsWith('contrast'))) {
      for (const [key, value] of Object.entries(theme.vars)) {
        if (key.startsWith('syn') || key === 'text') expect(contrast(value, theme.vars.bg)).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it('every generated theme sits in a group the settings list shows', () => {
    const groups = new Set(THEME_GROUPS.map((g) => g.id));
    for (const theme of THEME_LIST) expect(groups.has(theme.group ?? 'gobo')).toBe(true);
  });
});
