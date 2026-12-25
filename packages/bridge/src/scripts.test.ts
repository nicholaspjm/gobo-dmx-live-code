/** The parts of scripts/ that decide something, which no build step checks. */

import { describe, it, expect } from 'vitest';
import { artnetText } from '../../../scripts/artnet-text.mjs';
import { nodeTooOld } from '../../../scripts/node-version.mjs';

describe('npm run doctor', () => {
  it('reads a node name out of its padded field', () => {
    const field = Buffer.alloc(18);
    field.write('ArtNode 4');
    expect(artnetText(field)).toBe('ArtNode 4');
    field.write('left over', 12);
    expect(artnetText(field)).toBe('ArtNode 4');
    expect(artnetText(Buffer.from('eighteen letters!!'))).toBe('eighteen letters!!');
    expect(artnetText(Buffer.alloc(18))).toBe('');
  });
});

describe('npm start', () => {
  it.each([
    ['18.20.4', true], ['20.19.0', true], ['22.11.0', true],
    ['22.12.0', false], ['24.0.0', false], ['26.15.1', false],
  ])('on Node %s, too old is %s', (version, tooOld) => {
    expect(nodeTooOld(version)).toBe(tooOld);
  });
});
