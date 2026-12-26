/**
 * Which output the connector uses, and what counts as a usable setting.
 *
 * Both ways in, bridge.config.json and the page's config messages, go through
 * here, so a value the socket would refuse never reaches it. No sockets and no
 * file reads, so all of it can be tested.
 */

import { isIPv4 } from 'net';

import { ARTNET_DEFAULT_HOST, ARTNET_PORT } from './artnet.js';
import {
  SACN_DEFAULT_BASE, SACN_DEFAULT_PRIORITY, SACN_PORT, SACN_PRIORITY_MAX, SACN_UNIVERSE_MAX,
  SACN_UNIVERSE_MIN, isSacnUniverse,
} from './sacn.js';

/** The output modes the connector implements. */
export const OUTPUT_MODES = ['artnet', 'sacn', 'osc', 'mock'] as const;

export type OutputMode = (typeof OUTPUT_MODES)[number];

export interface BridgeConfig {
  mode: OutputMode;
  artnet?: { host: string; port?: number };
  sacn?: { universe?: number; priority?: number; network?: string };
  osc?: { host: string; port?: number };
  mock?: { logIntervalFrames?: number };
}

/**
 * Where frames go, worked out from a config once and never changed after.
 *
 * The repeats of a blackout hold on to the target they were meant for, so
 * changing the output in the meantime cannot send them to the new one.
 */
export type Target =
  | { mode: 'artnet'; host: string; port: number }
  /** `network` is any address on the network to send on, or absent for the one
   *  the system picks. */
  | { mode: 'sacn'; base: number; priority: number; network?: string }
  | { mode: 'osc'; host: string; port: number }
  | { mode: 'mock' };

const OSC_DEFAULT_HOST = '127.0.0.1';
const OSC_DEFAULT_PORT = 9000;

/**
 * A mode is checked before it is used, so an invalid value cannot reach the
 * sender. There is no fallback branch: a fallback to mock would turn a typo
 * like "artnett" into mock output while nothing reached the rig.
 */
export function isOutputMode(value: unknown): value is OutputMode {
  return typeof value === 'string' && (OUTPUT_MODES as readonly string[]).includes(value);
}

export function unknownModeMessage(value: unknown): string {
  return `unknown output mode ${JSON.stringify(value)}; valid modes are ${OUTPUT_MODES.join(', ')}`;
}

/** A setting that cannot be used, in one line that says what to write. */
class BadSetting extends Error {}

/** A number, or a string that spells one. Null and undefined mean "not given". */
function numeric(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number') return value;
  return typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
}

function readHost(call: string, value: unknown, fallback: string): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  throw new BadSetting(
    `${call} needs an address, not ${JSON.stringify(value)}: write the receiver's IP, as in ${call.slice(0, -1)}'2.0.0.100')`,
  );
}

/** The network sACN goes out on, named by any address on it. */
function readNetwork(value: unknown): string {
  if (typeof value === 'string' && isIPv4(value.trim())) return value.trim();
  throw new BadSetting(
    `sacn() needs an address on the lighting network, not ${JSON.stringify(value)}: `
    + "write this computer's address there, as in sacn(1, 100, '2.0.0.10')",
  );
}

function readPort(call: string, value: unknown, fallback: number, usual: number): number {
  const port = numeric(value);
  if (port === undefined) return fallback;
  if (Number.isInteger(port) && port >= 1 && port <= 65535) return port;
  throw new BadSetting(
    `${call} port ${JSON.stringify(value)} is not a whole number from 1 to 65535: leave it out to use ${usual}`,
  );
}

type Section = Record<string, unknown>;

function section(value: unknown): Section | null {
  return typeof value === 'object' && value !== null ? value as Section : null;
}

export interface ConfigChange {
  /** The config to use from now on. The one passed in when `refused` is set. */
  config: BridgeConfig;
  /** Why nothing changed, or null when the change was taken. */
  refused: string | null;
  /** A value that was replaced with a usable one, or null. */
  warning: string | null;
}

/**
 * Apply a config message, or a config file, to `current`.
 *
 * A mode, host or port that cannot be used refuses the whole message and keeps
 * the current output: a typo must not take away an output that works. An
 * unusable priority only costs the priority, because the rest of the message
 * still says where the light should go.
 */
export function applyConfig(
  current: BridgeConfig,
  msg: Record<string, unknown>,
  artnetFallbackHost = '127.0.0.1',
): ConfigChange {
  if (!isOutputMode(msg.mode)) {
    return { config: current, refused: unknownModeMessage(msg.mode), warning: null };
  }
  const next: BridgeConfig = { ...current, mode: msg.mode };
  let warning: string | null = null;

  try {
    const a = section(msg.artnet);
    if (a) {
      next.artnet = {
        host: readHost('artnet()', a.host, current.artnet?.host ?? artnetFallbackHost),
        port: readPort('artnet()', a.port, current.artnet?.port ?? ARTNET_PORT, ARTNET_PORT),
      };
    }

    const s = section(msg.sacn);
    if (s) {
      const usual = current.sacn?.priority ?? SACN_DEFAULT_PRIORITY;
      let priority = numeric(s.priority) ?? usual;
      if (!Number.isInteger(priority) || priority < 0 || priority > SACN_PRIORITY_MAX) {
        warning = `sacn() priority ${JSON.stringify(s.priority)} is not a whole number from 0 to `
          + `${SACN_PRIORITY_MAX}: using ${usual} instead`;
        priority = usual;
      }
      // Not carried over from before: a line that names no network means the
      // one the system picks.
      const network = s.network === undefined || s.network === null
        ? undefined
        : readNetwork(s.network);
      next.sacn = {
        universe: numeric(s.universe) ?? current.sacn?.universe ?? SACN_DEFAULT_BASE,
        priority,
        ...(network === undefined ? {} : { network }),
      };
    }

    const o = section(msg.osc);
    if (o) {
      next.osc = {
        host: readHost('osc()', o.host, current.osc?.host ?? OSC_DEFAULT_HOST),
        port: readPort('osc()', o.port, current.osc?.port ?? OSC_DEFAULT_PORT, OSC_DEFAULT_PORT),
      };
    }
  } catch (err) {
    if (err instanceof BadSetting) return { config: current, refused: err.message, warning: null };
    throw err;
  }
  return { config: next, refused: null, warning };
}

/** A config file: the same rules, starting from nothing. */
export function readConfigFile(file: Record<string, unknown>): ConfigChange {
  const change = applyConfig({ mode: 'mock' }, file, ARTNET_DEFAULT_HOST);
  const mock = section(file.mock);
  if (mock) change.config = { ...change.config, mock: mock as BridgeConfig['mock'] };
  return change;
}

/**
 * What is wrong with the configured sACN base, or null.
 *
 * Scene code can call sacn(0). The argument defaults to 1, but nothing stops a
 * 0, and E1.31 reserves universe 0. An unchecked base produces packets no
 * conformant receiver accepts, which looks like a dead rig, so targetOf() falls
 * back to the default and this is what to say about it.
 */
export function sacnBaseProblem(config: BridgeConfig): string | null {
  const base = config.sacn?.universe;
  if (config.mode !== 'sacn' || base === undefined || isSacnUniverse(base)) return null;
  return `sACN base universe ${JSON.stringify(base)} is not a whole number in the legal E1.31 range `
    + `${SACN_UNIVERSE_MIN}-${SACN_UNIVERSE_MAX}: using ${SACN_DEFAULT_BASE} instead. `
    + 'Correct the sacn(<base>) call or bridge.config.json';
}

export function targetOf(config: BridgeConfig): Target {
  switch (config.mode) {
    case 'artnet':
      return { mode: 'artnet', host: config.artnet?.host ?? ARTNET_DEFAULT_HOST, port: config.artnet?.port ?? ARTNET_PORT };
    case 'sacn': {
      const base = config.sacn?.universe;
      return {
        mode: 'sacn',
        base: isSacnUniverse(base) ? base : SACN_DEFAULT_BASE,
        priority: config.sacn?.priority ?? SACN_DEFAULT_PRIORITY,
        ...(config.sacn?.network === undefined ? {} : { network: config.sacn.network }),
      };
    }
    case 'osc':
      return { mode: 'osc', host: config.osc?.host ?? OSC_DEFAULT_HOST, port: config.osc?.port ?? OSC_DEFAULT_PORT };
    case 'mock':
      return { mode: 'mock' };
  }
}

/**
 * One line describing where frames are going. The startup banner, the runtime
 * config log and the status message all use this, and it reads the same target
 * the sender does, so none of them can drift from what is on the wire.
 */
export function describeTarget(target: Target): string {
  switch (target.mode) {
    case 'artnet':
      return `artnet → ${target.host}:${target.port}`;
    case 'sacn':
      return `sacn → multicast :${SACN_PORT}${target.network === undefined ? '' : ` on the network of ${target.network}`}, priority ${target.priority} `
        + `(scene uni 0 → sACN uni ${target.base}; every other scene uni goes out unchanged, 1 → 1, 7 → 7)`;
    case 'osc':
      return `osc → ${target.host}:${target.port}`;
    case 'mock':
      return 'mock → console only, nothing leaves this machine';
  }
}

/** Whether `host` may be more than one receiver, or cannot be told to be one. */
function mayBeMany(host: string, broadcasts: readonly string[]): boolean {
  return !/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.endsWith('.255') || broadcasts.includes(host);
}

/**
 * Whether one box could be listening to both targets.
 *
 * Asked when the output changes. The dark frames for the old target are sent
 * again after 55 and 120 ms, and a node that hears both would blink the new
 * look with them: going from a broadcast address to one node on it is the
 * common case, and sACN is multicast, so any node might hear it.
 *
 * `broadcasts` are this computer's own broadcast addresses, which do not all
 * end in .255.
 */
export function mayShareReceiver(a: Target, b: Target, broadcasts: readonly string[] = []): boolean {
  if (a.mode === 'mock' || b.mode === 'mock') return false;
  if (a.mode === 'osc' || b.mode === 'osc') {
    return a.mode === 'osc' && b.mode === 'osc' && a.port === b.port
      && (mayBeMany(a.host, broadcasts) || mayBeMany(b.host, broadcasts));
  }
  // The same receivers may be on both networks, or both names be one network.
  if (a.mode === 'sacn' && b.mode === 'sacn') return a.network !== b.network;
  if (a.mode === 'sacn' || b.mode === 'sacn') return true;
  return a.port === b.port && (mayBeMany(a.host, broadcasts) || mayBeMany(b.host, broadcasts));
}
