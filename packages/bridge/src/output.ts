/**
 * Frames onto the wire: Art-Net, sACN, OSC, or the console.
 *
 * Holds the one UDP socket the network outputs share. The socket is handed in,
 * so a test can give it a fake one and read what would have been multicast.
 */

import { ARTNET_UNIVERSE_MAX, buildArtDmxPacket } from './artnet.js';
import type { Target } from './config.js';
import { oscPacketsFor } from './osc.js';
import {
  SACN_PORT, SACN_TERMINATE_PACKETS, SACN_UNIVERSE_MAX, SACN_UNIVERSE_MIN,
  createSacnSource, isSacnUniverse, sacnMulticastAddr, sacnUniverseFor, type SacnSource,
} from './sacn.js';

/** The part of a dgram socket this uses. */
export interface UdpSocket {
  send(msg: Buffer, port: number, host: string, done: (err: Error | null) => void): void;
}

export interface OutputOpts {
  /**
   * The socket to send on, or null while there is none. Multicast leaves by one
   * network at a time, so sACN names the one it wants by an address on it.
   */
  socket: (network?: string) => UdpSocket | null;
  onSendError: (protocol: string, target: string, err: NodeJS.ErrnoException) => void;
  onSendOk?: (protocol: string) => void;
  /** Something about the scene that keeps light from arriving. Said once each. */
  onProblem: (id: string, text: string) => void;
  log?: (line: string) => void;
  /** How many frames of mock output go by for each line logged. */
  mockInterval?: () => number;
  sacn?: SacnSource;
}

export interface Output {
  send(universe: number, channels: readonly number[], target: Target, previous?: readonly number[]): void;
  /** What a universe is called on the wire, for the frame router. */
  address(target: Target, universe: number): string;
  /**
   * End the sACN streams that are not in `stillUsed`, so a receiver lets go of
   * gobo at once instead of after its 2.5 s timeout. Returns whether `target`
   * was sACN.
   */
  leave(target: Target, stillUsed?: ReadonlySet<string>): boolean;
  /** Forget which sACN problems were reported, because the mapping is new. */
  forgetProblems(): void;
  /** Resolves once every packet handed to the socket has left it. */
  flushed(): Promise<void>;
}

const NONE: ReadonlySet<string> = new Set();
const DARK: readonly number[] = new Array<number>(512).fill(0);

/** What a stream is called: its universe, and the network when one was named. */
function sacnAddress(universe: number, network?: string): string {
  return network === undefined ? `sacn ${universe}` : `sacn ${universe} on ${network}`;
}

export function createOutput(opts: OutputOpts): Output {
  const log = opts.log ?? ((line) => console.log(line));
  const sacn = opts.sacn ?? createSacnSource();
  const sent = { artnet: 0, sacn: 0, osc: 0, mock: 0 };

  /** The sACN streams that are open, by the name address() gives them. */
  const streams = new Map<string, { universe: number; priority: number; network?: string }>();
  /** The scene universe that last lit each wire universe, and the one it took
   *  over from. */
  const wireUse = new Map<number, { scene: number; before?: number }>();
  const reported = new Set<string>();

  let inFlight = 0;
  let waiting: Array<() => void> = [];

  function put(protocol: string, msg: Buffer, port: number, host: string, network?: string): void {
    const socket = opts.socket(network);
    if (!socket) return;
    let settled = false;
    const done = (err: Error | null): void => {
      if (settled) return;
      settled = true;
      inFlight--;
      if (err) opts.onSendError(protocol, `${host}:${port}`, err as NodeJS.ErrnoException);
      else opts.onSendOk?.(protocol);
      if (inFlight === 0) {
        for (const fn of waiting) fn();
        waiting = [];
      }
    };
    inFlight++;
    // A bad address or a socket that has just closed throws here rather than
    // through the callback, and these sends run inside timers and close
    // handlers, where a throw takes the process down with the rig still lit.
    try {
      socket.send(msg, port, host, done);
    } catch (err) {
      done(err as Error);
    }
  }

  function problem(id: string, text: string): void {
    if (reported.has(id)) return;
    reported.add(id);
    opts.onProblem(id, text);
  }

  /** The first packet and every hundredth, so the log shows it is moving. */
  function worthLogging(count: number): boolean {
    return count === 1 || count % 100 === 0;
  }

  function active(channels: readonly number[]): number {
    return channels.filter((v) => v > 0).length;
  }

  function sendArtNet(universe: number, channels: readonly number[], host: string, port: number): void {
    if (universe > ARTNET_UNIVERSE_MAX) {
      // The address is 15 bits, so a higher one would arrive somewhere else.
      problem(`artnet-range:${universe}`,
        `Art-Net: scene uni ${universe} is past the last Art-Net universe, ${ARTNET_UNIVERSE_MAX}, so it is not sent. Use a lower one`);
      return;
    }
    put('Art-Net', buildArtDmxPacket(universe, channels), port, host);
    sent.artnet++;
    if (worthLogging(sent.artnet)) {
      log(`[bridge] ArtNet → ${host}:${port} uni${universe} (${active(channels)} active ch, packet #${sent.artnet})`);
    }
  }

  function sendSacn(
    sceneUniverse: number, channels: readonly number[], base: number, priority: number, network?: string,
  ): void {
    const universe = sacnUniverseFor(sceneUniverse, base);

    if (!isSacnUniverse(universe)) {
      // Only a scene universe can land here: scene uni 0 maps to the base,
      // which targetOf() has already forced into range.
      problem(`sacn-range:${sceneUniverse}`,
        `sACN: scene uni ${sceneUniverse} is outside the legal E1.31 range `
        + `${SACN_UNIVERSE_MIN}-${SACN_UNIVERSE_MAX}, so it is not sent. Use a universe inside it`);
      return;
    }

    // Setting the base to B while the scene also writes universe B directly
    // points scene uni 0 and scene uni B at the same wire universe. Both still
    // send and each frame overwrites the other, so a fixture flickers between
    // two looks. Name both scene universes rather than merging silently.
    //
    // Two that are both in use take turns, frame by frame. One look moving from
    // one to the other does not, so it takes a turn and a turn back to count.
    if (active(channels) > 0) {
      const last = wireUse.get(universe);
      if (last === undefined || last.scene === sceneUniverse) {
        wireUse.set(universe, { scene: sceneUniverse });
      } else {
        const other = last.scene;
        if (last.before === sceneUniverse) {
          problem(`sacn-clash:${universe}`,
            `sACN: scene uni ${Math.min(other, sceneUniverse)} and scene uni ${Math.max(other, sceneUniverse)} both go out as sACN uni ${universe} and overwrite `
            + `each other, because scene uni 0 is sent on the base universe (${base}). Move one of them, `
            + 'or pick another base with sacn(<base>)');
        }
        wireUse.set(universe, { scene: sceneUniverse, before: other });
      }
    }

    streams.set(sacnAddress(universe, network), { universe, priority, network });
    const addr = sacnMulticastAddr(universe);
    put('sACN', sacn.packet(universe, channels, priority), SACN_PORT, addr, network);
    sent.sacn++;
    if (worthLogging(sent.sacn)) {
      log(`[bridge] sACN → ${addr}:${SACN_PORT} scene uni ${sceneUniverse} → sACN uni ${universe} `
        + `(${active(channels)} active ch, packet #${sent.sacn})`);
    }
  }

  function sendOsc(
    universe: number, channels: readonly number[], host: string, port: number, previous?: readonly number[],
  ): void {
    // Bundles, not a datagram per channel. A channel goes in when it is lit, or
    // when it was lit last frame and has gone out: a receiver holds its last
    // value, so a channel that merely stops being mentioned would stay put.
    const packets = oscPacketsFor(universe, channels, previous);
    for (const msg of packets) put('OSC', msg, port, host);
    sent.osc++;
    if (worthLogging(sent.osc)) {
      log(`[bridge] OSC → ${host}:${port} uni${universe} `
        + `(${active(channels)} active ch in ${packets.length} packet(s), frame #${sent.osc})`);
    }
  }

  /**
   * Console output for when no rig is attached. The interval is configurable
   * (mock.logIntervalFrames) because the send rate is.
   */
  function sendMock(universe: number, channels: readonly number[]): void {
    sent.mock++;
    const interval = Math.max(1, Math.floor(opts.mockInterval?.() ?? 30));
    if (sent.mock % interval !== 0) return;
    const lit = channels.map((v, i) => ({ ch: i + 1, v })).filter(({ v }) => v > 0);
    if (lit.length > 0) log(`[mock] uni${universe} | ${lit.map(({ ch, v }) => `ch${ch}=${v}`).join('  ')}`);
  }

  return {
    // No `default:` on purpose. Every mode is listed and validated before it
    // becomes a target; a catch-all branch would route a mistyped mode into
    // mock with no complaint.
    send(universe, channels, target, previous) {
      switch (target.mode) {
        case 'artnet':
          sendArtNet(universe, channels, target.host, target.port);
          break;
        case 'sacn':
          sendSacn(universe, channels, target.base, target.priority, target.network);
          break;
        case 'osc':
          sendOsc(universe, channels, target.host, target.port, previous);
          break;
        case 'mock':
          sendMock(universe, channels);
          break;
      }
    },

    address(target, universe) {
      switch (target.mode) {
        case 'artnet':
        case 'osc':
          return `${target.mode} ${target.host}:${target.port} ${universe}`;
        case 'sacn':
          return sacnAddress(sacnUniverseFor(universe, target.base), target.network);
        case 'mock':
          return `mock ${universe}`;
      }
    },

    leave(target, stillUsed = NONE) {
      if (target.mode !== 'sacn') return false;
      for (const [name, { universe, priority, network }] of streams) {
        if (stillUsed.has(name)) continue;
        for (let i = 0; i < SACN_TERMINATE_PACKETS; i++) {
          put('sACN', sacn.packet(universe, DARK, priority, true), SACN_PORT, sacnMulticastAddr(universe), network);
        }
        streams.delete(name);
      }
      return true;
    },

    forgetProblems() {
      reported.clear();
      wireUse.clear();
    },

    flushed() {
      if (inFlight === 0) return Promise.resolve();
      return new Promise((done) => waiting.push(done));
    },
  };
}
