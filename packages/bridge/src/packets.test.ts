/**
 * The bytes on the wire.
 *
 * Written out as numbers rather than built with the code under test: a node
 * drops a packet it cannot read without a word, so a slip here looks like a
 * dead rig.
 */

import { describe, it, expect } from 'vitest';
import { buildArtDmxPacket } from './artnet.js';
import { createSacnSource, sacnMulticastAddr, sacnUniverseFor } from './sacn.js';

function frame(levels: Record<number, number>): number[] {
  const out = new Array<number>(512).fill(0);
  for (const [ch, v] of Object.entries(levels)) out[Number(ch) - 1] = v;
  return out;
}

describe('ArtDmx', () => {
  it('has the header Art-Net 4 asks for', () => {
    const p = buildArtDmxPacket(259, frame({ 1: 255, 2: 128, 512: 7 }));
    expect(p.length).toBe(530);
    expect(p.subarray(0, 18).toString('hex')).toBe(
      '4172742d4e657400' // "Art-Net\0"
      + '0050' // OpOutput, low byte first
      + '000e' // version 14
      + '00' + '00' // sequence, physical
      + '03' + '01' // universe 259: sub-uni 3, net 1
      + '0200', // 512 channels
    );
  });

  it('puts channel 1 at byte 18 and channel 512 last', () => {
    const p = buildArtDmxPacket(0, frame({ 1: 255, 2: 128, 512: 7 }));
    expect([p[18], p[19], p[20], p[529]]).toEqual([255, 128, 0, 7]);
  });

  it('fills a short frame with zeros', () => {
    const p = buildArtDmxPacket(0, [9]);
    expect(p.length).toBe(530);
    expect([p[18], p[19], p[529]]).toEqual([9, 0, 0]);
  });
});

describe('sACN', () => {
  const cid = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');

  it('has the three layers E1.31 asks for', () => {
    const p = createSacnSource(cid).packet(300, frame({ 1: 255, 512: 7 }), 120);
    expect(p.length).toBe(638);
    expect(p.subarray(0, 44).toString('hex')).toBe(
      '0010' + '0000' + '4153432d45312e3137000000' // preamble, "ASC-E1.17"
      + '726e' + '00000004' + '000102030405060708090a0b0c0d0e0f' // root: 622 bytes, CID
      + '7258' + '00000002', // framing: 600 bytes
    );
    expect(p.subarray(44, 108).toString('latin1')).toBe('gobo'.padEnd(64, '\0'));
    expect(p.subarray(108, 126).toString('hex')).toBe(
      '78' + '0000' + '00' + '00' // priority 120, reserved, sequence, options
      + '012c' // universe 300
      + '720b' + '02' + 'a1' + '0000' + '0001' + '0201' // DMP: 523 bytes, 513 slots
      + '00', // start code
    );
    expect([p[126], p[127], p[637]]).toEqual([255, 0, 7]);
  });

  it('counts each universe by itself, and wraps at 256', () => {
    const source = createSacnSource(cid);
    const seq = (universe: number): number => source.packet(universe, [])[111];
    expect([seq(1), seq(1), seq(2), seq(1), seq(2)]).toEqual([0, 1, 0, 2, 1]);
    for (let i = 3; i < 256; i++) seq(1);
    expect(seq(1)).toBe(0);
  });

  it('sets only the terminated bit on a last packet', () => {
    const source = createSacnSource(cid);
    expect(source.packet(1, [], 100)[112]).toBe(0);
    expect(source.packet(1, [], 100, true)[112]).toBe(0x40);
  });

  it('moves scene universe 0 to the base and leaves the rest', () => {
    expect([0, 1, 7].map((u) => sacnUniverseFor(u, 5))).toEqual([5, 1, 7]);
  });

  it('multicasts to the group for the universe', () => {
    expect(sacnMulticastAddr(1)).toBe('239.255.0.1');
    expect(sacnMulticastAddr(300)).toBe('239.255.1.44');
  });
});
