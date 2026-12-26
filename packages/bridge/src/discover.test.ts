/**
 * Finding Art-Net nodes, against nodes on 127.0.0.1. Nothing here is sent to
 * the network.
 */

import { createSocket } from 'dgram';
import { afterEach, describe, expect, it } from 'vitest';
import { addNode, buildArtPoll, findNodes, readPollReply, type FoundNode } from './discover.js';

const cleanups: Array<() => void> = [];
afterEach(() => { for (const fn of cleanups.splice(0)) fn(); });

/** An answer as a node sends it, with the outputs on these universes. */
function reply({ name = 'Node 4', net = 0, sub = 0, outs = [0], ports = outs.length, long = '' } = {}): Buffer {
  const buf = Buffer.alloc(239);
  buf.write('Art-Net\0', 0, 'ascii');
  buf.writeUInt16LE(0x2100, 8);
  buf.set([2, 0, 0, 9], 10);
  buf[18] = net;
  buf[19] = sub;
  buf.write(name, 26, 17, 'latin1');
  buf.write(long, 44, 63, 'latin1');
  buf[173] = ports;
  outs.forEach((u, i) => { buf[174 + i] = 0x80; buf[190 + i] = u; });
  return buf;
}

describe('reading an answer', () => {
  it('has the name, the address it came from and the universes of its outputs', () => {
    expect(readPollReply(reply({ outs: [0, 1, 2, 3] }), '10.0.0.5')).toEqual({ ip: '10.0.0.5', name: 'Node 4', universes: [0, 1, 2, 3] });
    expect(readPollReply(reply({ net: 1, sub: 2, outs: [3] }), '10.0.0.5')?.universes).toEqual([256 + 32 + 3]);
  });

  it('leaves out ports that are inputs, or that it does not have', () => {
    const buf = reply({ outs: [4, 5, 6] });
    buf[175] = 0x40;
    expect(readPollReply(buf, 'x')?.universes).toEqual([4, 6]);
    expect(readPollReply(reply({ outs: [4, 5, 6], ports: 1 }), 'x')?.universes).toEqual([4]);
    expect(readPollReply(reply({ outs: [4, 5], ports: 200 }), 'x')?.universes).toEqual([4, 5]);
  });

  it('falls back to the long name, and takes out what cannot be printed', () => {
    expect(readPollReply(reply({ name: '', long: 'Stage left' }), 'x')?.name).toBe('Stage left');
    expect(readPollReply(reply({ name: 'a\x07\x1bb' }), 'x')?.name).toBe('ab');
    expect(readPollReply(reply({ name: '' }), 'x')?.name).toBe('Art-Net node');
  });

  it('is null for anything else', () => {
    expect(readPollReply(buildArtPoll(), 'x')).toBeNull();
    expect(readPollReply(reply().subarray(0, 100), 'x')).toBeNull();
    const dmx = reply();
    dmx.writeUInt16LE(0x5000, 8);
    expect(readPollReply(dmx, 'x')).toBeNull();
  });

  it('puts the answers of an eight-output node together', () => {
    const found = new Map<string, FoundNode>();
    addNode(found, { ip: 'a', name: 'Eight', universes: [4, 5, 6, 7] });
    addNode(found, { ip: 'a', name: 'Eight', universes: [0, 1, 2, 3, 4] });
    expect([...found.values()]).toEqual([{ ip: 'a', name: 'Eight', universes: [0, 1, 2, 3, 4, 5, 6, 7] }]);
  });
});

describe('looking for nodes', () => {
  const here = { address: '127.0.0.1', netmask: '255.0.0.0', broadcast: '127.0.0.1' };

  /** Something on 127.0.0.1 that answers each poll with these. */
  async function node(...answers: Buffer[]): Promise<{ port: number; polls: Buffer[] }> {
    const socket = createSocket('udp4');
    const polls: Buffer[] = [];
    socket.on('message', (msg, from) => {
      polls.push(msg);
      for (const a of answers) socket.send(a, from.port, from.address);
    });
    await new Promise<void>((done) => socket.bind(0, '127.0.0.1', done));
    cleanups.push(() => socket.close());
    return { port: socket.address().port, polls };
  }

  it('asks twice, and hears who answers', async () => {
    const n = await node(reply({ outs: [0, 1] }), Buffer.from('something else'), reply({ outs: [2] }));
    const steps: number[][] = [];
    const nodes = await findNodes({
      networks: [here], port: n.port, listenPort: 0, listenMs: 200, onFound: (all) => steps.push(all[0].universes),
    });
    expect(nodes).toEqual([{ ip: '127.0.0.1', name: 'Node 4', universes: [0, 1, 2] }]);
    expect(steps).toEqual([[0, 1], [0, 1, 2]]);
    expect(n.polls).toEqual([buildArtPoll(), buildArtPoll()]);
    expect(buildArtPoll().toString('hex')).toBe('4172742d4e6574000020000e0000');
  });

  it('finds nothing where nothing answers', async () => {
    const n = await node();
    expect(await findNodes({ networks: [here], port: n.port, listenPort: 0, listenMs: 50 })).toEqual([]);
  });

  it('says so when there is no network to ask', async () => {
    await expect(findNodes({ networks: [], listenMs: 10 })).rejects.toThrow('not on a network');
  });
});
