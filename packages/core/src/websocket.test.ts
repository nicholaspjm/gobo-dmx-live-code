/**
 * The page's end of the wire: what it sends to the connector, and what happens
 * when the connector goes away and comes back.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

class FakeSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Array<Record<string, any>> = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(readonly url: string) { FakeSocket.all.push(this); }
  send(s: string): void { this.sent.push(JSON.parse(s)); }
  close(): void { this.readyState = 3; }
  up(): void { this.readyState = 1; this.onopen?.(); }
  down(): void { this.readyState = 3; this.onclose?.(); }
}

type Ws = typeof import('./websocket.js');
let ws: Ws;
const last = (): FakeSocket => FakeSocket.all[FakeSocket.all.length - 1];
const frame = (...levels: number[]): Uint8Array => { const b = new Uint8Array(512); b.set(levels); return b; };

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('window', { location: { hostname: 'gobolive.cc', protocol: 'https:' } });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  ws = await import('./websocket.js');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the connector socket', () => {
  it('dials this computer on 3001 from the hosted page', () => {
    ws.connectBridge();
    expect(last().url).toBe('ws://localhost:3001');
  });

  it('sends a lit universe as a dmx message, and skips one that has never been lit', () => {
    ws.connectBridge(); last().up();
    ws.sendUniverseState(new Map([[0, frame(255, 0, 7)], [1, frame()]]));
    expect(last().sent).toHaveLength(1);
    expect(last().sent[0].type).toBe('dmx');
    expect(Object.keys(last().sent[0].universes)).toEqual(['0']);
    expect(last().sent[0].universes['0'].slice(0, 3)).toEqual([255, 0, 7]);
  });

  it('sends exactly one dark frame when a universe goes dark, or the rig holds its last look', () => {
    ws.connectBridge(); last().up();
    ws.sendUniverseState(new Map([[0, frame(255)]]));
    ws.sendUniverseState(new Map([[0, frame()]]));
    ws.sendUniverseState(new Map([[0, frame()]]));
    expect(last().sent.map((m) => m.universes['0'][0])).toEqual([255, 0]);
  });

  it('reconnects after a drop and tells the new connector where to send', () => {
    ws.connectBridge(); last().up();
    ws.sendConfig({ mode: 'artnet', artnet: { host: '10.0.0.5' } });
    expect(ws.getOutputConfig()?.delivered).toBe(true);
    last().down();
    expect(ws.getOutputConfig()?.delivered).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(FakeSocket.all).toHaveLength(2);
    last().up();
    expect(last().sent[0]).toMatchObject({ type: 'config', mode: 'artnet' });
    expect(ws.getOutputConfig()?.delivered).toBe(true);
  });

  it('backs off to thirty seconds, and a scene picking an output resets it', () => {
    ws.connectBridge();
    for (let i = 0; i < 8; i++) { last().down(); vi.advanceTimersByTime(30000); }
    last().down();
    const n = FakeSocket.all.length;
    vi.advanceTimersByTime(29000);
    expect(FakeSocket.all).toHaveLength(n);
    ws.sendConfig({ mode: 'sacn' });
    expect(FakeSocket.all).toHaveLength(n + 1);
  });
});
