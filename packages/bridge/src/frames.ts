/**
 * What to put on the wire, when to say it twice, and on whose behalf.
 *
 * Separated from index.ts because index.ts starts listening sockets the moment
 * it is imported, which makes the one path that has to be right impossible to
 * test. This module holds no sockets and no config: it is handed a `send` and
 * a target, and decides what to hand back.
 *
 * Going dark is the only frame in a show that cannot afford to be dropped. Art-Net, sACN and OSC all ride on UDP, which does not
 * retransmit, and a DMX receiver holds its last value indefinitely. Every
 * other frame is corrected by the next one 30 milliseconds later; after a
 * blackout both ends consider the universe idle and nothing further is sent,
 * so one lost packet leaves the rig lit with no correction coming.
 *
 * It also remembers which page lit which universe, so a page that goes away
 * takes its light with it even while another page is still connected.
 *
 * Two pages on one universe would flicker between their looks, so the one that
 * ran a scene last has it. The other is told, and has it back when its own
 * scene is run again or the first page goes. A page from before took() existed
 * never says when it ran, and gives way to one that does.
 *
 * Dark means no light, not all zeros. The page names the channels that aim a
 * moving head, and those keep their value, because zeros there would swing the
 * head to the end of its travel.
 */

/** Milliseconds after the first blackout frame to send it again. */
export const BLACKOUT_REPEATS_MS = [55, 120];

/**
 * How long a universe may go without a packet before its last frame is sent
 * again. E1.31 asks for one every 800 to 1000 ms while nothing changes, and a
 * receiver gives a source up after 2.5 s of silence.
 */
export const KEEP_ALIVE_MS = 800;

/**
 * How long a dark universe is kept alive after it went dark. Limited, because
 * a source that never lets go of a dark universe keeps a lower-priority backup
 * desk from taking it over.
 */
export const DARK_KEEP_ALIVE_MS = 30_000;

export interface FrameRouterOpts<T> {
  /**
   * Put one frame on the wire, to `target`. `previous` is what the receiver was
   * last told, for a protocol that only sends what changed. Every repeat of a
   * blackout gets the same one, so the repeats say as much as the first did.
   */
  send: (universe: number, channels: readonly number[], target: T, previous?: readonly number[]) => void;
  /** Where frames go until retarget() is called. */
  target?: T;
  /** What a universe is called on the wire. Two that share a name are one. */
  address?: (target: T, universe: number) => string;
  /** Whether one receiver might hear both targets. See retarget(). */
  mayShare?: (a: T, b: T) => boolean;
  /**
   * Say goodbye to a target that is being left. `stillUsed` holds the addresses
   * the new target goes on using. Returns true when the target needs no
   * repeated dark frames after it.
   */
  leave?: (old: T, stillUsed: ReadonlySet<string>) => boolean;
  /** Whether a silent universe should be sent again on `target`. Default no. */
  keepsAlive?: (target: T, lit: boolean) => boolean;
  /** Called when the first universe lights, and when the last one goes dark. */
  onDriving?: (driving: boolean) => void;
  /** Called when what heldFrom() answers for this client has changed. */
  onHeld?: (client: unknown) => void;
  /** Injected so tests do not wait in real time. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  now?: () => number;
}

export interface FrameRouter<T> {
  /** Route one universe of a frame that arrived from `client`. `aim` holds the
   *  1-based channels that point a light. */
  handle(universe: number, channels: readonly number[], client?: unknown, aim?: readonly number[]): void;
  /**
   * Darken a universe with the repeats whether or not it is thought to be lit.
   * For a stop that says it is one: the operator pressing it again means the
   * first one did not work. `channels` is the dark frame the page sent, with
   * its heads left where they point.
   */
  blackout(universe: number, client?: unknown, channels?: readonly number[]): void;
  /**
   * `client` has run a scene, `ago` milliseconds ago, so its light comes ahead
   * of every page that ran one before that. `page` is the same for a page that
   * comes back on a new connection, so it is not kept out by its old one.
   */
  took(client: unknown, ago?: number, page?: string): void;
  /** The universes `client` is lighting and another page has. */
  heldFrom(client: unknown): number[];
  /**
   * A page has gone. Darkens the universes that nobody else is driving, and
   * returns them.
   */
  clientGone(client: unknown): number[];
  /** Darken every lit universe, whoever lit it, and return them. */
  blackoutAll(): number[];
  /**
   * Send to `next` from now on. Returns the universes darkened on the old
   * target, which is none when both put them in the same place.
   */
  retarget(next: T): number[];
  /** Send again whatever has gone quiet. Call it a few times a second. */
  keepAlive(): void;
  /** Universes that have carried light since they were last darkened. */
  live(): number[];
  /** Blackouts whose repeats have not all gone out. */
  pending(): number;
  /** Drop pending repeats, for shutdown. */
  dispose(): void;
}

/** What a client last asked for on a universe. */
interface Look {
  channels: readonly number[];
  aim: readonly number[];
}

interface UniverseState {
  lit: boolean;
  /** The last frame put on the wire. */
  frame: readonly number[];
  /** The last frame with light in it that the current target was sent. */
  lastLit: readonly number[] | undefined;
  /** The channels of `frame` that a blackout leaves as they are. */
  aim: readonly number[];
  /** Each client that is lighting this universe, with its latest frame. */
  drivers: Map<unknown, Look>;
  /** The driver `frame` came from. */
  source: unknown;
  /** Every connected client that has used this universe, lit or not. */
  users: Set<unknown>;
  /** Whose turn it is: the client whose light or stop went out last. */
  holder: unknown;
  /** When that client ran its scene. Nobody who ran one earlier is let in. */
  turn: number;
  /** The holder pressed stop, and it stays dark until somebody runs a scene. */
  stopped: boolean;
  /** Clients with light for this universe that is not going out. */
  waiting: Set<unknown>;
  sentAt: number;
  darkSince: number;
}

interface Pending<T> {
  target: T;
  universe: number;
  handles: Set<unknown>;
}

const DARK: readonly number[] = new Array<number>(512).fill(0);
const NONE: readonly number[] = [];

/** The universe's last frame with the light taken out of it. */
function darkened({ frame, aim }: UniverseState): readonly number[] {
  if (aim.length === 0) return DARK;
  const dark = [...DARK];
  for (const channel of aim) dark[channel - 1] = frame[channel - 1] ?? 0;
  return dark;
}

export function createFrameRouter<T = undefined>(opts: FrameRouterOpts<T>): FrameRouter<T> {
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const now = opts.now ?? Date.now;
  const address = opts.address ?? ((_target, universe) => String(universe));

  let target = opts.target as T;
  let driving = false;
  /** Every universe that has passed through. Nothing else knows which are in
   *  play: the bridge holds no scene, only what has been sent to it. */
  const universes = new Map<number, UniverseState>();
  /** When each client last ran a scene. One that never said is not in here. */
  const turns = new Map<unknown, number>();
  const pages = new Map<unknown, string>();
  let lastTurn = 0;
  /** Blackouts still repeating. Each keeps the target it was meant for, so an
   *  output that changes in between cannot receive the tail of one. */
  let repeating: Pending<T>[] = [];

  function stateOf(universe: number): UniverseState {
    let st = universes.get(universe);
    if (!st) {
      st = {
        lit: false, frame: DARK, aim: NONE, lastLit: undefined, drivers: new Map(), source: undefined,
        users: new Set(), holder: undefined, turn: 0, stopped: false, waiting: new Set(), sentAt: 0, darkSince: 0,
      };
      universes.set(universe, st);
    }
    return st;
  }

  function setTurn(client: unknown, ago: number): number {
    // Never the same number twice, or two pages would both be the last.
    const turn = ago > 0 ? now() - ago : Math.max(now(), lastTurn + 1);
    lastTurn = Math.max(lastTurn, turn);
    turns.set(client, turn);
    return turn;
  }

  /** Whether what `client` sends to this universe goes out. */
  function has(st: UniverseState, client: unknown): boolean {
    if (st.holder === undefined || st.holder === client) return true;
    if (pages.has(client) && pages.get(client) === pages.get(st.holder)) return true;
    const turn = turns.get(client);
    // A page that cannot say it ran a scene could never get past a stop.
    return turn === undefined ? st.turn === 0 || st.stopped : turn >= st.turn;
  }

  function wait(st: UniverseState, client: unknown, waits: boolean): void {
    if (st.waiting.has(client) === waits) return;
    if (waits) st.waiting.add(client);
    else st.waiting.delete(client);
    opts.onHeld?.(client);
  }

  function put(universe: number, st: UniverseState, channels: readonly number[], previous: readonly number[] | undefined): void {
    st.frame = channels;
    st.sentAt = now();
    opts.send(universe, channels, target, previous);
  }

  /** Call off the repeats that `which` picks. */
  function cancelRepeats(which: (p: Pending<T>) => boolean): void {
    if (repeating.length === 0) return;
    repeating = repeating.filter((p) => {
      if (!which(p)) return true;
      for (const h of p.handles) clearTimer(h);
      return false;
    });
  }

  function scheduleRepeats(
    to: T, universe: number, dark: readonly number[], previous: readonly number[] | undefined,
  ): void {
    const entry: Pending<T> = { target: to, universe, handles: new Set() };
    for (const ms of BLACKOUT_REPEATS_MS) {
      const handle: unknown = setTimer(() => {
        entry.handles.delete(handle);
        if (entry.handles.size === 0) repeating = repeating.filter((p) => p !== entry);
        opts.send(universe, dark, to, previous);
      }, ms);
      entry.handles.add(handle);
    }
    repeating.push(entry);
  }

  function noteDriving(): void {
    const any = [...universes.values()].some((st) => st.lit);
    if (any === driving) return;
    driving = any;
    opts.onDriving?.(any);
  }

  function goDark(universe: number, st: UniverseState, dark = darkened(st)): void {
    const here = address(target, universe);
    cancelRepeats((p) => address(p.target, p.universe) === here);
    st.lit = false;
    st.drivers.clear();
    st.source = undefined;
    st.darkSince = now();
    if (hiddenByLight(universe)) {
      st.frame = dark;
      return;
    }
    put(universe, st, dark, st.lastLit);
    scheduleRepeats(target, universe, dark, st.lastLit);
    noteDriving();
  }

  /** Whether a lit universe goes out at the same address, as sACN's base and
   *  scene universe 0 do. Darkness sent there would black that one out. */
  function hiddenByLight(universe: number): boolean {
    const here = address(target, universe);
    for (const [other, st] of universes) {
      if (other !== universe && st.lit && address(target, other) === here) return true;
    }
    return false;
  }

  function light(universe: number, st: UniverseState, { channels, aim }: Look, client: unknown): void {
    // Light arriving calls off a blackout still repeating for this universe,
    // so a scene that comes straight back cannot be darkened by the tail of
    // its own stop.
    if (repeating.length > 0) {
      const here = address(target, universe);
      cancelRepeats((p) => address(p.target, p.universe) === here);
    }
    const previous = st.frame;
    st.lastLit = channels;
    st.aim = aim;
    st.source = client;
    put(universe, st, channels, previous);
    if (!st.lit) {
      st.lit = true;
      noteDriving();
    }
  }

  function live(): number[] {
    return [...universes].filter(([, st]) => st.lit).map(([universe]) => universe);
  }

  function blackoutAll(): number[] {
    const darkened = live();
    for (const universe of darkened) goDark(universe, stateOf(universe));
    return darkened;
  }

  return {
    handle(universe, channels, client, aim = NONE) {
      const st = stateOf(universe);
      st.users.add(client);
      const lights = channels.some((v) => v > 0);
      if (!has(st, client)) {
        // Kept, so that it is there to go back to when the other page goes.
        if (lights) st.drivers.set(client, { channels, aim });
        else st.drivers.delete(client);
        if (lights) wait(st, client, true);
        return;
      }
      wait(st, client, false);
      if (lights) {
        const look = { channels, aim };
        st.drivers.set(client, look);
        st.holder = client;
        st.turn = turns.get(client) ?? 0;
        st.stopped = false;
        light(universe, st, look, client);
        return;
      }
      // All zero, heads included, because that is what the scene says now. If
      // this universe was lit it gets the repeats. If it was already dark it is
      // an ordinary idle frame.
      if (st.lit) goDark(universe, st, DARK);
      else if (!hiddenByLight(universe)) put(universe, st, channels, st.frame);
    },

    blackout(universe, client, channels) {
      const st = stateOf(universe);
      st.users.add(client);
      // A stop is somebody's hand on the rig as much as a run is. Without a
      // turn of its own, the page it was not pressed on would light the rig
      // again a frame later.
      if (turns.has(client)) {
        st.turn = setTurn(client, 0);
        st.holder = client;
        st.stopped = true;
      }
      wait(st, client, false);
      goDark(universe, st, channels);
    },

    took(client, ago = 0, page) {
      setTurn(client, ago);
      if (page !== undefined) pages.set(client, page);
      // Its next frame says where it stands.
      for (const st of universes.values()) wait(st, client, false);
    },

    heldFrom(client) {
      return [...universes].filter(([, st]) => st.waiting.has(client)).map(([universe]) => universe);
    },

    clientGone(client) {
      const darkened: number[] = [];
      for (const [universe, st] of universes) {
        st.users.delete(client);
        st.waiting.delete(client);
        // Let go of, unless it was stopped: closing the page that stopped the
        // rig must not light it again.
        if (st.holder === client && !st.stopped) {
          st.holder = undefined;
          st.turn = 0;
        }
        if (!st.drivers.delete(client) || !st.lit) continue;
        const others = [...st.drivers].sort(([a], [b]) => (turns.get(a) ?? 0) - (turns.get(b) ?? 0));
        if (others.length === 0) {
          goDark(universe, st);
          darkened.push(universe);
        } else if (st.source === client) {
          // The last thing on the wire was the departed page's. Put back what
          // the one still here last asked for, in case it is holding a look
          // and has nothing new to send.
          const [other, look] = others[others.length - 1];
          st.holder = other;
          st.turn = turns.get(other) ?? 0;
          light(universe, st, look, other);
          wait(st, other, false);
        }
      }
      turns.delete(client);
      pages.delete(client);
      return darkened;
    },

    blackoutAll,

    retarget(next) {
      const old = target;
      const moved = [...universes].filter(([u]) => address(old, u) !== address(next, u));
      if (moved.length === 0) {
        target = next;
        return [];
      }

      // Dark on the old target first, then straight back on the new one. The
      // order matters where one box hears both.
      const litOnNext = new Set(live().map((u) => address(next, u)));
      const leaving = moved.filter(([u, st]) => st.lit && !litOnNext.has(address(old, u)));
      for (const [u, st] of leaving) opts.send(u, darkened(st), old, st.lastLit);
      const stillUsed = new Set([...universes.keys()].map((u) => address(next, u)));
      const said = opts.leave?.(old, stillUsed) ?? false;

      // Repeats already on their way to somewhere the new look can be seen
      // would blink it.
      cancelRepeats((p) => (said && address(p.target, p.universe) === address(old, p.universe))
        || stillUsed.has(address(p.target, p.universe))
        || (opts.mayShare?.(p.target, next) ?? false));
      if (!said && !(opts.mayShare?.(old, next) ?? false)) {
        for (const [u, st] of leaving) scheduleRepeats(old, u, darkened(st), st.lastLit);
      }

      target = next;
      for (const [u, st] of moved) {
        if (st.lit) {
          put(u, st, st.frame, undefined);
        } else {
          // The new target has never heard of this universe: nothing to keep
          // alive there, and nothing to take back.
          st.users.clear();
          st.lastLit = undefined;
        }
      }
      return leaving.map(([u]) => u);
    },

    keepAlive() {
      const t = now();
      for (const [universe, st] of universes) {
        if (t - st.sentAt < KEEP_ALIVE_MS) continue;
        if (!st.lit && (st.users.size === 0 || t - st.darkSince > DARK_KEEP_ALIVE_MS)) continue;
        if (!st.lit && hiddenByLight(universe)) continue;
        if (opts.keepsAlive?.(target, st.lit)) put(universe, st, st.frame, st.frame);
      }
    },

    live,

    pending() {
      return repeating.length;
    },

    dispose() {
      cancelRepeats(() => true);
    },
  };
}
