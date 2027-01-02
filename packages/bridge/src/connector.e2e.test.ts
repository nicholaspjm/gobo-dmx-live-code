/**
 * The whole connector, from the page's socket to the wire.
 *
 * It runs as its own process on a spare port, and every packet it sends goes to
 * 127.0.0.1. sACN has no address to point there, so it is left to
 * output.test.ts, which never opens a socket.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'child_process';
import { createSocket, type Socket } from 'dgram';
import { createServer } from 'net';
import { fileURLToPath } from 'url';
import { WebSocket } from 'ws';

const ENTRY = fileURLToPath(new URL('./index.ts', import.meta.url));
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

async function until(test: () => boolean, what: string, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await wait(10);
  }
}

const cleanups: Array<() => void> = [];
afterEach(() => { for (const fn of cleanups.splice(0)) fn(); });

function freePort(): Promise<number> {
  return new Promise((done) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
}

/** An Art-Net node: the first level of every frame, in order. */
async function node(): Promise<{ port: number; levels: number[] }> {
  const socket: Socket = createSocket('udp4');
  const levels: number[] = [];
  socket.on('message', (m) => levels.push(m[18]));
  await new Promise<void>((done) => socket.bind(0, '127.0.0.1', done));
  cleanups.push(() => socket.close());
  return { port: socket.address().port, levels };
}

interface Rig {
  child: ChildProcess;
  exited: Promise<number | null>;
  log: () => string;
  page: () => Promise<Page>;
}

interface Page {
  ws: WebSocket;
  heard: Array<Record<string, unknown>>;
  artnet: (port: number) => void;
  dmx: (level: number, extra?: object) => void;
}

async function connector(): Promise<Rig> {
  const port = await freePort();
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', ENTRY, '--no-open', '--no-install', '--no-update', '--config', '/nonexistent/bridge.config.json'],
    { env: { ...process.env, GOBO_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  cleanups.push(() => child.kill('SIGKILL'));
  let log = '';
  child.stdout?.on('data', (d) => { log += d; });
  child.stderr?.on('data', (d) => { log += d; });
  const exited = new Promise<number | null>((done) => child.on('exit', (code) => done(code)));
  await until(() => log.includes('output:'), 'the connector to start', 20_000);

  return {
    child, exited, log: () => log,
    page: async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: 'https://gobolive.cc' });
      const heard: Page['heard'] = [];
      ws.on('message', (m) => heard.push(JSON.parse(String(m)) as Record<string, unknown>));
      await new Promise((done, fail) => { ws.on('open', done); ws.on('error', fail); });
      cleanups.push(() => ws.terminate());
      return {
        ws, heard,
        artnet: (to) => ws.send(JSON.stringify({ type: 'config', mode: 'artnet', artnet: { host: '127.0.0.1', port: to } })),
        dmx: (level, extra) => ws.send(JSON.stringify({ type: 'dmx', universes: { 0: [level, 0, 0] }, ...extra })),
      };
    },
  };
}

describe('the connector', () => {
  it('says hello, then how its output is doing', async () => {
    const rig = await connector();
    const page = await rig.page();
    await until(() => page.heard.length >= 2, 'two messages');
    expect(page.heard[0]).toMatchObject({ type: 'hello' });
    expect(page.heard[1]).toMatchObject({ type: 'status', output: { mode: 'mock' }, problems: [] });
  }, 30_000);

  it('darkens the driving page\'s light when it closes, with another page open', async () => {
    const rig = await connector();
    const a = await node();
    const [driving] = [await rig.page(), await rig.page()];
    driving.artnet(a.port);
    driving.dmx(255);
    await until(() => a.levels.includes(255), 'light');
    driving.ws.close();
    await until(() => a.levels.filter((v) => v === 0).length === 3, 'three dark frames');
    expect(a.levels.at(-1)).toBe(0);
  }, 30_000);

  it('gives the lights to the page that ran last, and tells the other', async () => {
    const rig = await connector();
    const a = await node();
    const [one, two] = [await rig.page(), await rig.page()];
    one.artnet(a.port);
    one.ws.send(JSON.stringify({ type: 'ran', page: 'one' }));
    one.dmx(100);
    await until(() => a.levels.includes(100), 'the first page');
    two.ws.send(JSON.stringify({ type: 'ran', page: 'two' }));
    two.dmx(200);
    await until(() => a.levels.includes(200), 'the second page');
    one.dmx(101);
    // Status messages come and go in between, so only these are looked at. The
    // frame and the message travel apart, so each is waited for.
    const told = (): unknown[] => one.heard.filter((m) => m.type === 'held').map((m) => m.universes);
    await until(() => told().length >= 1, 'the first page to be told');
    expect(told()).toEqual([[0]]);
    two.ws.close();
    await until(() => a.levels.at(-1) === 101, 'the first page to have them back');
    await until(() => told().length >= 2, 'the first page to be told again');
    expect(told()).toEqual([[0], []]);
    expect(a.levels).not.toContain(0);
  }, 30_000);

  it('leaves a head pointing where it was when the page closes', async () => {
    const rig = await connector();
    const a = await node();
    const page = await rig.page();
    page.artnet(a.port);
    // The node reads channel 1, which here is the pan. The rest is not a list
    // of channels and is ignored.
    page.dmx(90, { aim: { 0: [1, 'x', 0, 513] } });
    await until(() => a.levels.length >= 1, 'the look');
    page.ws.close();
    await until(() => rig.log().includes('app disconnected'), 'the connector to notice');
    const before = a.levels.length;
    await until(() => a.levels.length >= before + 2, 'the repeats');
    expect(new Set(a.levels)).toEqual(new Set([90]));
  }, 30_000);

  it('darkens the node it is leaving, and lights the new one', async () => {
    const rig = await connector();
    const [a, b] = [await node(), await node()];
    const page = await rig.page();
    page.artnet(a.port);
    page.dmx(255);
    await until(() => a.levels.includes(255), 'light on the first node');
    page.artnet(b.port);
    await until(() => a.levels.at(-1) === 0, 'the first node to go dark');
    await until(() => b.levels.at(-1) === 255, 'the look on the second node');
  }, 30_000);

  it('keeps its output, and tells the page, when a port cannot be used', async () => {
    const rig = await connector();
    const a = await node();
    const page = await rig.page();
    page.artnet(a.port);
    page.artnet(70000);
    page.dmx(200);
    await until(() => a.levels.includes(200), 'light on the working output');
    await until(() => page.heard.some((m) => JSON.stringify(m).includes('port 70000')), 'a status that names the port');
    page.ws.close();
    await until(() => a.levels.at(-1) === 0, 'dark');
    expect(rig.child.exitCode).toBeNull();
  }, 30_000);

  it('carries on after a message with nonsense for levels', async () => {
    const rig = await connector();
    const to = await node();
    const page = await rig.page();
    page.artnet(to.port);
    const send = (universes: object, extra?: object): void => page.ws.send(JSON.stringify({ type: 'dmx', universes, ...extra }));
    page.dmx(200);
    await until(() => to.levels.includes(200), 'the first look');
    send({ 0: [255, { valueOf: 1, toString: 1 }] });
    send({ 1: 'on' }, { blackout: true });
    send({ 2: null, x: [1] });
    await wait(2000);
    expect(rig.child.exitCode).toBe(null);
    to.levels.length = 0;
    page.dmx(77);
    await until(() => to.levels.includes(77), 'the next good frame');
  }, 30_000);

  it('repeats a stop that says it is one, even when it thinks the rig is dark', async () => {
    const rig = await connector();
    const a = await node();
    const page = await rig.page();
    page.artnet(a.port);
    page.dmx(0, { blackout: true });
    await until(() => a.levels.length === 3, 'three dark frames');
    expect(a.levels).toEqual([0, 0, 0]);
  }, 30_000);

  it('sends a held look again while the page is quiet', async () => {
    const rig = await connector();
    const a = await node();
    const page = await rig.page();
    page.artnet(a.port);
    page.dmx(255);
    await until(() => a.levels.length >= 3, 'two repeats', 5000);
    expect(new Set(a.levels)).toEqual(new Set([255]));
  }, 30_000);

  // Windows has no signal a program can act on.
  it.skipIf(process.platform === 'win32').each(['SIGINT', 'SIGTERM', 'SIGHUP'] as const)(
    'goes dark on %s with a page still streaming, and leaves with 0',
    async (signal) => {
      const rig = await connector();
      const a = await node();
      const page = await rig.page();
      page.artnet(a.port);
      const stream = setInterval(() => page.dmx(255), 25);
      cleanups.push(() => clearInterval(stream));
      await until(() => a.levels.includes(255), 'light');
      rig.child.kill(signal);
      expect(await rig.exited).toBe(0);
      await wait(50);
      expect(a.levels.slice(-3)).toEqual([0, 0, 0]);
    },
    30_000,
  );

  it('keeps going with nowhere left to print, and darkens the light when the page closes', async () => {
    const rig = await connector();
    const page = await rig.page();
    const a = await node();
    page.artnet(a.port);
    page.dmx(255);
    await until(() => a.levels.includes(255), 'light');
    rig.child.stdout?.destroy();
    rig.child.stderr?.destroy();
    page.ws.close();
    await until(() => a.levels.at(-1) === 0, 'the light to go out');
    // Opening and closing a page each print a line, and the first lost one is
    // what used to end it.
    const next = await rig.page();
    next.artnet(a.port);
    next.dmx(200);
    await until(() => a.levels.at(-1) === 200, 'light from the next page');
    expect(rig.child.exitCode).toBeNull();
  }, 30_000);

  // Windows has no signal to send another process: kill() ends it on the spot.
  it.skipIf(process.platform === 'win32')('stops when its terminal has gone and nothing can be printed', async () => {
    const rig = await connector();
    const page = await rig.page();
    const a = await node();
    page.artnet(a.port);
    page.dmx(255);
    await until(() => a.levels.includes(255), 'light');
    rig.child.stdout?.destroy();
    rig.child.stderr?.destroy();
    rig.child.kill('SIGHUP');
    const left = await Promise.race([rig.exited, wait(5000).then(() => 'still running')]);
    expect(left).toBe(0);
    expect(a.levels.at(-1)).toBe(0);
  }, 30_000);
});
