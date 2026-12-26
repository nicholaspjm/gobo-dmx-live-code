/**
 * What reaches the socket.
 *
 * The socket is a list. sACN is multicast, so a real one would put every packet
 * here on whatever network the tests run on.
 */

import { describe, it, expect } from 'vitest';
import type { Target } from './config.js';
import { createFrameRouter } from './frames.js';
import { createOutput, type UdpSocket } from './output.js';

interface Packet { host: string; port: number; msg: Buffer }

const sacnTo = (base: number, priority = 100): Target => ({ mode: 'sacn', base, priority });
const oscTo = (port: number): Target => ({ mode: 'osc', host: '127.0.0.1', port });

function harness(target: Target, socket?: UdpSocket) {
  const packets: Packet[] = [];
  const errors: string[] = [];
  const problems: string[] = [];
  const timers: Array<() => void> = [];
  const fake: UdpSocket = socket ?? {
    send: (msg, port, host, done) => { packets.push({ host, port, msg }); done(null); },
  };
  const output = createOutput({
    socket: () => fake,
    onSendError: (protocol, to, err) => errors.push(`${protocol} ${to} ${err.code}`),
    onProblem: (id) => problems.push(id),
    log: () => {},
  });
  const router = createFrameRouter<Target>({
    target, send: output.send, address: output.address, leave: output.leave,
    setTimer: (fn) => timers.push(fn), clearTimer: () => {},
  });
  return { packets, errors, problems, output, router, runTimers: () => { for (const fn of timers.splice(0)) fn(); } };
}

/** Universe, first level and options byte of an sACN packet. */
const sacn = (p: Packet): number[] => [p.msg.readUInt16BE(113), p.msg[126], p.msg[112]];

describe('sACN output', () => {
  it('goes to the group for its universe', () => {
    const h = harness(sacnTo(1));
    h.router.handle(300, [255]);
    expect(h.packets.map((p) => [p.host, p.port])).toEqual([['239.255.1.44', 5568]]);
  });

  it('uses the socket for the network the line names', () => {
    const asked: Array<string | undefined> = [];
    const output = createOutput({
      socket: (network) => { asked.push(network); return { send: (_m, _p, _h, done) => done(null) }; },
      onSendError: () => {}, onProblem: () => {}, log: () => {},
    });
    output.send(0, [255], { mode: 'sacn', base: 1, priority: 100, network: '2.0.0.10' });
    output.send(0, [255], sacnTo(1));
    expect(new Set(asked)).toEqual(new Set(['2.0.0.10', undefined]));
  });

  it('ends its streams when the output changes, after one dark frame', () => {
    const h = harness(sacnTo(1));
    h.router.handle(0, [255]);
    h.packets.length = 0;
    h.router.retarget({ mode: 'artnet', host: '127.0.0.1', port: 6454 });
    h.runTimers();
    const old = h.packets.filter((p) => p.port === 5568);
    expect(old.map(sacn)).toEqual([[1, 0, 0], [1, 0, 0x40], [1, 0, 0x40], [1, 0, 0x40]]);
    expect(h.packets.at(-1)?.msg[18]).toBe(255);
  });

  it('keeps a stream open that the new base still uses', () => {
    const h = harness(sacnTo(1));
    h.router.handle(0, [255]);
    h.router.handle(1, [100]);
    h.router.handle(2, [50]);
    h.packets.length = 0;
    h.router.retarget(sacnTo(5));
    expect(h.packets.map(sacn)).toEqual([[5, 255, 0]]);
  });

  it('does not end anything when a scene is run again', () => {
    const h = harness(sacnTo(1));
    h.router.handle(0, [255]);
    h.router.handle(0, [0]);
    h.packets.length = 0;
    h.router.retarget(sacnTo(1));
    expect(h.packets).toEqual([]);
  });

  it('takes a new priority without going dark', () => {
    const h = harness(sacnTo(1));
    h.router.handle(0, [255]);
    h.router.retarget(sacnTo(1, 150));
    h.router.handle(0, [255]);
    expect(h.packets.map((p) => [p.msg[126], p.msg[108]])).toEqual([[255, 100], [255, 150]]);
  });

  it('reports two scene universes on one wire universe once', () => {
    const h = harness(sacnTo(1));
    for (let i = 0; i < 3; i++) { h.router.handle(0, [255]); h.router.handle(1, [3]); }
    expect(h.problems).toEqual(['sacn-clash:1']);
    h.output.forgetProblems();
    for (let i = 0; i < 3; i++) { h.router.handle(0, [255]); h.router.handle(1, [3]); }
    expect(h.problems).toHaveLength(2);
  });

  it('does not send a universe E1.31 does not have', () => {
    const h = harness(sacnTo(1));
    h.router.handle(64000, [255]);
    expect(h.packets).toEqual([]);
    expect(h.problems).toEqual(['sacn-range:64000']);
  });
});

describe('OSC output', () => {
  it('says the zeros again in every repeat of a blackout', () => {
    const h = harness(oscTo(9000));
    h.router.handle(0, [255, 0, 10]);
    h.packets.length = 0;
    h.router.handle(0, [0, 0, 0]);
    h.runTimers();
    expect(h.packets).toHaveLength(3);
    for (const p of h.packets) {
      expect(p.msg).toEqual(h.packets[0].msg);
      expect(p.msg.includes('/gobo/0/1')).toBe(true);
      expect(p.msg.includes('/gobo/0/3')).toBe(true);
    }
  });

  it('tells each target only what it was sent', () => {
    const h = harness(oscTo(9000));
    h.router.handle(0, [255]);
    h.router.retarget(oscTo(9001));
    expect(h.packets.map((p) => p.port)).toEqual([9000, 9000, 9001]);
  });
});

describe('a send that fails', () => {
  it('is reported when the socket throws, instead of ending the process', async () => {
    const h = harness({ mode: 'artnet', host: '2.0.0.1', port: 6454 }, {
      send: () => { throw Object.assign(new Error('closed'), { code: 'ERR_SOCKET_DGRAM_NOT_RUNNING' }); },
    });
    expect(() => h.router.handle(0, [255])).not.toThrow();
    expect(h.errors).toEqual(['Art-Net 2.0.0.1:6454 ERR_SOCKET_DGRAM_NOT_RUNNING']);
    await h.output.flushed();
  });

  it('holds flushed() until every packet has left', async () => {
    let finish: () => void = () => {};
    const h = harness({ mode: 'artnet', host: '2.0.0.1', port: 6454 }, {
      send: (_msg, _port, _host, done) => { finish = () => done(null); },
    });
    h.router.handle(0, [255]);
    let left = false;
    const flushed = h.output.flushed().then(() => { left = true; });
    await Promise.resolve();
    expect(left).toBe(false);
    finish();
    await flushed;
    expect(left).toBe(true);
  });
});

describe('a scene that changes universe', () => {
  it('is not two universes fighting over one', () => {
    const h = harness(sacnTo(1));
    for (let i = 0; i < 3; i++) h.router.handle(0, [255]);
    for (let i = 0; i < 3; i++) { h.router.handle(1, [255]); h.router.handle(0, [0]); }
    expect(h.problems).toEqual([]);
  });
});

describe('Art-Net output', () => {
  it('refuses a universe past its last one, which would arrive as another', () => {
    const h = harness({ mode: 'artnet', host: '127.0.0.1', port: 6454 });
    h.router.handle(32768, [255]);
    expect(h.packets).toEqual([]);
    expect(h.problems).toEqual(['artnet-range:32768']);
    h.router.handle(32767, [255]);
    expect(h.packets).toHaveLength(1);
  });
});
