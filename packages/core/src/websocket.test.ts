/**
 * The page's end of the wire: what it sends to the connector, and what happens
 * when the connector goes away and comes back.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

class FakeSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = 0;
  bufferedAmount = 0;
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
let dmx: typeof import('./dmx.js');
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
  // The same copy of it that websocket.js has, after resetModules().
  dmx = await import('./dmx.js');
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

  it('tries every two seconds while a scene is waiting for it, however long it has been away', () => {
    ws.connectBridge(); last().up();
    ws.sendConfig({ mode: 'artnet' });
    for (let i = 0; i < 40; i++) { last().down(); vi.advanceTimersByTime(2000); }
    expect(FakeSocket.all).toHaveLength(41);
  });

  it('does the same while the outputs panel is open, and backs off once it is shut', () => {
    ws.connectBridge();
    for (let i = 0; i < 8; i++) { last().down(); vi.advanceTimersByTime(30000); }
    const n = FakeSocket.all.length;
    last().down();
    ws.watchForConnector(true);
    for (let i = 0; i < 5; i++) { last().down(); vi.advanceTimersByTime(2000); }
    expect(FakeSocket.all).toHaveLength(n + 6);
    ws.watchForConnector(false);
    for (let i = 0; i < 8; i++) { last().down(); vi.advanceTimersByTime(30000); }
    last().down();
    const after = FakeSocket.all.length;
    vi.advanceTimersByTime(29000);
    expect(FakeSocket.all).toHaveLength(after);
  });
});

/** The first level of universe 0 in each dmx message, in the order sent. */
const levels = (sock: FakeSocket): number[] =>
  sock.sent.filter((m) => m.type === 'dmx').map((m) => m.universes['0']?.[0]);

describe('stop', () => {
  it('sends zeros again every time it is pressed', () => {
    ws.connectBridge(); last().up();
    ws.sendUniverseState(new Map([[0, frame(255)], [3, frame(9)]]));
    ws.sendBlackout(); ws.sendBlackout();
    const dark = last().sent.slice(1);
    expect(dark).toHaveLength(2);
    for (const m of dark) {
      expect(m.blackout).toBe(true);
      expect(Object.keys(m.universes)).toEqual(['0', '3']);
      expect([...m.universes['0'], ...m.universes['3']].every((v: number) => v === 0)).toBe(true);
    }
  });

  it('leaves a head pointing where it was, and says which channels those are', () => {
    dmx.markAimChannel(0, 2);
    ws.connectBridge(); last().up();
    ws.sendUniverseState(new Map([[0, frame(255, 90, 7)], [1, frame(255, 90, 7)]]));
    ws.sendBlackout(); ws.sendBlackout();
    const [lit, ...dark] = last().sent;
    expect(lit.aim).toEqual({ 0: [2] });
    expect(dark).toHaveLength(2);
    for (const m of dark) {
      expect(m.universes['0'].slice(0, 3)).toEqual([0, 90, 0]);
      expect(m.universes['1'].slice(0, 3)).toEqual([0, 0, 0]);
      expect(m.aim).toEqual({ 0: [2] });
    }
  });

  it('leaves the heads of the scene before, when the one that replaced it has none', () => {
    dmx.markAimChannel(0, 2);
    ws.connectDirect(); last().up();
    ws.sendUniverseState(new Map([[0, frame(255, 90)]]));
    dmx.beginStaging(); dmx.commitStaging();
    expect(dmx.getAimChannels(0)).toEqual([]);
    const receiver = last();
    ws.disconnectDirect();
    expect(receiver.sent.at(-1)!.universes['0'].slice(0, 2)).toEqual([0, 90]);
  });

  it('says nothing to a rig this page never lit', () => {
    ws.connectBridge(); last().up();
    ws.sendUniverseState(new Map([[0, frame()]]));
    ws.sendBlackout();
    expect(last().sent).toEqual([]);
  });

  it('reaches the rig when the connector comes back, after the output it belongs to', () => {
    ws.connectBridge(); last().up();
    ws.sendConfig({ mode: 'artnet' });
    ws.sendUniverseState(new Map([[0, frame(255)]]));
    last().down();
    ws.sendBlackout();
    vi.advanceTimersByTime(2000); last().up();
    expect(last().sent.map((m) => m.type)).toEqual(['config', 'dmx']);
    expect(levels(last())).toEqual([0]);
  });

  it('is forgotten if a scene runs before the connector is back', () => {
    ws.connectBridge(); last().up();
    ws.sendUniverseState(new Map([[0, frame(255)], [1, frame(255)]]));
    last().down();
    ws.sendBlackout();
    const running = new Map([[0, frame(80)], [1, frame()]]);
    ws.sendUniverseState(running);
    vi.advanceTimersByTime(2000); last().up();
    expect(last().sent).toEqual([]);
    ws.sendUniverseState(running);
    expect(levels(last())).toEqual([80]);
    // Lit before the drop and not driven now, so it still goes dark.
    expect(last().sent[0].universes['1'][0]).toBe(0);
  });
});

describe('a receiver that stops reading', () => {
  it('is sent the newest frame when it catches up, and none of the ones between', () => {
    ws.connectBridge(); last().up();
    const live = new Map([[0, frame(1)]]);
    ws.sendUniverseState(live);
    last().bufferedAmount = 1e6;
    for (let v = 2; v < 50; v++) { live.get(0)![0] = v; ws.sendUniverseState(live); }
    expect(levels(last())).toEqual([1]);
    last().bufferedAmount = 0;
    vi.advanceTimersByTime(50);
    expect(levels(last())).toEqual([1, 49]);
    vi.advanceTimersByTime(500);
    expect(levels(last())).toEqual([1, 49]);
  });

  it('is still told when a universe goes dark', () => {
    ws.connectBridge(); last().up();
    ws.sendUniverseState(new Map([[0, frame(1)]]));
    last().bufferedAmount = 1e6;
    ws.sendUniverseState(new Map([[0, frame()]]));
    last().bufferedAmount = 0;
    ws.sendUniverseState(new Map([[0, frame()]]));
    expect(levels(last())).toEqual([1, 0]);
  });

  it('gets a blackout at once, and no old frame after it', () => {
    ws.connectBridge(); last().up();
    const live = new Map([[0, frame(1)]]);
    ws.sendUniverseState(live);
    last().bufferedAmount = 1e6;
    ws.sendUniverseState(live);
    ws.sendBlackout();
    last().bufferedAmount = 0;
    vi.advanceTimersByTime(500);
    expect(levels(last())).toEqual([1, 0]);
  });
});

describe('screen lights', () => {
  it('stay on the page', async () => {
    const { SCREEN_UNIVERSE } = await import('./screen.js');
    ws.connectBridge(); last().up();
    ws.sendUniverseState(new Map([[SCREEN_UNIVERSE, frame(255)]]));
    ws.sendUniverseState(new Map([[0, frame(5)], [SCREEN_UNIVERSE, frame(255)]]));
    expect(last().sent.map((m) => Object.keys(m.universes))).toEqual([['0']]);
  });
});

describe('td()', () => {
  it('keeps its socket when the same scene runs again', () => {
    ws.connectDirect('localhost', 9980);
    ws.connectDirect('localhost', 9980);
    last().up();
    ws.connectDirect('localhost', 9980);
    expect(FakeSocket.all).toHaveLength(1);
    expect(ws.isDirectConnected()).toBe(true);
  });

  it('tries again at once when the receiver was down', () => {
    ws.connectDirect('localhost', 9980);
    last().down();
    ws.connectDirect('localhost', 9980);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('is darkened, closed and left alone when the scene moves on', () => {
    ws.connectDirect('localhost', 9980); last().up();
    ws.sendUniverseState(new Map([[0, frame(255)]]));
    const td = last();
    ws.disconnectDirect();
    expect(levels(td)).toEqual([255, 0]);
    expect(td.readyState).toBe(3);
    expect(ws.getDirectUrl()).toBeNull();
    ws.sendUniverseState(new Map([[0, frame(255)]]));
    vi.advanceTimersByTime(60000);
    expect(levels(td)).toEqual([255, 0]);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('darkens the old receiver when the address changes', () => {
    ws.connectDirect('localhost', 9980); last().up();
    ws.sendUniverseState(new Map([[0, frame(255)]]));
    const old = last();
    ws.connectDirect('localhost', 9981);
    expect(levels(old)).toEqual([255, 0]);
    expect(last().url).toBe('ws://localhost:9981');
    expect(ws.isDirectConnected()).toBe(false);
  });

  it('goes dark after an outage the scene was stopped in', () => {
    ws.connectDirect('localhost', 9980); last().up();
    ws.sendUniverseState(new Map([[0, frame(255)]]));
    last().down();
    ws.sendBlackout();
    vi.advanceTimersByTime(2000); last().up();
    expect(levels(last())).toEqual([0]);
  });
});

describe('moving off the connector', () => {
  it('leaves its output dark and stops sending to it until a scene picks it again', () => {
    ws.connectBridge(); last().up();
    ws.sendConfig({ mode: 'artnet' });
    ws.sendUniverseState(new Map([[0, frame(255)]]));
    ws.releaseConnector();
    ws.sendUniverseState(new Map([[0, frame(200)]]));
    expect(levels(last())).toEqual([255, 0]);
    expect(ws.getOutputConfig()).toBeNull();
    ws.sendConfig({ mode: 'artnet' });
    ws.sendUniverseState(new Map([[0, frame(100)]]));
    expect(levels(last())).toEqual([255, 0, 100]);
  });

  it('does nothing to a connector no scene has configured', () => {
    ws.connectBridge(); last().up();
    ws.releaseConnector();
    ws.sendUniverseState(new Map([[0, frame(200)]]));
    expect(levels(last())).toEqual([200]);
  });
});

describe('what the connector says is wrong', () => {
  it('is kept while it lasts, announced on every change, and dropped with the connection', () => {
    ws.connectBridge(); last().up();
    const heard = vi.fn();
    ws.onStatusChange(heard);
    const say = (problems: unknown[]): void => last().onmessage?.({ data: JSON.stringify({ type: 'status', problems }) });
    say([{ id: 'send', level: 'error', text: 'no route' }]);
    expect(ws.getConnectorProblems()).toEqual([{ id: 'send', level: 'error', text: 'no route' }]);
    say([]);
    expect(ws.getConnectorProblems()).toEqual([]);
    expect(heard).toHaveBeenCalledTimes(2);
    say([{ id: 'send', level: 'error', text: 'no route' }]);
    last().down();
    expect(ws.getConnectorProblems()).toEqual([]);
  });

  it('may come in a message this page has never heard of, which it ignores', () => {
    ws.connectBridge(); last().up();
    last().onmessage?.({ data: '{"type":"weather","rain":true}' });
    expect(ws.getConnectorProblems()).toEqual([]);
    expect(ws.isConnected()).toBe(true);
  });
});

describe('two pages on one connector', () => {
  const ran = (sock: FakeSocket) => (sock.sent as unknown as Array<{ type: string; page?: string; ago?: number }>).filter((m) => m.type === 'ran');

  it('says when a scene is run, and again on a new connection', () => {
    ws.connectBridge(); last().up();
    ws.claimLights();
    const [first] = ran(last());
    expect(first).toMatchObject({ type: 'ran' });
    expect(first.ago).toBeUndefined();
    last().down();
    vi.advanceTimersByTime(5000);
    last().up();
    // How long ago rather than when: two computers need not agree on the time.
    expect(ran(last()).at(-1)?.page).toBe(first.page);
    expect(ran(last()).at(-1)?.ago).toBeGreaterThanOrEqual(2000);
  });

  it('knows which universes another page has, until it runs or the connection goes', () => {
    ws.connectBridge(); last().up();
    const held = (universes: unknown): void => { last().onmessage?.({ data: JSON.stringify({ type: 'held', universes }) }); };
    held([0, 3]);
    expect(ws.getHeldUniverses()).toEqual([0, 3]);
    held('all');
    expect(ws.getHeldUniverses()).toEqual([0, 3]);
    ws.claimLights();
    expect(ws.getHeldUniverses()).toEqual([]);
    held([1]);
    last().down();
    expect(ws.getHeldUniverses()).toEqual([]);
  });
});

describe('looking for Art-Net nodes', () => {
  const say = (message: object): void => { last().onmessage?.({ data: JSON.stringify(message) }); };

  it('asks a connector that can, and keeps what it answers', () => {
    ws.connectBridge(); last().up();
    say({ type: 'hello', version: '0.9.0' });
    expect(ws.canFindNodes()).toBe(false);
    ws.findArtnetNodes();
    expect(ws.getNodeSearch()).toBeNull();

    say({ type: 'hello', version: '0.10.0', findsNodes: true });
    expect(ws.canFindNodes()).toBe(true);
    ws.findArtnetNodes();
    expect(last().sent.at(-1)).toEqual({ type: 'find-nodes' });
    expect(ws.getNodeSearch()).toEqual({ nodes: [], searching: true });
    const node = { ip: '10.0.0.9', name: 'Node 4', universes: [0, 1] };
    say({ type: 'nodes', nodes: [node, { ip: 'javascript:alert(1)' }, null], done: false });
    expect(ws.getNodeSearch()).toEqual({ nodes: [node], searching: true });
    say({ type: 'nodes', nodes: [], done: true, problem: 'no network' });
    expect(ws.getNodeSearch()).toEqual({ nodes: [], searching: false, problem: 'no network' });
    last().down();
    expect(ws.getNodeSearch()).toBeNull();
  });
});

describe('stop, to a connector that takes it for an ordinary frame', () => {
  const stopped = (version: string): FakeSocket => {
    dmx.markAimChannel(0, 2);
    ws.connectBridge(); last().up();
    last().onmessage?.({ data: JSON.stringify({ type: 'hello', version }) });
    ws.sendUniverseState(new Map([[0, frame(255, 90)]]));
    ws.sendBlackout();
    return last();
  };

  it('says it three times to one from before the heads were left alone', () => {
    const sock = stopped('0.7.5');
    vi.advanceTimersByTime(500);
    expect(levels(sock)).toEqual([255, 0, 0, 0]);
    expect(sock.sent.at(-1)!.universes['0'].slice(0, 2)).toEqual([0, 90]);
  });

  it('says it once to a newer one, which does the repeating', () => {
    const sock = stopped('99.0.0');
    vi.advanceTimersByTime(500);
    expect(levels(sock)).toEqual([255, 0]);
  });

  it('does not darken a scene that runs straight after', () => {
    const sock = stopped('0.7.5');
    vi.advanceTimersByTime(60);
    ws.sendUniverseState(new Map([[0, frame(200, 90)]]));
    vi.advanceTimersByTime(500);
    expect(levels(sock)).toEqual([255, 0, 0, 200]);
  });
});
