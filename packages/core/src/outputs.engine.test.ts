/**
 * What a run does with the outputs: takes up the ones it names, lets go of the
 * ones it no longer does, and says when two universes share one on the wire.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});

class FakeSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = 0;
  bufferedAmount = 0;
  sent: Array<Record<string, any>> = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) { FakeSocket.all.push(this); }
  send(s: string): void { this.sent.push(JSON.parse(s)); }
  close(): void { this.readyState = 3; }
  up(): this { this.readyState = 1; this.onopen?.(); return this; }
}

type Core = typeof import('./index.js');
let core: Core;
let connector: FakeSocket;

beforeAll(async () => {
  vi.stubGlobal('window', { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert });
  vi.stubGlobal('document', inert);
  vi.stubGlobal('WebSocket', FakeSocket);
  const box = { open: async () => {}, close: async () => {}, writable: new WritableStream<Uint8Array>() };
  vi.stubGlobal('navigator', { userAgent: '', serial: { requestPort: async () => box, getPorts: async () => [box] } });
  core = await import('./index.js');
  await core.initStrudel();
  await core.connectUsbDmx();
}, 30_000);

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  core.disconnectDirect();
  core.releaseConnector();
  core.setUsbUniverse(null);
  core.connectBridge();
  connector = FakeSocket.all[FakeSocket.all.length - 1].up();
});
afterEach(() => { vi.restoreAllMocks(); });

/** Run a scene, send one frame of it, and hand back the run's warning. */
function run(code: string): string {
  const r = core.evalCode(code);
  if (!r.success) throw new Error(r.error);
  core.tick(0);
  core.sendUniverseState(core.getAllUniverses());
  return r.warning ?? '';
}
const level = (sock: FakeSocket): number => sock.sent.filter((m) => m.type === 'dmx').at(-1)?.universes['0'][0];

describe('changing the output line', () => {
  it('darkens td() and closes it when the scene goes to artnet()', () => {
    run('td()\nch(1, 1)');
    const td = FakeSocket.all[FakeSocket.all.length - 1].up();
    run('td()\nch(1, 1)');
    expect(level(td)).toBe(255);
    run('artnet()\nch(1, 1)');
    expect(level(td)).toBe(0);
    expect(core.getDirectUrl()).toBeNull();
    expect(level(connector)).toBe(255);
  });

  it('darkens the connector and stops feeding it when the scene goes to usb()', () => {
    run('artnet()\nch(1, 1)');
    run('usb()\nch(1, 1)');
    expect(level(connector)).toBe(0);
    expect(core.getOutputConfig()).toBeNull();
    expect(core.isUsbNamed()).toBe(true);
    run('artnet()\nch(1, 1)');
    expect(core.isUsbNamed()).toBe(false);
    expect(level(connector)).toBe(255);
  });

  it('keeps every output a scene names', () => {
    run("artnet()\ntd()\nch(1, 1)");
    expect(core.getDirectUrl()).toBe('ws://localhost:9980');
    expect(core.getOutputConfig()).not.toBeNull();
  });

  it('keeps the output it has when a scene names none', () => {
    run('td()\nch(1, 1)');
    run('ch(1, 1)');
    expect(core.getDirectUrl()).toBe('ws://localhost:9980');
  });

  it('changes nothing when the run fails', () => {
    run('td()\nch(1, 1)');
    core.setUsbUniverse(4);
    expect(core.evalCode('usb(2)\nnope()').success).toBe(false);
    expect(core.getDirectUrl()).toBe('ws://localhost:9980');
    expect(core.getUsbUniverse()).toBe(4);
  });
});

describe('two scene universes on one sACN universe', () => {
  it('names both and one that is free', () => {
    const note = run('sacn()\nuni(0, 1, 1)\nuni(1, 1, 1)');
    expect(note).toMatch(/universes 0 and 1 both go out as sACN universe 1/);
    expect(note).toMatch(/uni\(2, …\)/);
  });

  it('follows the base the scene gave, and skips universes in use', () => {
    expect(run('sacn(5)\nuni(0, 1, 1)\nuni(1, 1, 1)')).not.toMatch(/both go out/);
    expect(run('sacn(5)\nuni(0, 1, 1)\nuni(5, 1, 1)\nuni(6, 1, 1)')).toMatch(/universes 0 and 5.*uni\(7, …\)/);
  });

  it('says nothing about one universe, or about Art-Net', () => {
    expect(run('sacn()\nuni(0, 1, 1)\nuni(2, 1, 1)')).not.toMatch(/both go out/);
    expect(run('artnet()\nuni(0, 1, 1)\nuni(1, 1, 1)')).not.toMatch(/both go out/);
  });
});
