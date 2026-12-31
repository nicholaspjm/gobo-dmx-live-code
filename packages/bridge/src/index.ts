/**
 * gobo bridge: a WebSocket server that routes DMX universe data to
 * Art-Net UDP, sACN E1.31, OSC, or mock (console log).
 *
 * Listens on ws://localhost:3001, on this machine's loopback only unless it is
 * started with --lan, and only for pages that are gobo's own. See access.ts.
 * Config: bridge.config.json, read from this package's own directory (NOT the
 * process working directory) and overridden at runtime by config messages from
 * the editor's artnet() / sacn() / osc() / mock() calls.
 *
 * Wire format expected from the UI:
 *   { type: "dmx", universes: { "1": [0, 128, 255, ...], ... } }
 *
 * { ..., blackout: true } marks a frame sent by the stop key, and
 * { ..., aim: { "1": [17, 18] } } names the channels that point a light, which
 * going dark leaves alone. Going the other
 * way, the connector says hello (version.ts) and how its output is doing
 * (status.ts).
 *
 * Every socket and server here has an error handler and every send has a
 * callback, so a bad host or an unplugged cable costs frames rather than the
 * process.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { createSocket, Socket } from 'dgram';
import {
  applyConfig, describeTarget, mayShareReceiver, readConfigFile, sacnBaseProblem, targetOf,
  type BridgeConfig, type Target,
} from './config.js';
import { findNodes } from './discover.js';
import { createFrameRouter } from './frames.js';
import { createHeartbeat, PING_EVERY_MS } from './heartbeat.js';
import { dropLoginItem, ensureLoginItem, loginItemPath, type LoginItemSystem } from './login-item.js';
import { createOutput } from './output.js';
import { isInsideRoot } from './serve-ui.js';
import { createShutdown, ignoreLostOutput, stopOnSignals } from './shutdown.js';
import { createStatusBoard } from './status.js';
import { connectorHello, CONNECTOR_VERSION } from './version.js';
import { createNetworkWatch, localNetworks, ownAddressOn } from './networks.js';
import { bindAddresses, createPolicy, parseAccessArgs, printable } from './access.js';
import { listenAll, type Listening, type Refusal } from './listen.js';
import {
  askVersion, cleanupOld, createIdleGate, download, downloadPathFor, fetchLatest, planUpdate, swapInPlace,
} from './updater.js';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync, unlinkSync, rmSync } from 'fs';
import { resolve, dirname, basename, sep } from 'path';
import { fileURLToPath } from 'url';
import { networkInterfaces, homedir, hostname } from 'os';
import { spawn, execFileSync } from 'child_process';

// --version answers and stops, before anything is printed or bound. The
// updater runs a freshly downloaded copy this way to see that it starts, and
// that it is the version it claims to be, before trusting it with the login
// item.
if (process.argv.includes('--version')) {
  console.log(CONNECTOR_VERSION);
  process.exit(0);
}

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(`gobo connector ${CONNECTOR_VERSION}
Sends gobo's Art-Net, sACN and OSC output to the network. Run it, then open gobo.

  --no-open             do not open a browser
  --no-install          do not add the login item that starts it with the computer
  --uninstall           remove that login item
  --no-update           do not replace itself when a new release comes out
  --lan                 listen on every network interface, not just this computer
  --allow-origin <url>  also accept pages from that site (repeatable)
  --ui <dir>            also serve a built copy of the app from the same port
  --config <path>       read startup config from a specific file
  --version             print the version and stop

https://github.com/nicholaspjm/gobo-dmx-live-code`);
  process.exit(0);
}

// ─── Config ──────────────────────────────────────────────────────────────────

/**
 * Where to read bridge.config.json from.
 *
 * Three cases. An explicit --config wins. A packaged single-file build looks
 * beside its own executable, because there is no package directory to be
 * relative to. Otherwise it is the usual spot inside the repo.
 *
 * "Packaged" is detected from the executable's name: a single-file build runs
 * as gobo-connector, not as node.
 */
const PACKAGED = !/^node(\.exe)?$/i.test(basename(process.execPath));

/**
 * Whether a package manager owns this copy, and therefore owns where it lives.
 *
 * The login item records the path it is running from, and `process.execPath` is
 * resolved through symlinks, so under Homebrew it records the versioned Cellar
 * directory rather than the stable one. The next `brew upgrade` moves that out
 * from under it and the login item points at a connector that is stale or gone.
 * That failure has been investigated twice already, so the connector does not
 * install a login item here.
 *
 * Homebrew has its own answer, and the formula ships it:
 * `brew services start gobo-connector`, written against the opt path and
 * rewritten on every upgrade.
 */
const UNDER_PACKAGE_MANAGER = /[\\/](?:Cellar|linuxbrew)[\\/]/i.test(process.execPath);

/**
 * Started from the npm package, `npx gobo-connector`, rather than from a
 * download or a checkout. Set by bin/gobo-connector.mjs.
 *
 * It behaves like the download where that helps someone who has just typed one
 * command: no config file expected, the app's address printed and opened. It
 * installs no login item, because under npx it runs from a cache directory npm
 * clears when it likes.
 */
const VIA_NPM = (globalThis as { goboViaNpm?: boolean }).goboViaNpm === true;

/**
 * Whether this copy replaces itself when a release comes out (updater.ts).
 *
 * Only the downloaded connector. A copy Homebrew owns is upgraded by brew, and
 * replacing it behind brew's back would leave brew wrong about what it
 * installed. npx fetches the latest itself. Inside the desktop app the
 * executable is Electron, and swapping the connector over it would destroy the
 * app. CI builds and tests it and must not reach out to GitHub from a test.
 * --no-update is the way to say no.
 */
const AUTO_UPDATE =
  PACKAGED &&
  !UNDER_PACKAGE_MANAGER &&
  process.versions.electron === undefined &&
  !process.argv.includes('--no-update') &&
  !process.env.CI;

// What a Windows update leaves beside the executable, cleared on the next start.
if (PACKAGED && !UNDER_PACKAGE_MANAGER && process.versions.electron === undefined) cleanupOld(process.execPath);

function resolveConfigPath(): string {
  const flag = process.argv.indexOf('--config');
  if (flag !== -1 && process.argv[flag + 1]) return resolve(process.argv[flag + 1]);
  if (PACKAGED) return resolve(dirname(process.execPath), 'bridge.config.json');
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', 'bridge.config.json');
}

const configPath = resolveConfigPath();

let config: BridgeConfig = { mode: 'mock' };
try {
  const loaded = JSON.parse(readFileSync(configPath, 'utf-8')) as Record<string, unknown>;
  const { config: usable, refused, warning } = readConfigFile(loaded);
  config = usable;
  if (warning) console.error(`[bridge] bridge.config.json: ${warning}`);
  if (refused === null) {
    console.log(`[bridge] config loaded, mode: ${config.mode}`);
  } else {
    // Logged as an error so it does not look like a working output.
    console.error(`[bridge] bridge.config.json: ${refused}`);
    console.error('[bridge] falling back to mock: nothing reaches the rig until that is corrected.');
  }
} catch (err) {
  // A missing file is a normal first run. Unreadable or malformed JSON is a
  // mistake and is reported as one, so the two do not share a silent default.
  if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
    if (PACKAGED || VIA_NPM) {
      // Expected: a connector is configured by the app's artnet() / sacn() /
      // osc() call, not by a file the user was never asked to create.
      console.log('[gobo] no config file, waiting for the app to choose an output');
    } else {
      console.warn(`[bridge] no bridge.config.json at ${configPath}, using mock mode`);
    }
  } else {
    console.error(`[bridge] could not read ${configPath}: ${(err as Error).message}`);
    console.error('[bridge] falling back to mock: nothing reaches the rig until that is fixed.');
  }
}

// ─── Error reporting ─────────────────────────────────────────────────────────

/**
 * What a socket error means, in one line someone can act on. Node's own
 * messages ("send EHOSTUNREACH") say what broke but not what to do about it.
 */
function explainSocketError(err: NodeJS.ErrnoException): string {
  switch (err.code) {
    case 'EACCES':
    case 'EPERM':
      return 'the OS refused the send; a firewall or security policy is blocking outbound UDP';
    case 'EADDRINUSE':
      return 'the local port is already taken, probably by another bridge or lighting app';
    case 'ENETUNREACH':
    case 'EHOSTUNREACH':
    case 'ENETDOWN':
      return 'no route to that address: check the interface is up and on the same subnet as the node'
        // macOS answers the same way when it has not allowed the program onto
        // the local network, and a login item gets no prompt anyone sees.
        + (process.platform === 'darwin'
          ? ', and that gobo is allowed in System Settings, Privacy & Security, Local Network' : '');
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'that host name could not be resolved: pass a literal IP address instead';
    case 'EADDRNOTAVAIL':
      return 'the local address is not available; the network it was bound to may have gone away';
    case 'ERR_SOCKET_DGRAM_NOT_RUNNING':
      return 'the UDP socket has been closed';
    default:
      return err.message;
  }
}

/**
 * Send failures arrive at frame rate. One unreachable host prints thousands of
 * identical lines a minute (worse under OSC, which sends one packet per
 * channel) and buries everything else. Print the first of each kind
 * immediately, then at most one line per interval with a count of the rest.
 *
 * A dropped frame is not fatal: the next frame is 16ms away.
 */
const SEND_ERROR_REPEAT_MS = 5000;
const _sendErrors = new Map<string, { last: number; suppressed: number }>();

/** A send that fails now and then is one problem, not a new one each time. */
const SEND_RECOVERED_MS = 2000;
let _lastSendErrorAt = 0;

function reportSendError(protocol: string, target: string, err: NodeJS.ErrnoException): void {
  const code = err.code ?? 'error';
  const key = `${protocol}|${code}|${target}`;
  const now = Date.now();
  // Only for where output goes now. The dark frames for a target that is being
  // left can fail too, and nobody needs to act on that.
  if (isCurrentTarget(protocol, target)) {
    _lastSendErrorAt = now;
    // One entry per kind for the page. sACN has an address per universe, and
    // naming each would push everything else off the list.
    const id = `send:${protocol}:${code}`;
    if (!_status.has(id)) {
      _status.raise(id, 'error', `${protocol} to ${target} is not getting out, ${code}: ${explainSocketError(err)}`);
    }
  }
  const seen = _sendErrors.get(key);

  if (seen && now - seen.last < SEND_ERROR_REPEAT_MS) {
    seen.suppressed++;
    return;
  }

  const repeats = seen && seen.suppressed > 0 ? ` (+${seen.suppressed} more since the last line)` : '';
  console.error(
    `[bridge] ${protocol} send to ${target} failed, ${code}: ${explainSocketError(err)}${repeats}`,
  );
  _sendErrors.set(key, { last: now, suppressed: 0 });
}

function isCurrentTarget(protocol: string, target: string): boolean {
  switch (_target.mode) {
    case 'sacn':
      return protocol === 'sACN';
    case 'artnet':
      return protocol === 'Art-Net' && target === `${_target.host}:${_target.port}`;
    case 'osc':
      return protocol === 'OSC' && target === `${_target.host}:${_target.port}`;
    case 'mock':
      return false;
  }
}

function reportSendOk(): void {
  if (_lastSendErrorAt === 0 || Date.now() - _lastSendErrorAt < SEND_RECOVERED_MS) return;
  _lastSendErrorAt = 0;
  _status.clear('send');
}

// ─── UDP socket (shared by Art-Net, sACN and OSC) ────────────────────────────

let udp: Socket | null = null;

/**
 * Create the shared output socket with its error handling already attached.
 * A dgram socket that emits 'error' with no listener throws out of the event
 * loop and takes the bridge down, so this is a factory rather than two
 * hand-rolled call sites.
 */
function createUdpSocket(reason: string, ready?: (socket: Socket) => void): Socket {
  const socket = createSocket('udp4');

  socket.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`[bridge] UDP socket error ${err.code ?? 'error'}: ${explainSocketError(err)}`);
    _status.raise('socket', 'error', `UDP socket error ${err.code ?? 'error'}: ${explainSocketError(err)}`);
  });

  // Node closes the socket after a fatal socket error. Drop the reference so
  // the send paths no-op on their `if (!udp)` guard instead of throwing on
  // every frame. Guarded because a later mode switch may already have replaced
  // this socket with a live one.
  socket.on('close', () => {
    if (udp === socket) {
      udp = null;
      console.warn('[bridge] UDP socket closed. No output until an output mode is selected again.');
    }
  });

  socket.bind(() => {
    try {
      // Without this, sends to a .255 broadcast address are dropped by the OS
      // on most systems, silently.
      socket.setBroadcast(true);
    } catch (err) {
      console.error(
        `[bridge] could not enable UDP broadcast: ${(err as Error).message}. Unicast and multicast still work.`,
      );
    }
    ready?.(socket);
    console.log(`[bridge] UDP socket ready (${reason})`);
  });

  return socket;
}

/** A socket for each network sACN has been told to use, by the address the
 *  scene gave. Null where this computer is not on that network. */
const _sacnSockets = new Map<string, Socket | null>();

/**
 * The socket whose multicast leaves by the network `address` is on.
 *
 * Without one, the system sends multicast by whichever network it likes best.
 * On a laptop with wifi on, that is the wifi and not the cable to the rig.
 */
function multicastSocket(address: string): Socket | null {
  const known = _sacnSockets.get(address);
  if (known !== undefined) return known;
  const own = ownAddressOn(address, ownNetworks());
  if (own === null) {                             // checkTarget() says so
    _sacnSockets.set(address, null);
    return null;
  }
  const socket = createUdpSocket(`sACN on ${own}`, (s) => {
    try {
      s.setMulticastInterface(own);
    } catch (err) {
      _status.raise('socket', 'error', `sACN cannot use the network of ${own}: ${(err as Error).message}`);
    }
  });
  socket.on('close', () => { if (_sacnSockets.get(address) === socket) _sacnSockets.delete(address); });
  _sacnSockets.set(address, socket);
  return socket;
}

/** Start again after a network came or went: a socket can outlive its cable. */
function forgetSacnSockets(): void {
  const sockets = [..._sacnSockets.values()];
  _sacnSockets.clear();
  for (const socket of sockets) socket?.close();
}

if (config.mode === 'artnet' || config.mode === 'sacn' || config.mode === 'osc') {
  udp = createUdpSocket(`startup, mode ${config.mode}`);
}

// ─── Where output is going ───────────────────────────────────────────────────
//
// The packets are built in artnet.ts, sacn.ts and osc.ts and sent by output.ts;
// frames.ts decides what goes out and when. This part joins them to the socket.

/** Worked out from the config whenever it changes, and never edited in place. */
let _target: Target = targetOf(config);

const _status = createStatusBoard({
  output: () => ({ mode: _target.mode, target: describeTarget(_target) }),
  broadcast: (status) => tellPages(status),
});

const _output = createOutput({
  socket: (network) => (network === undefined ? udp : multicastSocket(network)),
  onSendError: reportSendError,
  onSendOk: reportSendOk,
  onProblem: (id, text) => {
    console.error(`[bridge] ${text}`);
    _status.raise(id, id.startsWith('sacn-range') ? 'error' : 'warning', text);
  },
  mockInterval: () => config.mock?.logIntervalFrames ?? 30,
});

/** Told when the rig goes from dark to lit and back. See onDriving(). */
const _drivingListeners = new Set<(driving: boolean) => void>();

/**
 * Which universes are live, who lit them, and how a blackout is repeated. Lives
 * in its own module so it can be tested: importing this file starts listening
 * sockets.
 */
const _router = createFrameRouter<Target>({
  target: _target,
  send: _output.send,
  address: _output.address,
  leave: _output.leave,
  mayShare: (a, b) => mayShareReceiver(a, b, ownNetworks().map((n) => n.broadcast)),
  // Dark universes only on sACN, where silence means the source is lost. On
  // Art-Net a page that has stopped would go on arguing with whatever else
  // drives the same universe. OSC holds its values and mock only logs.
  keepsAlive: (target, lit) => target.mode === 'sacn' || (lit && target.mode === 'artnet'),
  onDriving: (driving) => { for (const fn of _drivingListeners) fn(driving); },
  onHeld: (client) => tellPage(client as WebSocket, { type: 'held', universes: _router.heldFrom(client) }),
});

function ownNetworks(): ReturnType<typeof localNetworks> {
  return localNetworks(networkInterfaces());
}

// ─── Runtime config update ───────────────────────────────────────────────────

function handleConfigMessage(msg: Record<string, unknown>): void {
  if (msg.mode === undefined) {
    console.warn('[bridge] config message carried no mode, ignored');
    return;
  }

  _status.clear('config');
  const change = applyConfig(config, msg);
  if (change.refused !== null) {
    const text = `${change.refused}. Output stays on ${describeTarget(_target)}`;
    console.error(`[bridge] config message: ${text}`);
    _status.raise('config', 'error', text);
    return;
  }
  if (change.warning !== null) {
    console.error(`[bridge] config message: ${change.warning}`);
    _status.raise('config', 'warning', change.warning);
  }
  config = change.config;

  // A new base moves scene uni 0 to a different wire universe, so what was
  // reported about the old mapping may no longer hold. Cleared on every sACN
  // config, so a scene that is still wrong is reported again.
  _output.forgetProblems();
  _status.clear('sacn-clash');
  _status.clear('sacn-range');

  // Create UDP socket if switching to a network mode and none exists
  if (config.mode !== 'mock' && !udp) {
    _status.clear('socket');
    udp = createUdpSocket(`switched to ${config.mode}`);
  }

  const next = targetOf(config);
  if (describeTarget(next) !== describeTarget(_target)) {
    _lastSendErrorAt = 0;
    _status.clear('send');
  }
  _target = next;
  // Darkens what the old target was left showing. Every run of a scene sends
  // its config again, and one that changes nothing does nothing here.
  const darkened = _router.retarget(next);
  if (darkened.length > 0) {
    console.log(`[bridge] output changed: blacking out universe ${darkened.join(', ')} on the old one`);
  }

  console.log(`[bridge] config updated: ${describeTarget(_target)}`);
  checkTarget();
  _status.refresh();
}

/** Look for a target that can be sent to and still lights nothing. */
function checkTarget(): void {
  const base = sacnBaseProblem(config);
  if (base === null) {
    _status.clear('sacn-base');
  } else {
    console.error(`[bridge] ${base}`);
    _status.raise('sacn-base', 'warning', base);
  }
  _status.clear('sacn-network');
  if (_target.mode === 'sacn' && _target.network !== undefined && ownAddressOn(_target.network, ownNetworks()) === null) {
    const mine = ownNetworks().map((n) => n.address).join(' and ') || 'not on a network';
    const text = `sACN: this computer is not on the network of ${_target.network}, so nothing is sent. This computer is ${mine}`;
    console.error(`[bridge] ${text}`);
    _status.raise('sacn-network', 'error', text);
  }
  warnIfSendingToSelf();
}

/**
 * Warn when the output host is one of this machine's own interface addresses.
 *
 * Writing your computer's IP instead of the node's is the most common Art-Net
 * mistake, and it fails silently: the frames are sent, the socket reports
 * success, and nothing reaches the rig. The bridge is the only part of the
 * system that can see the local interface list, so the check belongs here.
 */
function warnIfSendingToSelf(): void {
  _status.clear('own-address');
  if (_target.mode !== 'artnet' && _target.mode !== 'osc') return;
  const { host } = _target;
  if (host === '127.0.0.1' || host === 'localhost') return;

  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal && a.address === host) {
        const text = `${host} is this machine's own address, so nothing reaches the rig. `
          + "Use the node's IP, or the broadcast address for that subnet";
        console.warn(`[bridge] ${text}.`);
        _status.raise('own-address', 'warning', text);
        return;
      }
    }
  }
}

// ─── Route DMX message ───────────────────────────────────────────────────────

let _dmxMsgCount = 0;

/** The channel numbers in a list off the wire, and nothing else in it. An older
 *  page sends none. */
function channelList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((c): c is number => Number.isInteger(c) && c >= 1 && c <= 512);
}

/** One universe's levels off the wire, or null for anything else. Checked here
 *  because a frame is kept and sent again later, from a timer, where a value
 *  that cannot be read would end the process. */
function levelList(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length < 1) return null;
  return raw.slice(0, 512).map((v) => (typeof v === 'number' && v > 0 ? Math.min(255, Math.trunc(v)) : 0));
}

/**
 * `stop` marks a frame the operator's stop key sent. Its dark universes get the
 * repeats even if they are thought to be dark already, because someone pressing
 * stop again is looking at a light that is still on.
 */
function handleDmxMessage(
  universes: Record<string, unknown>, client: WebSocket, stop: boolean, aims: Record<string, unknown>,
): void {
  _dmxMsgCount++;
  if (_dmxMsgCount === 1) {
    console.log(`[bridge] receiving DMX data (${Object.keys(universes).length} universe(s))`);
  }
  const frames: Array<{ universe: number; channels: number[] }> = [];
  for (const [name, raw] of Object.entries(universes)) {
    const channels = levelList(raw);
    if (channels === null || !/^\d{1,5}$/.test(name)) continue;
    // Light first. A scene that moved from universe 0 to the one sACN sends 0
    // on has both here, and the dark one is only skipped once the other is up.
    if (channels.some((v) => v > 0)) frames.unshift({ universe: Number(name), channels });
    else frames.push({ universe: Number(name), channels });
  }
  for (const { universe, channels } of frames) {
    if (stop) _router.blackout(universe, client, channels);
    else _router.handle(universe, channels, client, channelList(aims[String(universe)]));
  }
}

// ─── WebSocket server ─────────────────────────────────────────────────────────

/**
 * Optional: serve the built UI from this same server.
 *
 * A browser cannot open a UDP socket, so a native process has to exist for
 * Art-Net to reach a rig at all. Serving the app from the bridge means that
 * process is the only thing to start, and the page's WebSocket is same-origin
 * rather than a second port to get wrong. Passed as `--ui <dir>`; without it,
 * an HTTP request gets a one-line status reply.
 */
const uiDirArg = process.argv.indexOf('--ui');
const UI_DIR = uiDirArg !== -1 && process.argv[uiDirArg + 1]
  ? resolve(process.argv[uiDirArg + 1])
  : null;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function serveUi(req: IncomingMessage, res: ServerResponse): void {
  const root = UI_DIR as string;
  // decodeURIComponent throws URIError on a malformed escape, and nothing above
  // this request handler catches it. Uncaught, a single `GET /%` from anything
  // that could reach this port would kill the connector without a blackout, so
  // every receiver would hold its last frame and the rig would freeze lit while
  // the app went on showing a scene.
  let urlPath: string;
  try {
    urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('bad request');
    return;
  }
  // Resolve inside the root and verify it stayed there. Local-only is not a
  // reason to serve arbitrary files off the disk.
  const candidate = resolve(root, '.' + (urlPath.endsWith('/') ? `${urlPath}index.html` : urlPath));
  const target = isInsideRoot(root, candidate) && existsSync(candidate) && statSync(candidate).isFile()
    ? candidate
    : resolve(root, 'index.html'); // single page app, unknown paths get the shell

  try {
    const body = readFileSync(target);
    const ext = target.slice(target.lastIndexOf('.'));
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  }
}

function handleHttp(req: IncomingMessage, res: ServerResponse): void {
  if (UI_DIR) {
    serveUi(req, res);
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('gobo bridge running');
}

// noServer: listen.ts owns the HTTP servers and hands over only the upgrades
// that passed the access checks.
const wss = new WebSocketServer({ noServer: true });

wss.on('error', (err) => {
  console.error(`[bridge] WebSocket server error ${(err as NodeJS.ErrnoException).code ?? 'error'}: ${err.message}`);
});

/** Send a message to every page that is connected. */
function tellPages(message: object): void {
  const text = JSON.stringify(message);
  for (const ws of wss.clients) {
    // The callback keeps a failed write off the socket's shared error path. The
    // page it was for has gone, which its own close event deals with.
    if (ws.readyState === WebSocket.OPEN) ws.send(text, () => { /* gone */ });
  }
}

function tellPage(ws: WebSocket, message: object): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message), () => { /* gone */ });
}

/** Pages waiting for the search that is running. */
const _searchers = new Set<WebSocket>();

/** Look for Art-Net nodes, because a page asked. One search serves everybody. */
function searchForNodes(ws: WebSocket): void {
  const running = _searchers.size > 0;
  _searchers.add(ws);
  if (running) return;
  const tell = (message: object): void => { for (const page of _searchers) tellPage(page, { type: 'nodes', ...message }); };
  console.log('[bridge] looking for Art-Net nodes');
  findNodes({ networks: ownNetworks(), onFound: (nodes) => tell({ nodes, done: false }) }).then((nodes) => {
    console.log(`[bridge] ${nodes.length === 0 ? 'no Art-Net node answered' : `found ${nodes.map((n) => `${n.name} at ${n.ip}`).join(', ')}`}`);
    tell({ nodes, done: true });
  }, (err: Error) => {
    console.error(`[bridge] could not look for Art-Net nodes: ${err.message}`);
    tell({ nodes: [], done: true, problem: err.message });
  }).finally(() => _searchers.clear());
}

const _heartbeat = createHeartbeat<WebSocket>(() => wss.clients);

const _networks = createNetworkWatch(ownNetworks, (networks) => {
  console.log('[bridge] the networks on this computer changed');
  tellPages(connectorHello(AUTO_UPDATE, networks));
  forgetSacnSockets();
  checkTarget();
});

/** Fine enough that a universe is re-sent within the second E1.31 asks for. */
const KEEP_ALIVE_CHECK_MS = 200;
const NETWORK_CHECK_MS = 3000;
const _timers = [
  setInterval(() => _router.keepAlive(), KEEP_ALIVE_CHECK_MS),
  setInterval(() => _heartbeat.beat(), PING_EVERY_MS),
  setInterval(() => { if (wss.clients.size > 0) _networks.check(); }, NETWORK_CHECK_MS),
];
for (const timer of _timers) timer.unref();

/** Set once the connector is on its way out, and never cleared. */
let _stopping = false;

wss.on('connection', (ws: WebSocket) => {
  console.log(`[bridge] client connected (${wss.clients.size} total)`);
  // A page is driving the rig, so a waiting update waits longer.
  cancelIdleUpdate();

  // A client that vanishes mid-frame (laptop lid, wifi drop) emits 'error' on
  // its socket; with no listener that throws and kills the bridge along with
  // every other client's output.
  ws.on('error', (err) => {
    console.error(`[bridge] client socket error: ${err.message}`);
  });

  // Say what this connector is before anything else happens on the socket. A
  // connector too old to send this sends nothing, and the page reads that
  // silence as an old connector. Sent after the error handler above is
  // installed, so a client that vanishes during the write cannot take the
  // process with it.
  ws.send(JSON.stringify(connectorHello(AUTO_UPDATE, ownNetworks())), (err) => {
    // A callback rather than none, so a failed write lands here instead of on
    // the socket's shared error path. Nothing to do about it: the only page
    // this mattered to has gone.
    if (err) console.log(`[bridge] client left before the version reached it: ${err.message}`);
  });
  // Then how its output is doing, so a page opened after a problem started
  // hears about it too.
  ws.send(JSON.stringify(_status.snapshot()), () => { /* gone, as above */ });

  ws.on('pong', () => _heartbeat.alive(ws));

  ws.on('message', (raw) => {
    if (_stopping) return;
    _heartbeat.alive(ws);
    try {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (msg.type === 'dmx' && msg.universes) {
        handleDmxMessage(
          msg.universes as Record<string, unknown>, ws, msg.blackout === true,
          (msg.aim ?? {}) as Record<string, unknown>,
        );
      } else if (msg.type === 'config') {
        handleConfigMessage(msg);
      } else if (msg.type === 'find-nodes') {
        searchForNodes(ws);
      } else if (msg.type === 'ran') {
        _router.took(
          ws, typeof msg.ago === 'number' && msg.ago > 0 ? msg.ago : 0,
          typeof msg.page === 'string' ? msg.page.slice(0, 64) : undefined,
        );
      } else {
        console.log(`[bridge] unknown message type: ${msg.type}`);
      }
    } catch (err) {
      console.error('[bridge] malformed message:', (err as Error).message);
    }
  });

  ws.on('close', () => {
    console.log(`[bridge] client disconnected (${wss.clients.size} remaining)`);
    // Darken what this page was lighting. A closed tab, a crashed browser or a
    // shut laptop lid sends no final frame, and receivers hold their last value
    // indefinitely. The stop action in the app blacks out when the operator
    // asks; this covers the case where nobody got to ask. Universes that
    // another page is driving are left to it.
    const darkened = _router.clientGone(ws);
    if (darkened.length > 0) {
      console.log(`[bridge] app disconnected: blacking out universe ${darkened.join(', ')}`);
    }
    if (wss.clients.size === 0) {
      _lastClientLeftAt = Date.now();
      scheduleIdleUpdate();
      _updateGate.idle();
    }
  });
});

/**
 * The page looks for the connector on 3001 and nowhere else. GOBO_PORT is for
 * tests, so they can run beside a connector that is in use.
 */
const PORT = Number(process.env.GOBO_PORT) || 3001;

/**
 * Where the app lives when the connector is not serving a local copy. Also the
 * one site on the internet whose pages may connect, which is why a fork that
 * hosts its own build changes this line and nothing else.
 */
const HOSTED_APP = 'https://gobolive.cc/';

// ─── Who may connect ─────────────────────────────────────────────────────────
// Loopback only and gobo's own pages only, unless the operator says otherwise
// with --lan or --allow-origin. The reasoning is at the top of access.ts.

const accessArgs = parseAccessArgs(process.argv, process.env);

/**
 * This machine's own addresses and names, for LAN mode. Read on each use: a
 * connector can run for days, and a DHCP lease can change under it.
 */
function ownHosts(): ReadonlySet<string> {
  const names = new Set<string>();
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      // A link-local IPv6 address carries its interface as %en0, which no Host
      // header or origin ever does.
      names.add(a.address.toLowerCase().replace(/%.*$/, ''));
    }
  }
  const own = hostname().toLowerCase().replace(/\.$/, '');
  if (own !== '') {
    names.add(own);
    names.add(own.endsWith('.local') ? own.slice(0, -'.local'.length) : `${own}.local`);
  }
  return names;
}

const accessPolicy = createPolicy({
  lan: accessArgs.lan,
  hostedApp: HOSTED_APP,
  extraOrigins: accessArgs.extraOrigins,
  ownHosts,
});

/**
 * Say once, per page, that it was turned away.
 *
 * Once rather than per attempt, because a page that is refused retries, and a
 * log that repeats the same line every two seconds hides everything else in it.
 * Capped, because what is being remembered is chosen by whoever is knocking.
 */
const REFUSALS_REMEMBERED = 50;
const _refusalsSeen = new Set<string>();

function logRefusal(req: IncomingMessage, refusal: Refusal): void {
  const origin = req.headers.origin;
  const who = origin === undefined ? `a request for ${req.headers.host ?? 'no host'}`
    : origin === 'null' ? 'a page with no origin ("null")'
    : `a page from ${origin}`;
  const key = `${refusal.during} ${refusal.check} ${who}`;
  if (_refusalsSeen.has(key)) return;
  if (_refusalsSeen.size >= REFUSALS_REMEMBERED) {
    if (_refusalsSeen.size === REFUSALS_REMEMBERED) {
      _refusalsSeen.add('(limit)');
      console.warn('[bridge] refused more connections than it will list; further ones are not logged.');
    }
    return;
  }
  _refusalsSeen.add(key);
  console.warn(`[bridge] refused ${printable(who)}: ${refusal.reason}.`);
  // Only where allowing the origin would let it in. A Host refusal is
  // DNS rebinding or a misaddressed request, and no flag should be offered for
  // that.
  if (refusal.check === 'origin' && origin !== undefined && origin !== 'null') {
    console.warn(`[bridge] if that page is yours, start the connector with --allow-origin ${printable(origin)}`);
  }
}

// ─── Self install (packaged connector only) ──────────────────────────────────
//
// A browser cannot open a UDP socket, so reaching a lighting node always needs
// something native running. Launching it by hand every time would undercut a
// browser tool, so the connector registers itself as a per-user login item the
// first time it runs. After that, the user only has to open the app.
//
// Per-user only: no administrator rights, no registry, no system service, and
// one flag to undo it.

// What the file holds on each system, and how it is kept right, is in
// login-item.ts.

const _loginItems: LoginItemSystem = {
  read: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null),
  write: (path, body) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body, 'utf8');
  },
  remove: (path) => unlinkSync(path),
  systemctl: (...args) => {
    try {
      execFileSync('systemctl', ['--user', ...args], { timeout: 5000, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
      return null;
    } catch (err) {
      const { stderr, message } = err as Error & { stderr?: string };
      return `systemctl --user ${args.join(' ')}: ${(stderr || message).trim().split('\n')[0]}`;
    }
  },
};

function installLoginItem(): void {
  const result = ensureLoginItem(process.platform, homedir(), process.execPath, _loginItems);
  switch (result.did) {
    case 'installed':
      console.log('[gobo] set to start automatically when you log in.');
      console.log(`[gobo] undo that any time by running this with --uninstall, or deleting:`);
      console.log(`       ${loginItemPath(process.platform, homedir())}`);
      break;
    case 'repointed':
      console.log(`[gobo] the copy that starts when you log in is now this one: ${process.execPath}`);
      break;
    case 'failed':
      // Not fatal: the connector still works for this session.
      console.warn(`[gobo] could not set up automatic start: ${result.why}`);
      break;
    case 'nothing':
      break;
  }
}

function removeLoginItem(): void {
  const path = loginItemPath(process.platform, homedir());
  try {
    if (dropLoginItem(process.platform, homedir(), _loginItems)) {
      console.log(`[gobo] removed ${path}`);
      console.log('[gobo] it will not start on its own again. A connector that is running keeps running until you stop it.');
    } else {
      console.log('[gobo] automatic start was not set up, nothing to remove.');
    }
  } catch (err) {
    console.error(`[gobo] could not remove ${path}: ${(err as Error).message}`);
  }
}

if (process.argv.includes('--uninstall')) {
  if (PACKAGED) removeLoginItem();
  else console.log('[gobo] only the downloaded connector adds a login item, so there is nothing to remove here.');
  process.exit(0);
}

/** What to say about who can reach this connector, once it is listening. */
function describeAccess(bound: string[]): void {
  if (accessArgs.lan) {
    console.warn(`[bridge] --lan: listening on ${bound.join(', ')}, port ${PORT}.`);
    console.warn('[bridge] web pages still have to be gobo\'s own, but any program on this network can connect');
    console.warn('[bridge] and drive the rig. Use it only on a network you trust.');
  } else {
    console.log('[bridge] accepting this computer only. Start with --lan (or GOBO_LAN=1) to let other devices on the network connect.');
  }
  for (const bad of accessArgs.invalid) {
    console.warn(`[bridge] ignoring --allow-origin ${printable(bad)}: an origin looks like https://example.com`);
  }
  if (accessArgs.extraOrigins.length > 0) {
    console.log(`[bridge] also accepting pages from ${accessArgs.extraOrigins.map((o) => printable(o)).join(', ')}`);
  }
}

// Failing to listen is unrecoverable: there is nothing for the editor to
// connect to. Print one line and exit rather than throwing a stack trace.
// Errors after the server is up are survivable and must not stop output.
function cannotListen(err: NodeJS.ErrnoException): never {
  if (err.code === 'EADDRINUSE') {
    console.error(`[bridge] port ${PORT} is already in use. Another bridge is probably running; close it, then start this one.`);
  } else {
    console.error(`[bridge] could not listen on port ${PORT}, ${err.code ?? 'error'}: ${err.message}`);
  }
  process.exit(1);
}

// ─── Keeping itself current ──────────────────────────────────────────────────
// The mechanics are in updater.ts. What is here is when: look at start and once
// a day, or as soon as the last page has gone if one was connected then, and
// swap only once nothing has been connected for a while, so an update never
// takes the network or restarts the connector under a show.

/** A little after start, so a login is not slowed by it. */
const UPDATE_FIRST_CHECK_MS = 20_000;
const UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;
/**
 * How long nothing has to be connected before a waiting update is applied. A
 * page reload drops the connection for a moment; ninety seconds is long past
 * that, and short enough that closing the tab gets it done.
 */
const UPDATE_IDLE_MS = 90_000;

let _listening: Listening | null = null;
let _pendingUpdate: { version: string; file: string } | null = null;
let _updateBusy = false;
let _idleTimer: ReturnType<typeof setTimeout> | null = null;
/** 0 until a page has connected and left: at login nobody has, and nothing needs waiting for. */
let _lastClientLeftAt = 0;

function cancelIdleUpdate(): void {
  if (_idleTimer) {
    clearTimeout(_idleTimer);
    _idleTimer = null;
  }
}

function scheduleIdleUpdate(): void {
  cancelIdleUpdate();
  if (!_pendingUpdate || wss.clients.size > 0) return;
  const waited = _lastClientLeftAt === 0 ? UPDATE_IDLE_MS : Date.now() - _lastClientLeftAt;
  _idleTimer = setTimeout(applyUpdate, Math.max(0, UPDATE_IDLE_MS - waited));
}

const _updateGate = createIdleGate({
  busy: () => wss.clients.size > 0,
  run: () => void checkForUpdate(),
  delayMs: UPDATE_FIRST_CHECK_MS,
});

async function checkForUpdate(): Promise<void> {
  if (_updateBusy || _pendingUpdate) return;
  _updateBusy = true;
  const file = downloadPathFor(process.execPath);
  try {
    const plan = planUpdate(
      await fetchLatest(`gobo-connector/${CONNECTOR_VERSION}`),
      CONNECTOR_VERSION,
      process.platform,
      process.arch,
    );
    // No update is the usual result, and is not logged.
    if (!plan.update) return;
    console.log(`[gobo] ${plan.version} is out; downloading it in the background`);
    await download(plan.asset, file);
    // Run it once before it goes anywhere near the login item. A file that
    // cannot start here, or that is not the version it was meant to be, stops
    // now rather than at the next login.
    const said = await askVersion(file);
    if (said !== plan.version) throw new Error(`the new file says it is ${said || 'nothing'}, not ${plan.version}`);
    _pendingUpdate = { version: plan.version, file };
    console.log(`[gobo] ${plan.version} is downloaded and checked. It takes over once nothing is connected.`);
    scheduleIdleUpdate();
  } catch (err) {
    rmSync(file, { force: true });
    const code = (err as NodeJS.ErrnoException).code;
    console.warn(code === 'EACCES' || code === 'EPERM'
      ? `[gobo] a newer connector is out, but ${dirname(process.execPath)} is not writable, so it cannot update itself. Download it from the releases page.`
      : `[gobo] could not update: ${(err as Error).message}`);
  } finally {
    _updateBusy = false;
  }
}

/** The arguments this run was given, without the program itself. */
function ownArgs(): string[] {
  // A single executable repeats its own path where a script's path would be,
  // so where the arguments start depends on which this is.
  const second = process.argv[1];
  return second !== undefined && resolve(second) === process.execPath ? process.argv.slice(2) : process.argv.slice(1);
}

function applyUpdate(): void {
  _idleTimer = null;
  const pending = _pendingUpdate;
  if (!pending || wss.clients.size > 0) return;
  _pendingUpdate = null;
  try {
    swapInPlace(process.execPath, pending.file);
  } catch (err) {
    rmSync(pending.file, { force: true });
    console.warn(`[gobo] could not put ${pending.version} in place: ${(err as Error).message}`);
    return;
  }
  // Someone watching this in a terminal keeps this run. The file is already the
  // new one, so the next start is the new version.
  if (process.stdout.isTTY) {
    console.log(`[gobo] ${pending.version} is installed, and takes over the next time you start this.`);
    return;
  }
  console.log(`[gobo] restarting as ${pending.version}`);

  // Under systemd a clean exit stops the service; a failing one is what
  // Restart=on-failure acts on, and it starts the file now at that path. A
  // program started from a desktop terminal can inherit the first variable, so
  // the second, where systemd is new enough to set it, has to name this one.
  const unitPid = process.env.SYSTEMD_EXEC_PID;
  if (process.env.INVOCATION_ID && (unitPid === undefined || Number(unitPid) === process.pid)) {
    const leave = (): never => process.exit(75);
    void (_listening?.close() ?? Promise.resolve()).then(leave, leave);
    setTimeout(leave, 3000).unref();
    return;
  }

  // The new version is started before this one lets go of the port, so if the
  // system will not start it at all, this one carries on. That is as far as it
  // goes: a new version that starts and then stops by itself leaves no
  // connector running until the next login, which is why the download was run
  // once with --version before it was put in place. The new one is
  // told it follows an update, which makes it wait for the port, and never
  // open a browser or add a login item on the way. Its own session, so launchd
  // and a closing terminal leave it alone.
  const args = ownArgs().filter((a) => a !== '--after-update');
  for (const flag of ['--no-open', '--no-install']) if (!args.includes(flag)) args.push(flag);
  args.push('--after-update');
  let child;
  try {
    child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true });
  } catch (err) {
    console.warn(`[gobo] could not start ${pending.version}, carrying on as ${CONNECTOR_VERSION}: ${(err as Error).message}`);
    return;
  }
  child.once('error', (err) => {
    console.warn(`[gobo] could not start ${pending.version}, carrying on as ${CONNECTOR_VERSION}: ${err.message}`);
  });
  child.once('spawn', () => {
    child.unref();
    let gone = false;
    const leave = (): void => {
      if (gone) return;
      gone = true;
      process.exit(0);
    };
    void (_listening?.close() ?? Promise.resolve()).then(leave, leave);
    setTimeout(leave, 3000).unref();
  });
}

/**
 * Bind the port, waiting for it after an update: the version that started this
 * one is still letting go of it for a moment.
 */
async function listenForUs(): Promise<Listening> {
  const tries = process.argv.includes('--after-update') ? 20 : 1;
  for (let i = 1; ; i++) {
    try {
      return await listenAll({
        port: PORT,
        addresses: bindAddresses(accessArgs.lan),
        policy: accessPolicy,
        wss,
        onRequest: handleHttp,
        onRefused: logRefusal,
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE' || i >= tries) throw err;
      await new Promise((wait) => setTimeout(wait, 500));
    }
  }
}

listenForUs().then((listening) => {
  _listening = listening;
  const { servers, bound } = listening;
  for (const server of servers) {
    server.on('error', (err: NodeJS.ErrnoException) => {
      console.error(`[bridge] HTTP server error ${err.code ?? 'error'}: ${err.message}`);
    });
  }
  console.log(`[bridge] WebSocket server on ws://localhost:${PORT}`);
  describeAccess(bound);
  console.log(`[bridge] output: ${describeTarget(_target)}`);
  checkTarget();

  // First run of a downloaded connector sets itself up, so this is the only
  // time the user has to do anything. Later runs only make sure the login item
  // still points here, because the file may have been moved or downloaded
  // again. --no-install skips it, and the login item itself passes that flag so
  // it never re-registers.
  if (
    PACKAGED &&
    !process.argv.includes('--no-install') &&
    !UNDER_PACKAGE_MANAGER
  ) {
    installLoginItem();
  } else if (PACKAGED && UNDER_PACKAGE_MANAGER && !process.argv.includes('--no-install')) {
    console.log('[gobo] installed by a package manager, so no login item was added.');
    console.log('[gobo] start it at login with: brew services start gobo-connector');
  }

  if (UI_DIR) {
    const url = `http://localhost:${PORT}`;
    console.log(`[bridge] serving the app from ${UI_DIR}`);
    console.log(`[bridge] open ${url}`);
    if (process.argv.includes('--open')) openBrowser(url);
  } else if (PACKAGED || VIA_NPM) {
    // No local copy of the app is bundled, so send them to the hosted one.
    console.log('[gobo] connector running. Open the app and press ctrl+enter:');
    console.log(`[gobo] ${HOSTED_APP}`);
    if (!process.argv.includes('--no-open')) openBrowser(HOSTED_APP);
  }

  if (process.argv.includes('--after-update')) console.log(`[gobo] updated to ${CONNECTOR_VERSION}`);
  if (AUTO_UPDATE) {
    setTimeout(() => _updateGate.request(), UPDATE_FIRST_CHECK_MS).unref();
    setInterval(() => _updateGate.request(), UPDATE_EVERY_MS).unref();
  }
}, cannotListen);

// ─── Stopping ────────────────────────────────────────────────────────────────

/**
 * Darken the rig and let go of everything, within half a second. The process is
 * left running, for whoever called to end. The desktop app calls this as it
 * quits; run on its own, the connector calls it when it is told to stop.
 */
export const shutdown: () => Promise<void> = createShutdown({
  stopInput: () => {
    _stopping = true;
    for (const timer of _timers) clearInterval(timer);
    cancelIdleUpdate();
    // The ports first, so a page that is cut off cannot come straight back.
    void _listening?.close();
    for (const ws of wss.clients) ws.close(1001, 'the connector is stopping');
  },
  darken: () => {
    const darkened = _router.blackoutAll();
    if (darkened.length > 0) console.log(`[bridge] stopping: blacking out universe ${darkened.join(', ')}`);
  },
  repeating: () => _router.pending() > 0,
  farewell: () => { _output.leave(_target); },
  flushed: () => _output.flushed(),
});

/**
 * Hear when the rig goes from dark to lit and back, for the desktop app, which
 * keeps the computer awake while it is lit.
 */
export function onDriving(listener: (driving: boolean) => void): void {
  _drivingListeners.add(listener);
}

ignoreLostOutput([process.stdout, process.stderr]);

// Inside the desktop app the process is Electron's, and it decides how a signal
// ends it. It calls shutdown() on the way.
if (process.versions.electron === undefined) {
  stopOnSignals(process, shutdown, (code) => process.exit(code));
}

/** Open the default browser. Best effort: a failure here is not worth exiting
 *  over, since the URL has already been printed. */
function openBrowser(url: string): void {
  const cmd = process.platform === 'win32' ? 'cmd'
    : process.platform === 'darwin' ? 'open'
    : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch (err) {
    console.warn(`[bridge] could not open a browser: ${(err as Error).message}`);
  }
}
