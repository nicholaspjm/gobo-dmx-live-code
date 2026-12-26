/**
 * Colour wheels: which slot is red, and what colour a slot is.
 *
 * A wheel's slots are named the way the manual names them. Where a name says a
 * colour, .color(red) can find it, so a line written for a row of LED pars also
 * works on a head with a wheel, and the panel can draw the head in the colour
 * it is showing.
 */

import { COLORS, MORE_COLORS, type Color } from './colors.js';
import type { ChannelSlot } from './fixtures.js';

type Rgb = readonly [number, number, number];

const lookUp = (word: string): Color | undefined =>
  Object.hasOwn(COLORS, word) ? COLORS[word] : Object.hasOwn(MORE_COLORS, word) ? MORE_COLORS[word] : undefined;

/** Slots that move, or that show two colours at once. */
const NOT_ONE_COLOUR = /[/&+]|\b(?:split|half|scroll|cycl\w*|rotat\w*|rainbow|index\w*|shake|spin|random|and|to|macros?|effects?|cw|ccw|fast|slow)\b/i;

/** The colour a slot's name says, or null when it does not say one. */
export function slotColour(name: string): Rgb | null {
  if (NOT_ONE_COLOUR.test(name)) return null;
  const words = name.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => w === 'open' || w === 'clear')) return [1, 1, 1];
  const found = words.map(lookUp).find((c) => c !== undefined);
  return found === undefined ? null : [found.r as number, found.g as number, found.b as number];
}

/** How far apart two colours may be and still be called the same one: amber is
 *  near enough to orange, and red is not. */
const SAME = 0.1;

/** The slot nearest a colour, or null when the wheel has none like it. */
export function wheelSlotFor(slots: readonly ChannelSlot[], [r, g, b]: Rgb): string | null {
  let best: string | null = null;
  let least = SAME;
  for (const slot of slots) {
    const c = slotColour(slot.name);
    if (c === null) continue;
    const far = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2;
    if (far < least) { best = slot.name; least = far; }
  }
  return best;
}

/** The colour a wheel shows at a DMX level, or null when its name does not say. */
export function wheelColourAt(slots: readonly ChannelSlot[], level: number): Rgb | null {
  let at: ChannelSlot | undefined;
  let start = -1;
  for (const slot of slots) {
    const from = slot.from ?? slot.value ?? 0;
    if (from <= level && from > start) { at = slot; start = from; }
  }
  return at === undefined ? null : slotColour(at.name);
}
