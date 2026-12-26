import { describe, expect, it } from 'vitest';
import { fits, learnSpot } from './midi-learn.js';

/** Where the number goes, with | as the cursor, and the text once 74 is in. */
function learn(marked: string): string | null {
  const at = marked.indexOf('|');
  const code = marked.replace('|', '');
  const spot = learnSpot(code, at);
  return spot && `${code.slice(0, spot.from)}74${code.slice(spot.to)}`;
}

describe('where a MIDI number is missing', () => {
  it.each([
    ['wash.dim(midi(|))', 'wash.dim(midi(74))'],
    ['wash.dim(midi( | ))', 'wash.dim(midi(74))'],
    ['midi(|', 'midi(74'],
    ['midi(|\nwash.dim(1)', 'midi(74\nwash.dim(1)'],
    ['midi(|, { start: 1 })', 'midi(74, { start: 1 })'],
    ['a.dim(1)\nstrb.strobe(pad(|))', 'a.dim(1)\nstrb.strobe(pad(74))'],
    ['cue(a, b, pads(36, |))', 'cue(a, b, pads(36, 74))'],
    ['pads(|, 38)', 'pads(74, 38)'],
  ])('%s', (before, after) => { expect(learn(before)).toBe(after); });

  it.each([
    'midi(7|)', 'midi(|7)', 'midi(74, |)', 'pads(36|)', 'pads(36| , 37)', 'my.midi(|)', 'gomidi(|)',
    'midi()|', '|midi()', 'wash.dim(|)', '// midi(|)', "print('midi(|)')", 'midi(74).mul(|)', '|',
  ])('is not one: %s', (code) => { expect(learn(code)).toBeNull(); });

  it('takes a fader for midi() and a pad for the others', () => {
    const fader = { kind: 'fader', number: 1, channel: 1 } as const;
    const pad = { kind: 'pad', number: 1, channel: 1 } as const;
    expect([fader, pad].map((c) => fits(learnSpot('midi()', 5)!, c))).toEqual([true, false]);
    expect([fader, pad].map((c) => fits(learnSpot('pads()', 5)!, c))).toEqual([false, true]);
  });
});
