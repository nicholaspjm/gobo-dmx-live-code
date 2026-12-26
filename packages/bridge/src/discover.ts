/**
 * Finding the Art-Net nodes on the network.
 *
 * "What is the node's address?" is the question that stops most first
 * connections. Art-Net has an answer: a controller broadcasts an ArtPoll and
 * every node says who it is. This sends one when the page asks, listens for a
 * moment and closes, so nothing is polled in the background.
 *
 * It listens on the Art-Net port, because that is where nodes answer, whatever
 * port they were asked from. Other programs here may be using that port to
 * receive (TouchDesigner, a visualiser), so it never binds to every address:
 * one socket per network hears the answers sent to this computer there, a
 * second hears the ones older nodes broadcast, and frames sent within this
 * computer go on reaching whoever they were for.
 */

import { createSocket, type Socket } from 'dgram';

import { ARTNET_PORT } from './artnet.js';
import type { LocalNetwork } from './networks.js';

export interface FoundNode {
  ip: string;
  /** What the node calls itself. */
  name: string;
  /** The Art-Net universes its outputs are set to, lowest first. */
  universes: number[];
}

/** The spec has a node answer within a second, and a busy one is a little late. */
export const LISTEN_MS = 2500;
const ASK_AGAIN_MS = 800;
const MAX_NODES = 64;

const HEADER = Buffer.from('Art-Net\0', 'ascii');
const OP_POLL = 0x2000;
const OP_POLL_REPLY = 0x2100;

/** ArtPoll: who is there? Asks for no further messages. */
export function buildArtPoll(): Buffer {
  const buf = Buffer.alloc(14);
  HEADER.copy(buf, 0);
  buf.writeUInt16LE(OP_POLL, 8);
  buf.writeUInt16BE(14, 10);
  // Flags and the lowest priority of diagnostics to send: none of either.
  return buf;
}

/** Text off the wire: up to the first zero, printable characters only. */
function text(buf: Buffer, at: number, length: number): string {
  const field = buf.subarray(at, at + length);
  const end = field.indexOf(0);
  return field.subarray(0, end < 0 ? length : end).toString('latin1').replace(/[^\x20-\x7e\xa0-\xff]/g, '').trim();
}

/**
 * Read an ArtPollReply, or null for anything else.
 *
 *   10..13   IP address
 *   18, 19   Net and Sub-Net: bits 14..8 and 7..4 of every universe below
 *   26..43   short name,  44..107 long name
 *   173      how many ports it has, at most 4
 *   174..177 the ports: bit 7 is set where DMX comes out
 *   190..193 the low four bits of each output's universe
 *
 * A node with more than four outputs answers once for every four.
 */
export function readPollReply(buf: Buffer, from: string): FoundNode | null {
  if (buf.length < 194 || !buf.subarray(0, 8).equals(HEADER) || buf.readUInt16LE(8) !== OP_POLL_REPLY) return null;
  const base = ((buf[18] & 0x7f) << 8) | ((buf[19] & 0x0f) << 4);
  const universes: number[] = [];
  for (let port = 0; port < Math.min(4, buf[173]); port++) {
    if ((buf[174 + port] & 0x80) !== 0) universes.push(base | (buf[190 + port] & 0x0f));
  }
  // The address it answered from is one that works from here. The one inside
  // the packet can be a node's idea of itself from another network.
  return { ip: from, name: text(buf, 26, 18) || text(buf, 44, 64) || 'Art-Net node', universes };
}

/** Add what one answer says to what is known. */
export function addNode(found: Map<string, FoundNode>, node: FoundNode): void {
  const known = found.get(node.ip);
  if (known === undefined && found.size >= MAX_NODES) return;
  const universes = [...new Set([...(known?.universes ?? []), ...node.universes])].sort((a, b) => a - b);
  found.set(node.ip, { ip: node.ip, name: known?.name ?? node.name, universes });
}

const byAddress = (a: FoundNode, b: FoundNode): number =>
  a.ip.localeCompare(b.ip, 'en', { numeric: true });

export interface DiscoverOpts {
  networks: readonly LocalNetwork[];
  /** Where nodes are asked. */
  port?: number;
  /** Where answers are listened for. The same, except in a test. */
  listenPort?: number;
  listenMs?: number;
  /** Called with everything found so far, each time that grows. */
  onFound?: (nodes: FoundNode[]) => void;
}

/**
 * Ask every network once and again, and resolve with what answered. Rejects
 * when no network could be asked at all.
 */
export async function findNodes(opts: DiscoverOpts): Promise<FoundNode[]> {
  const port = opts.port ?? ARTNET_PORT;
  const listenPort = opts.listenPort ?? port;
  const listenMs = opts.listenMs ?? LISTEN_MS;
  const found = new Map<string, FoundNode>();
  const own = new Set(opts.networks.map((n) => n.address));
  const sockets: Socket[] = [];
  const poll = buildArtPoll();
  let failure: Error | null = null;

  const open = (address: string): Promise<Socket | null> => new Promise((done) => {
    const socket = createSocket({ type: 'udp4', reuseAddr: true });
    sockets.push(socket);
    socket.on('error', (err) => {
      failure ??= err;
      done(null);
    });
    socket.on('message', (msg, from) => {
      const node = readPollReply(msg, from.address);
      if (node === null) return;
      // A program on this computer that takes Art-Net is reached at 127.0.0.1,
      // which is what artnet() with no address already does.
      if (own.has(node.ip) && node.universes.length === 0) return;
      const before = JSON.stringify([...found.values()]);
      addNode(found, node);
      if (JSON.stringify([...found.values()]) !== before) opts.onFound?.([...found.values()].sort(byAddress));
    });
    socket.bind({ port: listenPort, address }, () => done(socket));
  });

  let asked = 0;
  try {
    await Promise.all(opts.networks.map(async ({ address, broadcast }) => {
      const ears = broadcast === address ? null : open(broadcast);
      const socket = await open(address);
      // Windows does not bind to a broadcast address, and hears broadcasts on
      // the other socket.
      await ears;
      if (socket === null) return;
      socket.setBroadcast(true);
      const ask = (): void => socket.send(poll, port, broadcast, (err) => {
        if (err) failure ??= err;
      });
      ask();
      asked++;
      const again = setTimeout(ask, Math.min(ASK_AGAIN_MS, listenMs / 2));
      again.unref();
    }));
    if (asked === 0) throw failure ?? new Error('this computer is not on a network');
    await new Promise((done) => setTimeout(done, listenMs));
  } finally {
    for (const socket of sockets) {
      try { socket.close(); } catch { /* never opened */ }
    }
  }
  return [...found.values()].sort(byAddress);
}
