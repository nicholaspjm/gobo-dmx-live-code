/**
 * WebSocket client: sends DMX universe state to the bridge on each tick.
 *
 * Runs in the browser. The bridge listens on ws://localhost:3001.
 *
 * Wire format (JSON):
 *   { type: "dmx", universes: { "1": [0, 128, 255, ...], ... } }
 * with `blackout: true` added on the frame stop sends, and
 *   aim: { "1": [17, 18], ... }
 * where a universe has channels that point a light. Whoever darkens that
 * universe leaves those channels as they are: see darkFrame() in dmx.ts.
 *
 * { type: "ran", page } goes with every run, so that of two pages on one rig the
 * last one run has the lights.
 *
 * { type: "find-nodes" } asks which Art-Net nodes are on the network.
 *
 * The bridge replies on the same socket with its version, what is wrong with
 * its output, which universes another page has, and the nodes it found. See connector-version.ts
 * and connector-status.ts.
 */

import {
  compareVersions, parseConnectorMessage, parseNodes, type ArtnetNode, type ConnectorReport, type LocalNetwork,
} from './connector-version.js';
import { parseConnectorStatus, parseHeld, type ConnectorProblem } from './connector-status.js';
import { darkFrame, getAimChannels } from './dmx.js';
import { SCREEN_UNIVERSE } from './screen.js';

// The UI reaches this package through its index, which re-exports this file, so
// the version helpers are re-exported here. They are pure and hold no socket;
// this file owns the connection they describe, and the package has one entry
// point.
export {
  APP_VERSION,
  HANDSHAKE_SINCE,
  compareVersions,
  connectorAge,
  connectorNotice,
  onNetwork,
  parseConnectorMessage,
} from './connector-version.js';
export type {
  ArtnetNode, ConnectorAge, ConnectorHello, ConnectorNotice, ConnectorReport, LocalNetwork,
} from './connector-version.js';

/**
 * Pick the bridge host:
 *  - When served from localhost or a LAN IP (e.g. `npm run dev`), use the same host
 *    so phones/tablets on the LAN can reach the bridge on the dev machine.
 *  - When served from a public host (e.g. github.io), fall back to `localhost`.
 *    Browsers allow `ws://localhost` even from https pages (loopback exception),
 *    so the user only needs to run `npm run bridge` locally.
 */
function pickBridgeHost(): string {
  const h = window.location.hostname;
  if (h === 'localhost' || h === '127.0.0.1') return h;
  if (/^192\.168\./.test(h)) return h;
  if (/^10\./.test(h)) return h;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return h;
  return 'localhost';
}

const BRIDGE_URL = `ws://${pickBridgeHost()}:3001`;

/**
 * Where this page looks for the connector. The UI calls this (instead of
 * repeating the ranges above) to decide whether the browser's local-network
 * permission is what blocks the connection: that permission only governs a
 * page reaching localhost from a public host, and a page served from a LAN
 * address looks for the connector at that same address.
 */
export function bridgeHost(): string {
  return pickBridgeHost();
}

/**
 * Reconnect backoff.
 *
 * Most people who open gobo have no connector running: the browser build
 * drives a USB interface and TouchDesigner on its own, and most visitors start
 * at the hosted page. A flat two-second retry would fill their console with
 * failed-WebSocket errors, about twenty-four a minute, for as long as the tab
 * is open. The browser prints those itself and no page can suppress them, so
 * the only remedy is to try less often.
 *
 * Doubling from two seconds to thirty still finds a bridge started a moment
 * after the page within a couple of seconds, and settles to a slow poll for
 * everyone else. Picking an output that needs the connector resets it, so
 * nobody waits half a minute for a bridge that is already running.
 */
const RECONNECT_MIN_MS = 2000;
const RECONNECT_MAX_MS = 30000;

let _ws: WebSocket | null = null;
let _connected = false;
// A Set, because several parts of the UI watch the connection (the status dot,
// the run status line, the connector prompt), and a single slot would silently
// drop every listener but the last one registered.
//
// Listeners get the current state whenever anything about the connection
// changes, including the moment the connector's version settles shortly
// after the socket opens. A listener can therefore be called twice with the
// same boolean, so each one must repaint from current state and must not
// react to an edge.
const _onStatusChange = new Set<(connected: boolean) => void>();
let _reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let _reconnectDelay = RECONNECT_MIN_MS;
/** The URL currently being attempted, so a forced retry knows where to go. */
let _url = BRIDGE_URL;
/** Whether this outage has already been logged, so each outage logs one line
 *  however many attempts it takes. */
let _loggedOutage = false;

/**
 * What the connector said it is, and when this connection opened.
 *
 * A connector built before the handshake sends nothing, so silence is itself
 * an answer: the version stays null, and once the grace period passes that
 * reads as "older than the handshake". Both reset on every connection, because
 * the next process to accept us can be a different build from the last one.
 */
let _connectorVersion: string | null = null;
let _connectorUpdates = false;
let _connectorNetworks: LocalNetwork[] = [];
let _connectorProblems: ConnectorProblem[] = [];
let _held: number[] = [];
let _findsNodes = false;
let _nodeSearch: NodeSearch | null = null;
/** When a scene was last run here, or null while none has been. */
let _ranAt: number | null = null;
/** So a connector knows this page again after its connection dropped. */
const PAGE_ID = Math.random().toString(36).slice(2);
let _connectedAt = 0;
let _helloTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * How long to let a hello arrive before deciding none is coming.
 *
 * The connector sends it from its own connection handler, so over loopback it
 * lands in the same millisecond the socket opens, and the LAN case this file
 * allows adds a couple of hops. Two seconds is a wide margin over that, mostly
 * to cover a page whose main thread is busy evaluating a scene when the answer
 * arrives. It is still short enough to have settled before anyone can open the
 * panel that reports it.
 */
const HELLO_GRACE_MS = 2000;

// The last output config the scene asked for, kept so it can be re-sent.
// The bridge only knows what it has been told since it started, and it falls
// back to bridge.config.json on boot. Without this, restarting the bridge (tsx
// watch does that on every file save) would silently move output back to the
// config file's host while the UI still read "bridge", and the rig would go
// quiet with nothing on screen explaining why.
let _lastConfig: Record<string, unknown> | null = null;
let _configDelivered = false;

export function onStatusChange(fn: (connected: boolean) => void): void {
  _onStatusChange.add(fn);
}

export function isConnected(): boolean {
  return _connected;
}

/**
 * What the connector announced about itself, or null when none is connected.
 *
 * `version` is null when nothing has been announced, as with every connector
 * older than HANDSHAKE_SINCE. `settled` separates "it has not arrived yet"
 * from "it is never arriving"; only the second is reported.
 */
export function getConnectorInfo(): ConnectorReport | null {
  if (!_connected) return null;
  return {
    version: _connectorVersion,
    updates: _connectorUpdates,
    settled: _connectorVersion !== null || Date.now() - _connectedAt >= HELLO_GRACE_MS,
  };
}

/**
 * The connector's identity has settled: a hello arrived, or the grace period
 * passed without one.
 *
 * This runs the connection listeners again instead of keeping a second list.
 * The connector's identity is part of the connection's state, and it lands a
 * moment after the socket opens, so everything painted at connect was painted
 * without it. With one list, every surface that reports on the connection
 * repaints, including any that did not subscribe to a separate event.
 */
function announceConnector(): void {
  for (const fn of _onStatusChange) fn(_connected);
}

/**
 * The networks the connector's computer is on, as it said in its hello. Empty
 * when none is connected, or when the connector is older than 0.5.3.
 */
export function getConnectorNetworks(): LocalNetwork[] {
  return _connected ? _connectorNetworks : [];
}

/** What the connector says is wrong with its output. Empty when nothing is. */
export function getConnectorProblems(): readonly ConnectorProblem[] {
  return _connectorProblems;
}

/**
 * The universes this page is sending to that another gobo page has: a second
 * tab, or somebody else on the same connector. The last one run has them.
 */
export function getHeldUniverses(): readonly number[] {
  return _held;
}

/** A scene has been run here, so the lights are this page's. */
export function claimLights(): void {
  _ranAt = Date.now();
  _held = [];
  if (_ws?.readyState === WebSocket.OPEN) transmit(_ws, JSON.stringify({ type: 'ran', page: PAGE_ID }));
}

/** A search for Art-Net nodes: what has answered, and whether it is still on. */
export interface NodeSearch {
  nodes: readonly ArtnetNode[];
  searching: boolean;
  problem?: string;
}

/** Whether the connector that is up can look for Art-Net nodes. */
export function canFindNodes(): boolean {
  return _connected && _findsNodes;
}

/** The last search, or null when none was made on this connection. */
export function getNodeSearch(): NodeSearch | null {
  return _nodeSearch;
}

/** Ask the connector which Art-Net nodes are on the network. The answers come
 *  through onStatusChange, the first within a second or so. */
export function findArtnetNodes(): void {
  if (!canFindNodes() || !_ws || !transmit(_ws, JSON.stringify({ type: 'find-nodes' }))) return;
  _nodeSearch = { nodes: [], searching: true };
  announceConnector();
}

function forgetConnector(): void {
  _held = [];
  _findsNodes = false;
  _nodeSearch = null;
  _connectorVersion = null;
  _connectorUpdates = false;
  _connectorNetworks = [];
  _connectorProblems = [];
  if (_helloTimer) {
    clearTimeout(_helloTimer);
    _helloTimer = null;
  }
}

export function connectBridge(url = BRIDGE_URL): void {
  _url = url;
  if (_ws) {
    _ws.onopen = null;
    _ws.onclose = null;
    _ws.onerror = null;
    _ws.onmessage = null;
    _ws.close();
    _ws = null;
    // Its onclose was just removed, so clear what it announced here. What a
    // connector said applies only to the connection it said it on.
    forgetConnector();
  }
  if (_reconnectTimer) {
    clearTimeout(_reconnectTimer);
    _reconnectTimer = null;
  }

  try {
    _ws = new WebSocket(url);
  } catch {
    scheduleReconnect(url);
    return;
  }

  _ws.onopen = () => {
    _connected = true;
    _reconnectDelay = RECONNECT_MIN_MS;
    _loggedOutage = false;
    _connectedAt = Date.now();
    forgetConnector();
    // An old connector sends nothing, so the deadline is the only thing that
    // can settle its version.
    _helloTimer = setTimeout(() => {
      _helloTimer = null;
      announceConnector();
    }, HELLO_GRACE_MS);
    // Re-apply the scene's output config. A fresh bridge starts on whatever
    // bridge.config.json says, which is not where the scene asked to send.
    // And when that scene was run, for a connector two pages have come back to.
    if (_ranAt !== null) transmit(_ws!, JSON.stringify({ type: 'ran', page: PAGE_ID, ago: Math.max(1, Date.now() - _ranAt) }));
    flushConfig();
    // After the config, so the dark frame goes to the scene's own target.
    if (_bridgeLink.owesDark) blackoutLink(_bridgeLink);
    for (const fn of _onStatusChange) fn(true);
    console.log('[gobo] bridge connected');
  };

  // The bridge's own socket. `_direct` further down goes to TouchDesigner or
  // whatever else the scene named, is never a connector, and has no message
  // handler.
  _ws.onmessage = (ev: MessageEvent) => {
    const problems = parseConnectorStatus(ev.data);
    if (problems) {
      _connectorProblems = problems;
      announceConnector();
      return;
    }
    const held = parseHeld(ev.data);
    if (held) {
      _held = held;
      announceConnector();
      return;
    }
    const search = parseNodes(ev.data);
    if (search) {
      _nodeSearch = { nodes: search.nodes, searching: !search.done, ...(search.problem ? { problem: search.problem } : {}) };
      announceConnector();
      return;
    }
    // Unrecognised messages are dropped silently. A page that rejected unknown
    // ones would break against the first connector newer than itself.
    const msg = parseConnectorMessage(ev.data);
    if (!msg) return;
    _connectorVersion = msg.version;
    _connectorUpdates = msg.updates;
    _connectorNetworks = msg.networks;
    _findsNodes = msg.findsNodes === true;
    if (_helloTimer) {
      clearTimeout(_helloTimer);
      _helloTimer = null;
    }
    announceConnector();
  };

  _ws.onclose = () => {
    _connected = false;
    // The next bridge to accept us is a fresh process that has not been told
    // anything, so the config counts as undelivered until it is re-sent, and
    // nothing learned about this one applies to it. No announceConnector(): the
    // status change below already repaints everything that reads either.
    forgetConnector();
    _configDelivered = false;
    for (const fn of _onStatusChange) fn(false);
    if (!_loggedOutage) {
      _loggedOutage = true;
      console.log('[gobo] no connector on ' + url + ', retrying in the background');
    }
    scheduleReconnect(url);
  };

  _ws.onerror = () => {
    // onclose fires immediately after onerror, reconnect handled there
  };
}

function scheduleReconnect(url: string): void {
  const delay = _reconnectDelay;
  _reconnectDelay = Math.min(_reconnectDelay * 2, RECONNECT_MAX_MS);
  _reconnectTimer = setTimeout(() => connectBridge(url), delay);
}

/**
 * Try again now, and go back to trying often.
 *
 * Called when the scene picks an output that needs the connector. By then the
 * backoff may have stretched to half a minute, and waiting that long to notice
 * a bridge that is already running looks like a broken connector. Also called
 * by the page when the browser starts allowing it to reach this computer, for
 * the same reason.
 */
export function retryBridgeNow(): void {
  if (_connected) return;
  _reconnectDelay = RECONNECT_MIN_MS;
  if (_reconnectTimer) {
    clearTimeout(_reconnectTimer);
    _reconnectTimer = null;
  }
  // A socket still in CONNECTING is already the attempt we want; restarting it
  // would only delay the answer.
  if (_ws && _ws.readyState === WebSocket.CONNECTING) return;
  connectBridge(_url);
}

/**
 * Send a config update to the bridge.
 * Reconfigures output mode, host, port, universe at runtime.
 */
export function sendConfig(config: Record<string, unknown>): void {
  // Recorded even when the socket is down, so it can be applied on connect and
  // so the UI can tell the operator their output is not going anywhere yet.
  _lastConfig = config;
  _configDelivered = false;
  _released = false;
  flushConfig();
  // The scene has just asked for an output the connector has to carry, so
  // retry now instead of waiting out the backoff.
  if (!_configDelivered) retryBridgeNow();
}

function flushConfig(): void {
  if (!_lastConfig) return;
  if (!_ws || _ws.readyState !== WebSocket.OPEN) return;
  try {
    _ws.send(JSON.stringify({ type: 'config', ..._lastConfig }));
    _configDelivered = true;
  } catch {
    // Socket might have closed between the readyState check and the send.
  }
}

/**
 * The output the scene last asked for, and whether the bridge has been told.
 * `delivered: false` means DMX is not reaching the configured target, either
 * because no bridge is running or because it dropped after the config was set.
 * Returns null when the scene has not selected an output at all.
 */
export function getOutputConfig(): { config: Record<string, unknown>; delivered: boolean } | null {
  return _lastConfig ? { config: _lastConfig, delivered: _configDelivered } : null;
}

/**
 * What one socket has been sent.
 *
 * Kept per socket, because the connector and a td() receiver come and go
 * separately: a frame one of them missed is still owed to it after the other
 * has had it.
 */
interface Link {
  socket: () => WebSocket | null;
  /** Universes whose last frame carried light, so the receiver is holding it. */
  lit: Set<number>;
  /** Every universe that has carried light on this link, with the last frame
   *  sent and the channels in it that aim a light. A blackout covers all of
   *  them, whatever `lit` believes, since an earlier one can have been lost. */
  used: Map<number, { frame: readonly number[]; aim: readonly number[] }>;
  /** A blackout asked for while the socket was down, to send when it is back. */
  owesDark: boolean;
  /** Length of the last frame sent, to judge a backlog by. */
  frameBytes: number;
  /** Set while a frame is held back because the receiver is behind. */
  held: ReturnType<typeof setTimeout> | null;
}

function createLink(socket: () => WebSocket | null): Link {
  return { socket, lit: new Set(), used: new Map(), owesDark: false, frameBytes: 0, held: null };
}

const _bridgeLink = createLink(() => _ws);
const _directLink = createLink(() => _direct);

/** Set when a scene has moved off the connector's outputs. See releaseConnector(). */
let _released = false;

/**
 * Frames allowed to wait in a socket before new ones are held back.
 *
 * A receiver that stops reading would otherwise be queued for without limit,
 * then play every stale frame before it reached the blackout.
 */
const MAX_WAITING_FRAMES = 2;
const HELD_RETRY_MS = 20;

function openSocket(link: Link): WebSocket | null {
  const socket = link.socket();
  return socket?.readyState === WebSocket.OPEN ? socket : null;
}

function transmit(socket: WebSocket, message: string): boolean {
  try {
    socket.send(message);
    return true;
  } catch {
    // The socket can close between the readyState check and the send.
    return false;
  }
}

function dropHeld(link: Link): void {
  if (link.held !== null) clearTimeout(link.held);
  link.held = null;
}

/**
 * Send universe state to the outputs. Called at the send rate while a scene
 * runs.
 *
 * Skips universes that have never carried light, to cut traffic. One that was
 * lit and is now all zero gets one final zero frame so fixtures go dark:
 * Art-Net, sACN and OSC receivers latch their last value, and without it a
 * commented-out pattern leaves the rig on its last colour.
 */
export function sendUniverseState(universes: Map<number, Uint8Array>): void {
  if (!_released) sendToLink(_bridgeLink, universes);
  sendToLink(_directLink, universes);
}

function sendToLink(link: Link, universes: Map<number, Uint8Array>): void {
  // A scene is running again, so a blackout from before it is out of date.
  // Anything it left lit goes dark through `lit` below.
  link.owesDark = false;
  if (link === _bridgeLink) cancelStopRepeats();
  dropHeld(link);
  const socket = openSocket(link);
  if (!socket) return;

  if (link.frameBytes > 0 && socket.bufferedAmount > link.frameBytes * MAX_WAITING_FRAMES) {
    // Checked before `lit` changes, so a universe that has just gone dark
    // still gets its zero frame later. The buffers are read again when the
    // retry runs, so what goes out is the newest frame, and it goes out even
    // if the scene is stopped on it and no other frame follows.
    link.held = setTimeout(() => {
      link.held = null;
      sendToLink(link, universes);
    }, HELD_RETRY_MS);
    return;
  }

  const payload: Record<string, number[]> = {};
  const aims: Record<string, readonly number[]> = {};
  const lit: number[] = [];
  const dark: number[] = [];
  for (const [universe, buffer] of universes) {
    // The lights screen() draws on the page live in a universe of their own,
    // which no fixture is patched to.
    if (universe === SCREEN_UNIVERSE) continue;
    if (buffer.some((v) => v > 0)) lit.push(universe);
    else if (link.lit.has(universe)) dark.push(universe);
    else continue;
    payload[String(universe)] = Array.from(buffer);
    const aim = getAimChannels(universe);
    if (aim.length > 0) aims[String(universe)] = aim;
  }
  if (lit.length === 0 && dark.length === 0) return;

  const frame = JSON.stringify({ type: 'dmx', universes: payload, ...aimField(aims) });
  if (!transmit(socket, frame)) return;
  link.frameBytes = frame.length;
  for (const u of lit) link.lit.add(u);
  for (const u of dark) link.lit.delete(u);
  for (const u of [...lit, ...dark]) {
    link.used.set(u, { frame: payload[String(u)], aim: aims[String(u)] ?? [] });
  }
}

/** Left out of the message altogether when nothing on the rig moves. */
function aimField(aims: Record<string, readonly number[]>): { aim?: Record<string, readonly number[]> } {
  return Object.keys(aims).length === 0 ? {} : { aim: aims };
}

/**
 * Darken every universe that has carried light, on every output. This is stop.
 * Heads stay pointing where they are.
 *
 * Sends the dark frame each time it is called, dark already or not: a packet can be
 * lost on the way to the rig, and pressing stop again is what anyone does when
 * the lights stay on. It never waits behind a backlog, and with the connection
 * down it is sent as soon as the connection returns. The message is marked, so
 * the connector repeats it even where it thinks the universe is dark already.
 */
export function sendBlackout(): void {
  blackoutLink(_bridgeLink);
  blackoutLink(_directLink);
}

function blackoutLink(link: Link): void {
  dropHeld(link);
  if (link === _bridgeLink) cancelStopRepeats();
  if (link.used.size === 0) return;
  // From what this receiver was last sent, which after a change of output is
  // not what the scene now running has in the buffers.
  const universes: Record<string, number[]> = {};
  const aims: Record<string, readonly number[]> = {};
  for (const [u, last] of link.used) {
    universes[String(u)] = darkFrame(last.frame, last.aim);
    if (last.aim.length > 0) aims[String(u)] = last.aim;
  }
  const socket = openSocket(link);
  link.owesDark = !socket || !transmit(socket, JSON.stringify({
    type: 'dmx', blackout: true, universes, ...aimField(aims),
  }));
  if (!link.owesDark) link.lit.clear();
  if (link === _bridgeLink && !link.owesDark && Object.keys(aims).length > 0 && repeatsOnlyZeros()) {
    for (const ms of STOP_REPEATS_MS) {
      _stopRepeats.push(setTimeout(() => {
        const open = openSocket(link);
        if (open) transmit(open, JSON.stringify({ type: 'dmx', blackout: true, universes }));
      }, ms));
    }
  }
}

/**
 * A connector sends a blackout more than once, because a network packet can be
 * lost and a lamp holds its last level. One this old takes a stop that leaves
 * the heads pointing for an ordinary frame and sends it once, so the page
 * repeats it.
 */
const LAST_WITHOUT_AIM = '0.7.5';
const STOP_REPEATS_MS = [55, 120];
let _stopRepeats: Array<ReturnType<typeof setTimeout>> = [];

function repeatsOnlyZeros(): boolean {
  return _connectorVersion === null || (compareVersions(_connectorVersion, LAST_WITHOUT_AIM) ?? 1) <= 0;
}

function cancelStopRepeats(): void {
  for (const t of _stopRepeats) clearTimeout(t);
  _stopRepeats = [];
}

/**
 * Leave the connector's output dark and stop feeding it, for a scene that has
 * moved to usb() or td(). The next artnet(), sacn(), osc() or mock() takes it
 * up again.
 *
 * Only for an output a scene chose. A connector set up by bridge.config.json
 * is sent to whether or not the scene names an output, and stays that way.
 */
export function releaseConnector(): void {
  if (!_lastConfig) return;
  blackoutLink(_bridgeLink);
  if (!_bridgeLink.owesDark) _bridgeLink.used.clear();
  _lastConfig = null;
  _configDelivered = false;
  _released = true;
}

// ─── Direct output: browser straight to a WebSocket receiver ─────────────────
//
// A browser cannot open a UDP socket, so it cannot send Art-Net itself. It can
// open a WebSocket, and anything already running on the machine that receives
// WebSocket can do the UDP part. TouchDesigner's WebSocket DAT is the usual
// one: the page sends frames straight to TD, and TD puts Art-Net on the wire.
// gobo's own bridge is not involved, so the hosted build works with nothing
// installed beyond what is already open.
//
// The limit is mixed content. A page served over https may only open ws:// to
// localhost or 127.0.0.1, which browsers treat as trustworthy. A receiver on
// another machine needs the page served over http, or the receiver behind wss.

let _direct: WebSocket | null = null;
let _directUrl: string | null = null;
let _directConnected = false;
let _directReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let _directReconnectDelay = RECONNECT_MIN_MS;
/** True while the backoff timer is the one calling connectDirect. */
let _directRetrying = false;
const _onDirectStatusChange = new Set<(connected: boolean) => void>();

export function onDirectStatusChange(fn: (connected: boolean) => void): void {
  _onDirectStatusChange.add(fn);
}

export function isDirectConnected(): boolean {
  return _directConnected;
}

export function getDirectUrl(): string | null {
  return _directUrl;
}

/**
 * True when the browser will refuse this connection as mixed content. The UI
 * reports this up front because the failure otherwise looks identical to "the
 * receiver is not running", and restarting the receiver does not fix it.
 */
export function isBlockedAsMixedContent(host: string): boolean {
  const secure = typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const trusted = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  return secure && !trusted;
}

/** Open a direct output socket to a WebSocket receiver such as TouchDesigner. */
export function connectDirect(host = 'localhost', port = 9980): void {
  const url = `ws://${host}:${port}`;
  // Every run of a td() scene calls this. Reopening a working socket would
  // lose the frames sent meanwhile and show the receiver a new client each time.
  if (url === _directUrl && _direct
    && (_direct.readyState === WebSocket.OPEN || _direct.readyState === WebSocket.CONNECTING)) return;
  if (_directUrl !== null && url !== _directUrl) disconnectDirect();
  _directUrl = url;
  // A scene calling td() is someone acting on the connection, often because
  // they just opened the receiver, so go back to retrying quickly.
  if (!_directRetrying) _directReconnectDelay = RECONNECT_MIN_MS;

  if (_directReconnectTimer) {
    clearTimeout(_directReconnectTimer);
    _directReconnectTimer = null;
  }
  closeDirectSocket();

  try {
    _direct = new WebSocket(url);
  } catch {
    scheduleDirectReconnect();
    return;
  }

  _direct.onopen = () => {
    _directConnected = true;
    _directReconnectDelay = RECONNECT_MIN_MS;
    if (_directLink.owesDark) blackoutLink(_directLink);
    for (const fn of _onDirectStatusChange) fn(true);
    console.log(`[gobo] direct output connected (${url})`);
  };
  _direct.onclose = () => {
    if (_directConnected) {
      _directConnected = false;
      for (const fn of _onDirectStatusChange) fn(false);
    }
    scheduleDirectReconnect();
  };
  _direct.onerror = () => {
    // onclose follows, which handles the retry.
  };
}

/**
 * Darken the receiver, close the socket and stop retrying. Called when a scene
 * picks another output, which would otherwise leave the receiver on its last
 * look. A close sends what is already queued first, so the zeros arrive.
 */
export function disconnectDirect(): void {
  blackoutLink(_directLink);
  _directLink.used.clear();
  _directLink.lit.clear();
  _directLink.owesDark = false;
  _directLink.frameBytes = 0;
  _directUrl = null;
  if (_directReconnectTimer) {
    clearTimeout(_directReconnectTimer);
    _directReconnectTimer = null;
  }
  closeDirectSocket();
  if (_directConnected) {
    _directConnected = false;
    for (const fn of _onDirectStatusChange) fn(false);
  }
}

function closeDirectSocket(): void {
  if (!_direct) return;
  _direct.onopen = null;
  _direct.onclose = null;
  _direct.onerror = null;
  try { _direct.close(); } catch { /* already closed */ }
  _direct = null;
}

function scheduleDirectReconnect(): void {
  if (!_directUrl) return;
  if (_directReconnectTimer) return;
  // Same backoff as the bridge, for the same reason: a scene that names a
  // receiver nobody is running should not fail at it twice a second for the
  // whole show. Reset on connect, and on the next td() call, which is what
  // someone who has just started TouchDesigner will run.
  const delay = _directReconnectDelay;
  _directReconnectDelay = Math.min(_directReconnectDelay * 2, RECONNECT_MAX_MS);
  _directReconnectTimer = setTimeout(() => {
    _directReconnectTimer = null;
    if (_directUrl) {
      const [, host, port] = /^ws:\/\/([^:]+):(\d+)$/.exec(_directUrl) ?? [];
      if (!host || !port) return;
      // Marked so connectDirect knows this is the backoff continuing (not a
      // scene asking again) and does not reset the delay to two seconds on
      // every attempt.
      _directRetrying = true;
      try {
        connectDirect(host, Number(port));
      } finally {
        _directRetrying = false;
      }
    }
  }, delay);
}

/**
 * Push the editor's text to the receiver, for showing the running code inside
 * TouchDesigner. Ignored by receivers that only handle `dmx` messages.
 */
export function sendDirectCode(text: string): void {
  const socket = openSocket(_directLink);
  if (socket) transmit(socket, JSON.stringify({ type: 'code', text }));
}
