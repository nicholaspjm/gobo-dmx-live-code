/** What a scene that does not compile is told, for the slips a first scene makes. */
import { describe, it, expect } from 'vitest';

import { findSlip } from './syntax-slips.js';

const said = (code: string): string | null => {
  let message = '';
  try { new Function(code); } catch (err) { message = (err as Error).message; }
  expect(message, `expected this not to compile: ${code}`).not.toBe('');
  const slip = findSlip(code, message);
  return slip === null ? null : `${slip.line}: ${slip.message}`;
};

describe('a slip that stops a scene compiling', () => {
  it('names a curly quote', () => {
    expect(said("const a = 1\nconst w = fixture(1, ‘rgb’)")).toBe("2: ‘ is a curly quote, which code does not read. Type a straight one: '.");
  });
  it('asks for quotes round a hex colour and an address', () => {
    expect(said('wash.color(#ff0000)')).toBe("1: a hex colour goes in quotes: '#ff0000'.");
    expect(said('artnet(192.168.0.50)')).toBe("1: an address goes in quotes: '192.168.0.50'.");
  });
  it('writes a number without its zeros', () => {
    expect(said("'use strict'\nfixture(001, 'rgb')")).toBe('2: a number has no zeros in front: 1, not 001.');
  });
  it('finds the quote that is never closed', () => {
    expect(said("wash.dim(1)\nfixture(1, 'rgb)\nwash.dim(1)")).toBe("2: the ' opened here is never closed.");
  });
  it('offers a name without the dash', () => {
    expect(said("const front-wash = fixture(1, 'rgb')")).toBe('1: a name cannot have a - in it. Call it frontWash.');
  });
  it('points at a comma with nothing after it', () => {
    expect(said('wash.color(red),\n// the end')).toBe('1: the scene stops after this , with nothing following it.');
  });
  it('finds a closing bracket with nothing to close', () => {
    expect(said('verse: {\n  ch(1, 1)\n}\n}\ncue(verse)')).toBe('4: this } closes nothing. Take it out.');
    expect(said('wash.dim(1))')).toBe('1: this ) closes nothing. Take it out.');
  });
  it('leaves the same characters alone inside text and comments', () => {
    expect(said("// don’t use #ff0000 or 001\nwash.color('#ff0000')\nconst s = '192.168.0.50'\nwash.dim(1")).toBeNull();
  });
});
