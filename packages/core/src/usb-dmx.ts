/**
 * USB DMX output, straight from the browser over WebSerial.
 *
 * The only way for a web page to drive fixtures with nothing installed. A
 * browser cannot open a UDP socket, so Art-Net needs a native helper, but it
 * can open a serial port, and a USB DMX interface is a serial device.
 *
 * Targets the Enttec DMX USB Pro protocol, which most interfaces speak or
 * emulate. The Pro has a microcontroller that generates the DMX break and
 * mark-after-break itself, so the browser only has to hand it a frame. Raw
 * FTDI dongles (Open DMX USB and the cheap clones) expect the host to bit-bang
 * that timing, which a browser cannot do reliably, so they are not supported.
 *
 * Frame format, from the Enttec Pro API:
 *
 *   0x7E  start of message
 *   0x06  label 6, "output only send DMX packet"
 *   len   payload length, low byte then high byte
 *   0x00  DMX start code
 *   ...   up to 512 channel bytes
 *   0xE7  end of message
 *
 * The browser requires a secure context (https or localhost) and a user
 * gesture to choose the port.
 */

import { darkFrame } from './dmx.js';

const ENTTEC_START = 0x7e;
const ENTTEC_END = 0xe7;
const LABEL_SEND_DMX = 6;
const DMX_START_CODE = 0x00;
const BAUD = 115200;
/**
 * Room for two whole frames on their way out. A browser's own is 255 bytes,
 * less than half of one, so a page that closed straight after sending its last
 * frame took the rest of it along, and the box went on with the frame before.
 */
const BUFFER_BYTES = 2 * (512 + 6);

/** Minimal shape of the WebSerial API, so this file builds without DOM serial types. */
interface SerialPortLike {
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  readonly writable: WritableStream<Uint8Array> | null;
}
interface SerialLike {
  requestPort(options?: unknown): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
  /** Fires 'connect' and 'disconnect' with the port as the event's target. */
  addEventListener?(type: 'connect' | 'disconnect', fn: (e: { target: unknown }) => void): void;
}

function serialApi(): SerialLike | null {
  const nav = globalThis.navigator as unknown as { serial?: SerialLike } | undefined;
  return nav?.serial ?? null;
}

/**
 * Which universe goes out the interface, when the scene chose one.
 *
 * A DMX line carries one universe, so something has to choose it. Every call,
 * `fixture()`, `ch()`, `dim()` and `rgb()` alike, writes universe 0 unless it
 * names another. A fixed 0 would still send zeros for a scene that puts
 * everything on uni(1), while the on-screen strip (which follows the lowest
 * active universe) animated normally.
 *
 * null means "whichever universe the scene is driving", resolved by the
 * caller, so a scene that never mentions a universe still works.
 */
let _universe: number | null = null;

export function setUsbUniverse(universe: number | null): void {
  _universe = universe;
}

export function getUsbUniverse(): number | null {
  return _universe;
}

/** Whether this browser exposes WebSerial at all. Chrome and Edge do; Firefox and Safari do not. */
export function isUsbDmxSupported(): boolean {
  return serialApi() !== null;
}

let _port: SerialPortLike | null = null;
let _writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
let _connected = false;
// A Set, for the same reason as the bridge listener: more than one part of the
// UI reacts to the interface appearing or going away.
const _onStatusChange = new Set<(connected: boolean) => void>();
// One frame in flight at a time. A DMX frame takes about 23ms on the wire at
// 40Hz, so without this a slow port would queue frames faster than it drains
// and the rig would fall further behind every second.
let _writing = false;
let _dropped = 0;
/** The newest frame that arrived while a write was in flight, or null. */
let _pending: Uint8Array | null = null;
/** The last frame meant for the interface, sent again when it is plugged back in. */
let _last: Uint8Array | null = null;
/** What goes out before the port is closed: the last frame, dark, with the
 *  heads left where they point. */
let _dark: () => Uint8Array = () => new Uint8Array(512);
/** See isUsbLost(). */
let _lost = false;
/** False once the operator disconnects, so plugging in does not undo that. */
let _wanted = true;
/** The port being shut. Opening one waits for it, since it can be the same port. */
let _closing: Promise<void> = Promise.resolve();

/** Longest wait for each step of closing a port. */
const CLOSE_STEP_MS = 300;
const REOPEN_RETRY_MS = 1000;

export function onUsbStatusChange(fn: (connected: boolean) => void): void {
  _onStatusChange.add(fn);
}

export function isUsbConnected(): boolean {
  return _connected;
}

/** Frames dropped because the interface could not keep up. */
export function getUsbDroppedFrames(): number {
  return _dropped;
}

/**
 * Whether the interface went away without anybody asking for that.
 *
 * True from the unplug until it is back, or until the operator connects or
 * disconnects one by hand.
 */
export function isUsbLost(): boolean {
  return _lost;
}

/**
 * Ask the user to choose a USB DMX interface, then open it.
 *
 * Must be called from a user gesture: browsers refuse requestPort() otherwise,
 * so only the UI calls this, from a button.
 */
export async function connectUsbDmx(): Promise<void> {
  const serial = serialApi();
  if (!serial) {
    throw new Error('This browser has no WebSerial. Chrome or Edge support it; Firefox and Safari do not.');
  }
  // Chosen before the old one is let go, so closing the chooser changes nothing.
  const port = await serial.requestPort();
  await disconnectUsbDmx();
  if (!await openPort(port)) throw new Error('The serial port opened but is not writable.');
}

/**
 * Reopen a port the user has already granted, with no prompt.
 *
 * `preferred` is the one that has just been plugged in. Without it the first
 * granted port is used, which can be the wrong one of two.
 */
export async function reconnectUsbDmx(preferred?: unknown): Promise<boolean> {
  const serial = serialApi();
  if (!serial) return false;
  await _closing;
  if (_connected) return true;
  try {
    const ports = await serial.getPorts();
    const port = ports.find((p) => p === preferred) ?? ports[0];
    return port ? await openPort(port) : false;
  } catch {
    return false;
  }
}

async function openPort(port: SerialPortLike): Promise<boolean> {
  await port.open({ baudRate: BAUD, bufferSize: BUFFER_BYTES });
  if (!port.writable) return false;
  const wasLost = _lost;
  _port = port;
  _writer = port.writable.getWriter();
  _connected = true;
  _lost = false;
  _wanted = true;
  _dropped = 0;
  // A box that has been unplugged comes back dark. A running scene sends its
  // next frame in a moment; a rig stopped on a held look would stay dark, and
  // one blacked out during the outage has to be told.
  // Any other box may be holding the last look of a page that crashed, which
  // had no time to darken it. Nothing has been sent from here yet, so dark is
  // what it should be showing.
  writeFrame(wasLost && _last ? _last : buildEnttecFrame(new Uint8Array(512)));
  for (const fn of _onStatusChange) fn(true);
  return true;
}

/**
 * Follow the interface being unplugged and plugged back in.
 *
 * The browser reports both for a port the page has been granted, so plugging
 * the box back in restores output with no click. An interface that was
 * disconnected from the panel stays disconnected.
 */
export function watchUsbPorts(): void {
  const serial = serialApi();
  serial?.addEventListener?.('disconnect', (e) => {
    if (_port !== null && e.target === _port) void closePort(true);
  });
  serial?.addEventListener?.('connect', (e) => {
    if (_connected || !_wanted) return;
    void reconnectUsbDmx(e.target).then((ok) => {
      // The system can still be setting the device up when the event arrives.
      if (!ok) setTimeout(() => { if (_wanted) void reconnectUsbDmx(e.target); }, REOPEN_RETRY_MS);
    });
  });
}

/**
 * Let go of the interface on purpose.
 *
 * It is sent a dark frame first. An Enttec Pro goes on transmitting the last
 * frame it was given, so closing the port on a lit one would leave the rig lit
 * with nothing connected that could change it.
 */
export async function disconnectUsbDmx(): Promise<void> {
  _wanted = false;
  _lost = false;
  _last = null;
  await closePort(false);
}

/** `lost` when the interface has already gone, so there is nothing to darken. */
async function closePort(lost: boolean): Promise<void> {
  const port = _port;
  const writer = _writer;
  // Cleared before anything is awaited. A write that was outstanding when the
  // interface went away may never settle, and waiting on it here would leave
  // the page reading connected and refusing every later frame.
  _port = null;
  _writer = null;
  _writing = false;
  _pending = null;
  if (_connected) {
    _connected = false;
    _lost = lost;
    _wanted = lost;
    for (const fn of _onStatusChange) fn(false);
  }
  if (port || writer) _closing = shutPort(port, writer, lost, _dark());
  await _closing;
}

async function shutPort(
  port: SerialPortLike | null,
  writer: WritableStreamDefaultWriter<Uint8Array> | null,
  lost: boolean,
  dark: Uint8Array,
): Promise<void> {
  if (writer) {
    if (!lost) await settled(() => writer.write(buildEnttecFrame(dark)));
    await settled(() => writer.close());
    try { writer.releaseLock(); } catch { /* already released */ }
  }
  if (port) await settled(() => port.close());
}

/** Wait for a step of closing the port, but not for ever, and whatever it does. */
async function settled(step: () => Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<void>((resolve) => { timer = setTimeout(resolve, CLOSE_STEP_MS); });
  try {
    await Promise.race([step(), giveUp]);
  } catch {
    // Already closed, or the device is gone.
  } finally {
    clearTimeout(timer);
  }
}

/** Build one Enttec Pro "send DMX" message for a 512-channel universe. */
export function buildEnttecFrame(channels: Uint8Array): Uint8Array {
  // Payload is the start code plus the channel data.
  const payloadLength = channels.length + 1;
  const frame = new Uint8Array(payloadLength + 5);
  frame[0] = ENTTEC_START;
  frame[1] = LABEL_SEND_DMX;
  frame[2] = payloadLength & 0xff;
  frame[3] = (payloadLength >> 8) & 0xff;
  frame[4] = DMX_START_CODE;
  frame.set(channels, 5);
  frame[frame.length - 1] = ENTTEC_END;
  return frame;
}

/**
 * Send one universe to the interface.
 *
 * A USB DMX interface carries a single universe, so only the primary one is
 * sent. Anything on another universe is a network output's job.
 *
 * `aim` holds the channels that point a light, which stay as they are when the
 * interface is let go.
 */
export function sendUsbDmx(channels: Uint8Array, aim: readonly number[] = []): void {
  if (!_lost && (!_connected || !_writer)) return;
  // Built now because the argument is the live universe buffer and keeps
  // changing. buildEnttecFrame copies, so this is a snapshot of what the caller
  // meant to send.
  const frame = buildEnttecFrame(channels);
  _last = frame;
  // The levels start after the five bytes of header. Worked out only if the
  // port is closed, since this runs for every frame.
  _dark = () => Uint8Array.from(darkFrame(frame.subarray(5, -1), aim));
  if (!_connected) return;
  if (_writing) {
    // Held for sending after the current write. DMX is state, so only the
    // newest frame matters, but it must go out. Losing an ordinary frame is
    // corrected by the next tick 25 ms later; losing the last one is not:
    // .off() sends a single blackout and then the scheduler stops, so if that
    // frame were dropped behind a write in flight, the interface would keep
    // repeating the last lit frame while the status bar read stopped.
    // packages/bridge/src/frames.ts guards the connector against the same
    // case.
    if (_pending) _dropped++;
    _pending = frame;
    return;
  }
  writeFrame(frame);
}

/** Write one built frame, then whatever arrived while it was in flight. */
function writeFrame(frame: Uint8Array): void {
  const writer = _writer;
  if (!writer) return;
  _writing = true;
  writer.write(frame)
    .catch(() => {
      // The interface was unplugged, or the port errored. Drop the connection
      // so later ticks do not throw.
      if (_writer === writer) void closePort(true);
    })
    .finally(() => {
      // A write left over from a port that has since been closed says nothing
      // about the one open now.
      if (_writer !== writer) return;
      _writing = false;
      const next = _pending;
      _pending = null;
      if (next) writeFrame(next);
    });
}
