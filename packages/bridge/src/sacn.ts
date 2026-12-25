/**
 * The sACN (E1.31) packet, its sequence numbers, and how scene universes map
 * onto the ones on the wire.
 *
 * Its own module, with no socket in it, so a test can read the bytes: index.ts
 * starts listening the moment it is imported.
 */

import { randomBytes } from 'crypto';

export const SACN_PORT = 5568;

// Source name, and the width of the framing-layer field that carries it.
// E1.31 §6.2.2 fixes that field at 64 bytes: null-terminated, null-padded,
// followed immediately by Priority at offset 108. The write below is capped at
// SACN_SOURCE_NAME_BYTES, so a longer name would be truncated rather than run
// over Priority and shift every field after it.
const SACN_SOURCE_NAME = 'gobo';
const SACN_SOURCE_NAME_BYTES = 64;

const ACN_IDENT = Buffer.from([
  0x41, 0x53, 0x43, 0x2d, 0x45, 0x31, 0x2e, 0x31, 0x37, 0x00, 0x00, 0x00,
]);

// E1.31 reserves universe 0 and everything from 64000 up; 1-63999 is all a
// conformant receiver will look at.
export const SACN_UNIVERSE_MIN = 1;
export const SACN_UNIVERSE_MAX = 63999;
export const SACN_DEFAULT_BASE = 1;

/** Priorities E1.31 allows. 100 is its default. */
export const SACN_PRIORITY_MAX = 200;
export const SACN_DEFAULT_PRIORITY = 100;

/** Bit 6 of the options byte: this source has finished with this universe. */
const STREAM_TERMINATED = 0x40;
/** How many terminated packets E1.31 §6.2.6 asks for. */
export const SACN_TERMINATE_PACKETS = 3;

/** Whether `universe` may go on the wire. */
export function isSacnUniverse(universe: unknown): universe is number {
  return Number.isInteger(universe)
    && (universe as number) >= SACN_UNIVERSE_MIN
    && (universe as number) <= SACN_UNIVERSE_MAX;
}

/**
 * Map a scene universe onto the sACN universe that goes on the wire.
 *
 * Only scene universe 0 is remapped; every other universe goes out unchanged.
 *
 * Every scene call defaults to universe 0, the fixture family and the channel
 * family (ch(), dim(), rgb()) alike. E1.31 reserves 0, so a scene that never
 * names a universe would otherwise multicast to one that conformant receivers
 * drop. Remapping only
 * that value leaves working rigs alone: scene uni 1 stays sACN uni 1, scene uni
 * 7 stays 7.
 *
 * Art-Net and OSC addressing is unchanged: both use the scene universe as-is.
 */
export function sacnUniverseFor(sceneUniverse: number, base: number): number {
  return sceneUniverse === 0 ? base : sceneUniverse;
}

/** Multicast group for a universe, per E1.31: 239.255.<hi>.<lo>. */
export function sacnMulticastAddr(universe: number): string {
  return `239.255.${(universe >> 8) & 0xff}.${universe & 0xff}`;
}

export interface SacnSource {
  /** Build a full E1.31 UDP packet for one (wire) universe. */
  packet(universe: number, data: readonly number[], priority?: number, terminated?: boolean): Buffer;
}

/** One sender: a CID that stays the same while it runs, and its counters. */
export function createSacnSource(cid: Buffer = randomBytes(16)): SacnSource {
  /**
   * Sequence numbers are per universe (E1.31 §6.2.5): a receiver compares each
   * packet against the last one it saw for that universe and discards anything
   * out of order. A single process-wide counter would jump by the number of
   * universes in the rotation, and receivers would drop frames until the numbers
   * caught up, roughly 170ms of black per gap.
   *
   * Keyed on the WIRE universe, not the scene universe, because the wire number
   * is the only one the receiver sees. Two scene universes sharing one wire
   * universe must draw from the same counter or every packet looks out of order.
   */
  const sequence = new Map<number, number>();

  function nextSequence(wireUniverse: number): number {
    const current = sequence.get(wireUniverse) ?? 0;
    sequence.set(wireUniverse, (current + 1) & 0xff);
    return current;
  }

  return {
    packet(universe, data, priority = SACN_DEFAULT_PRIORITY, terminated = false) {
      const TOTAL = 638; // 126-byte header, whose last byte is the DMX start code, + 512 slots
      const buf = Buffer.alloc(TOTAL, 0);

      // ── Root Layer ──────────────────────────────────────────────────
      buf.writeUInt16BE(0x0010, 0); // Preamble size
      buf.writeUInt16BE(0x0000, 2); // Postamble size
      ACN_IDENT.copy(buf, 4);      // ACN packet identifier [4-15]

      // Root PDU length: from offset 16 to end = 638-16 = 622, flags = 0x7000
      buf.writeUInt16BE(0x7000 | (TOTAL - 16), 16);
      buf.writeUInt32BE(0x00000004, 18); // Root vector (E1.31 data)
      cid.copy(buf, 22);                // CID [22-37]

      // ── Framing Layer ───────────────────────────────────────────────
      // PDU length from offset 38 to end = 638-38 = 600
      buf.writeUInt16BE(0x7000 | (TOTAL - 38), 38);
      buf.writeUInt32BE(0x00000002, 40);              // Framing vector (DATA_PACKET)

      // Source name [44-107]: "gobo\0" padded. buf is allocated zero-filled, so the
      // bytes after the name are already the nulls the spec asks for.
      buf.write(SACN_SOURCE_NAME, 44, SACN_SOURCE_NAME_BYTES, 'ascii');

      buf[108] = priority & 0xff;                     // Priority
      buf[109] = 0x00;                                // Reserved hi
      buf[110] = 0x00;                                // Reserved lo
      buf[111] = nextSequence(universe);              // Sequence number, per universe
      buf[112] = terminated ? STREAM_TERMINATED : 0;  // Options
      buf.writeUInt16BE(universe, 113);               // Universe [113-114]

      // ── DMP Layer ───────────────────────────────────────────────────
      // PDU length from offset 115 to end = 638-115 = 523
      buf.writeUInt16BE(0x7000 | (TOTAL - 115), 115);
      buf[117] = 0x02;                    // DMP vector (SET_PROPERTY)
      buf[118] = 0xa1;                    // Address + data type
      buf.writeUInt16BE(0x0000, 119);     // First property address
      buf.writeUInt16BE(0x0001, 121);     // Address increment
      buf.writeUInt16BE(513, 123);        // Property count (start code + 512)
      buf[125] = 0x00;                    // DMX start code

      // DMX data [126-637]
      for (let i = 0; i < 512; i++) {
        buf[126 + i] = data[i] ?? 0;
      }

      return buf;
    },
  };
}
