/**
 * The router, on the path that matters most.
 *
 * A blackout that does not arrive leaves a rig lit with nobody sending
 * anything further, so these pin the retransmit and, just as importantly, that
 * it gets out of the way the moment real light comes back.
 */

import { describe, it, expect } from 'vitest';
import { createFrameRouter, BLACKOUT_REPEATS_MS, DARK_KEEP_ALIVE_MS, KEEP_ALIVE_MS, type FrameRouterOpts } from './frames.js';

/** A router with a fake clock, so nothing waits in real time. */
function harness() {
  const sent: Array<{ universe: number; max: number }> = [];
  const timers: Array<{ id: number; fn: () => void; ms: number; cancelled: boolean }> = [];
  let nextId = 0;
  const router = createFrameRouter({
    send: (universe, channels) => sent.push({ universe, max: Math.max(0, ...channels) }),
    setTimer: (fn, ms) => {
      const t = { id: nextId++, fn, ms, cancelled: false };
      timers.push(t);
      return t.id;
    },
    clearTimer: (h) => {
      const t = timers.find((x) => x.id === h);
      if (t) t.cancelled = true;
    },
  });
  /** Fire every timer that has not been cancelled. */
  const runTimers = (): void => {
    for (const t of timers) if (!t.cancelled) { t.cancelled = true; t.fn(); }
  };
  const pending = (): number => timers.filter((t) => !t.cancelled).length;
  return { router, sent, runTimers, pending, timers };
}

const lit = [255, 0, 0];
const dark = new Array<number>(512).fill(0);

describe('frame routing', () => {
  it('repeats a blackout at least twice', () => {
    // Written as a number: every other test here compares with the constant, so
    // emptying it would pass them all.
    expect(BLACKOUT_REPEATS_MS.length).toBeGreaterThanOrEqual(2);
  });

  it('passes a lit frame straight through', () => {
    const h = harness();
    h.router.handle(0, lit);
    expect(h.sent).toEqual([{ universe: 0, max: 255 }]);
    expect(h.router.live()).toEqual([0]);
  });

  it('repeats the frame that goes dark', () => {
    // The one frame that cannot be dropped: after it, nothing further is sent,
    // so a lost packet leaves the rig lit with no correction coming.
    const h = harness();
    h.router.handle(0, lit);
    h.router.handle(0, dark);
    expect(h.sent).toEqual([{ universe: 0, max: 255 }, { universe: 0, max: 0 }]);
    expect(h.pending()).toBe(BLACKOUT_REPEATS_MS.length);
    h.runTimers();
    expect(h.sent.filter((s) => s.max === 0)).toHaveLength(1 + BLACKOUT_REPEATS_MS.length);
  });

  it('spaces the repeats over about a sixth of a second', () => {
    const h = harness();
    h.router.handle(0, lit);
    h.router.handle(0, dark);
    expect(h.timers.map((t) => t.ms)).toEqual(BLACKOUT_REPEATS_MS);
  });

  it('does not repeat a universe that was already dark', () => {
    // An idle frame is not a blackout. Repeating every one of them would put
    // three packets on the wire for every frame of a stopped scene.
    const h = harness();
    h.router.handle(0, dark);
    expect(h.sent).toEqual([{ universe: 0, max: 0 }]);
    expect(h.pending()).toBe(0);
  });

  it('lets light coming back call off the repeats', () => {
    // Otherwise a scene restarted inside the repeat window is darkened by the
    // tail of its own stop.
    const h = harness();
    h.router.handle(0, lit);
    h.router.handle(0, dark);
    h.router.handle(0, lit);
    expect(h.pending()).toBe(0);
    h.runTimers();
    expect(h.sent).toEqual([
      { universe: 0, max: 255 },
      { universe: 0, max: 0 },
      { universe: 0, max: 255 },
    ]);
  });

  it('keeps universes independent', () => {
    const h = harness();
    h.router.handle(0, lit);
    h.router.handle(1, lit);
    h.router.handle(0, dark);
    expect(h.router.live()).toEqual([1]);
    h.router.handle(1, lit);
    expect(h.pending()).toBe(BLACKOUT_REPEATS_MS.length); // universe 0's, untouched
  });

  it('darkens every live universe when the app vanishes', () => {
    const h = harness();
    h.router.handle(0, lit);
    h.router.handle(3, lit);
    expect(h.router.blackoutAll()).toEqual([0, 3]);
    expect(h.sent.filter((s) => s.max === 0).map((s) => s.universe)).toEqual([0, 3]);
    expect(h.router.live()).toEqual([]);
    h.runTimers();
    expect(h.sent.filter((s) => s.universe === 0 && s.max === 0))
      .toHaveLength(1 + BLACKOUT_REPEATS_MS.length);
  });

  it('has nothing to darken when nothing was ever lit', () => {
    const h = harness();
    expect(h.router.blackoutAll()).toEqual([]);
    expect(h.sent).toEqual([]);
  });

  it('stops repeating a universe that goes dark twice', () => {
    // Two stops in a row must not stack two sets of repeats.
    const h = harness();
    h.router.handle(0, lit);
    h.router.handle(0, dark);
    h.router.handle(0, lit);
    h.router.handle(0, dark);
    expect(h.pending()).toBe(BLACKOUT_REPEATS_MS.length);
  });

  it('drops pending repeats on dispose', () => {
    const h = harness();
    h.router.handle(0, lit);
    h.router.handle(0, dark);
    h.router.dispose();
    expect(h.pending()).toBe(0);
  });
});

/**
 * A router whose sends name the target they went to, with a clock that only
 * moves when it is told to.
 */
function wire(opts: Partial<FrameRouterOpts<string>> = {}) {
  let clock = 0;
  let nextId = 0;
  let timers: Array<{ id: number; at: number; fn: () => void }> = [];
  const sent: string[] = [];
  const router = createFrameRouter<string>({
    target: 'A',
    address: (target, universe) => `${target}${universe}`,
    send: (universe, channels, target) => sent.push(`${target}${universe}=${Math.max(...channels)}`),
    setTimer: (fn, ms) => {
      timers.push({ id: nextId, at: clock + ms, fn });
      return nextId++;
    },
    clearTimer: (h) => { timers = timers.filter((t) => t.id !== h); },
    now: () => clock,
    ...opts,
  });
  const advance = (ms: number): void => {
    const end = clock + ms;
    for (;;) {
      const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers = timers.filter((t) => t !== next);
      clock = next.at;
      next.fn();
    }
    clock = end;
  };
  /** What has been sent since the last time this was asked. */
  const take = (): string[] => sent.splice(0);
  return { router, advance, take };
}

const level = (v: number): number[] => [v, 0, 0];

describe('which page lit what', () => {
  it('darkens what a page was lighting when it goes, with another still connected', () => {
    const h = wire();
    h.router.handle(0, level(255), 'one');
    h.take();
    expect(h.router.clientGone('one')).toEqual([0]);
    h.advance(200);
    expect(h.take()).toEqual(['A0=0', 'A0=0', 'A0=0']);
  });

  it('leaves alone what another page is driving', () => {
    const h = wire();
    h.router.handle(0, level(255), 'one');
    h.router.handle(1, level(200), 'one');
    h.router.handle(0, level(100), 'two');
    h.take();
    expect(h.router.clientGone('one')).toEqual([1]);
    expect(h.take()).toEqual(['A1=0']);
    expect(h.router.live()).toEqual([0]);
  });

  it('puts back the look of the page still here when the other one spoke last', () => {
    const h = wire();
    h.router.handle(0, level(100), 'two');
    h.router.handle(0, level(255), 'one');
    h.take();
    expect(h.router.clientGone('one')).toEqual([]);
    expect(h.take()).toEqual(['A0=100']);
  });

  it('has nothing to darken for a page that stopped first', () => {
    const h = wire();
    h.router.handle(0, level(255), 'one');
    h.router.handle(0, dark, 'one');
    h.advance(200);
    h.take();
    expect(h.router.clientGone('one')).toEqual([]);
    expect(h.take()).toEqual([]);
  });

  describe('two pages that both ran a scene', () => {
    /** Two pages lighting universe 0, the second one run last. */
    function two() {
      const h = wire();
      h.router.took('one', 0, 'p1');
      h.router.handle(0, level(100), 'one');
      h.advance(10);
      h.router.took('two', 0, 'p2');
      h.router.handle(0, level(200), 'two');
      h.router.handle(0, level(100), 'one');
      return h;
    }

    it('gives the universe to the last one run, and says who is waiting', () => {
      const h = two();
      expect(h.take()).toEqual(['A0=100', 'A0=200']);
      expect(h.router.heldFrom('one')).toEqual([0]);
      expect(h.router.heldFrom('two')).toEqual([]);
      // Elsewhere there is nothing to give way to.
      h.router.handle(1, level(50), 'one');
      expect(h.take()).toEqual(['A1=50']);
    });

    it('does not let the other one in while the look is dark', () => {
      const h = two();
      h.router.handle(0, dark, 'two');
      h.take();
      h.router.handle(0, level(100), 'one');
      expect(h.take()).toEqual([]);
      h.router.handle(0, level(200), 'two');
      expect(h.take()).toEqual(['A0=200']);
    });

    it('gives it back when the scene is run again', () => {
      const h = two();
      h.router.took('one', 0, 'p1');
      expect(h.router.heldFrom('one')).toEqual([]);
      h.take();
      h.router.handle(0, level(100), 'one');
      h.router.handle(0, level(200), 'two');
      expect(h.take()).toEqual(['A0=100']);
      expect(h.router.heldFrom('two')).toEqual([0]);
    });

    it('gives it back when the other page closes', () => {
      const h = two();
      h.take();
      expect(h.router.clientGone('two')).toEqual([]);
      expect(h.take()).toEqual(['A0=100']);
      expect(h.router.heldFrom('one')).toEqual([]);
    });

    it('stays dark after a stop on either page, until one is run', () => {
      for (const stopper of ['one', 'two'] as const) {
        const h = two();
        h.router.blackout(0, stopper);
        h.advance(200);
        h.take();
        const other = stopper === 'one' ? 'two' : 'one';
        h.router.handle(0, level(77), other);
        expect(h.take()).toEqual([]);
        expect(h.router.heldFrom(other)).toEqual([0]);
        // Closing the page that stopped it is not a run either.
        h.router.clientGone(stopper);
        h.router.handle(0, level(77), other);
        expect(h.take()).toEqual([]);
        h.router.took(other);
        h.router.handle(0, level(77), other);
        expect(h.take()).toEqual(['A0=77']);
      }
    });

    it('knows a page that comes back on a new connection', () => {
      const h = two();
      h.take();
      // The old socket is still open, and by the clock it ran a moment later.
      h.router.took('two again', 3, 'p2');
      h.router.handle(0, level(200), 'two again');
      expect(h.take()).toEqual(['A0=200']);
      expect(h.router.clientGone('two')).toEqual([]);
      h.router.handle(0, level(100), 'one');
      expect(h.take()).toEqual([]);
    });

    it('lets a page that cannot say it ran light a rig that was stopped', () => {
      const h = two();
      h.router.handle(0, level(30), 'old page');
      expect(h.router.heldFrom('old page')).toEqual([0]);
      h.router.blackout(0, 'two');
      h.advance(200);
      h.take();
      h.router.handle(0, level(30), 'old page');
      expect(h.take()).toEqual(['A0=30']);
    });
  });

  it('keeps the light of a page that reconnected before its old socket closed', () => {
    const h = wire();
    h.router.handle(0, level(255), 'old socket');
    h.router.handle(0, level(255), 'new socket');
    h.take();
    expect(h.router.clientGone('old socket')).toEqual([]);
    expect(h.take()).toEqual([]);
  });

  it('darkens a frozen look when another page presses stop', () => {
    const h = wire();
    h.router.handle(0, level(255), 'one');
    h.take();
    h.router.blackout(0, 'two');
    h.advance(200);
    expect(h.take()).toEqual(['A0=0', 'A0=0', 'A0=0']);
    expect(h.router.live()).toEqual([]);
  });

  it('repeats an explicit stop for a universe it thinks is dark', () => {
    const h = wire();
    h.router.blackout(0, 'one');
    h.advance(200);
    expect(h.take()).toEqual(['A0=0', 'A0=0', 'A0=0']);
  });

  it('says when the rig lights and when it is dark again', () => {
    const heard: boolean[] = [];
    const h = wire({ onDriving: (d) => heard.push(d) });
    h.router.handle(0, level(255), 'one');
    h.router.handle(1, level(255), 'one');
    h.router.handle(0, dark, 'one');
    expect(heard).toEqual([true]);
    h.router.clientGone('one');
    expect(heard).toEqual([true, false]);
  });
});

describe('changing the output', () => {
  it('darkens the old target, repeats included, and carries the look to the new one', () => {
    const h = wire();
    h.router.handle(0, level(255));
    h.take();
    expect(h.router.retarget('B')).toEqual([0]);
    expect(h.take()).toEqual(['A0=0', 'B0=255']);
    // Frames for the new target do not call off the repeats for the old one.
    h.router.handle(0, level(200));
    h.advance(200);
    expect(h.take()).toEqual(['B0=200', 'A0=0', 'A0=0']);
  });

  it('sends nothing when the target is the same', () => {
    const h = wire();
    h.router.handle(0, level(255));
    h.take();
    expect(h.router.retarget('A')).toEqual([]);
    h.advance(200);
    expect(h.take()).toEqual([]);
  });

  it('darkens once, before the new look, when one box may hear both', () => {
    const h = wire({ mayShare: () => true });
    h.router.handle(0, level(255));
    h.take();
    h.router.retarget('B');
    h.advance(200);
    expect(h.take()).toEqual(['A0=0', 'B0=255']);
  });

  it('calls off the repeats when the output goes straight back', () => {
    const h = wire();
    h.router.handle(0, level(255));
    h.router.retarget('B');
    h.advance(20);
    h.router.retarget('A');
    h.take();
    h.advance(200);
    expect(h.take()).toEqual(['B0=0', 'B0=0']);
  });

  it('finishes a stop on the target it was pressed for', () => {
    const h = wire();
    h.router.handle(0, level(255));
    h.router.handle(0, dark);
    h.router.retarget('B');
    h.take();
    h.advance(200);
    expect(h.take()).toEqual(['A0=0', 'A0=0']);
  });

  it('does not darken an address the new target still uses', () => {
    // sACN: universe 0 moves from wire 1 to wire 5, and universe 1 was on wire
    // 1 all along.
    const h = wire({ target: '1', address: (base, u) => (u === 0 ? base : String(u)) });
    h.router.handle(0, level(255));
    h.router.handle(1, level(100));
    h.take();
    expect(h.router.retarget('5')).toEqual([]);
    h.advance(200);
    expect(h.take()).toEqual(['50=255']);
  });

  it('skips the repeats for a target that has been said goodbye to', () => {
    const left: string[][] = [];
    const h = wire({ leave: (old, stillUsed) => { left.push([old, ...stillUsed]); return true; } });
    h.router.handle(0, level(255));
    h.take();
    h.router.retarget('B');
    h.advance(200);
    expect(left).toEqual([['A', 'B0']]);
    expect(h.take()).toEqual(['A0=0', 'B0=255']);
  });
});

describe('keeping a quiet universe alive', () => {
  const run = (h: ReturnType<typeof wire>, ms: number): void => {
    for (let t = 0; t < ms; t += 100) { h.advance(100); h.router.keepAlive(); }
  };

  it('sends a held look again about once a second while its page is connected', () => {
    const h = wire({ keepsAlive: () => true });
    h.router.handle(0, level(255), 'one');
    h.take();
    run(h, 4000);
    const again = h.take();
    expect(again.length).toBe(4000 / KEEP_ALIVE_MS);
    expect(new Set(again)).toEqual(new Set(['A0=255']));
  });

  it('adds nothing while frames are arriving', () => {
    const h = wire({ keepsAlive: () => true });
    for (let i = 0; i < 40; i++) {
      h.router.handle(0, level(255), 'one');
      h.advance(25);
      h.router.keepAlive();
    }
    expect(h.take()).toHaveLength(40);
  });

  it('stops for good when the page goes', () => {
    const h = wire({ keepsAlive: () => true });
    h.router.handle(0, level(255), 'one');
    h.router.clientGone('one');
    h.advance(200);
    h.take();
    run(h, 4000);
    expect(h.take()).toEqual([]);
  });

  it('keeps a dark universe alive only for a while, and only where asked', () => {
    const h = wire({ keepsAlive: () => true });
    h.router.handle(0, level(255), 'one');
    h.router.handle(0, dark, 'one');
    h.advance(200);
    h.take();
    run(h, DARK_KEEP_ALIVE_MS);
    const during = h.take();
    expect(during.length).toBeGreaterThan(30);
    expect(new Set(during)).toEqual(new Set(['A0=0']));
    run(h, 5000);
    expect(h.take()).toEqual([]);

    const quiet = wire({ keepsAlive: (_target, lit) => lit });
    quiet.router.handle(0, level(255), 'one');
    quiet.router.handle(0, dark, 'one');
    quiet.advance(200);
    quiet.take();
    run(quiet, 4000);
    expect(quiet.take()).toEqual([]);
  });

  it('lets go of a dark universe when the output changes', () => {
    const h = wire({ keepsAlive: () => true });
    h.router.handle(0, level(255), 'one');
    h.router.handle(0, dark, 'one');
    h.advance(200);
    h.router.retarget('B');
    h.take();
    run(h, 4000);
    expect(h.take()).toEqual([]);
  });
});

describe('a rig with moving heads', () => {
  /** Channel 1 is the lamp and channel 2 its pan. */
  function rig(opts: Partial<FrameRouterOpts<string>> = {}) {
    const sent: string[] = [];
    const timers: Array<() => void> = [];
    const router = createFrameRouter<string>({
      target: 'A',
      address: (target, universe) => `${target}${universe}`,
      send: (_u, channels, target) => { sent.push(`${target} ${channels[0]} ${channels[1]}`); },
      setTimer: (fn) => timers.push(fn),
      clearTimer: () => {},
      ...opts,
    });
    const take = (): string[] => { for (const fn of timers.splice(0)) fn(); return sent.splice(0); };
    return { router, take };
  }

  it('keeps them pointing where they were when the page goes, in every repeat', () => {
    const { router, take } = rig();
    router.handle(0, [255, 90], 'page', [2]);
    take();
    expect(router.clientGone('page')).toEqual([0]);
    expect(take()).toEqual(['A 0 90', 'A 0 90', 'A 0 90']);
  });

  it('keeps them there when the connector is stopped, and on the output being left', () => {
    const one = rig();
    one.router.handle(0, [255, 90], 'page', [2]);
    one.take();
    one.router.blackoutAll();
    expect(one.take()).toEqual(['A 0 90', 'A 0 90', 'A 0 90']);

    const two = rig();
    two.router.handle(0, [255, 90], 'page', [2]);
    two.take();
    two.router.retarget('B');
    expect(two.take()).toEqual(['A 0 90', 'B 255 90', 'A 0 90', 'A 0 90']);
  });

  it('sends the dark frame a stop came with, and counts it as dark', () => {
    const { router, take } = rig();
    router.handle(0, [255, 90], 'page', [2]);
    take();
    router.blackout(0, 'page', [0, 90]);
    expect(take()).toEqual(['A 0 90', 'A 0 90', 'A 0 90']);
    expect(router.live()).toEqual([]);
    expect(router.clientGone('page')).toEqual([]);
  });

  it('goes by the channels of the page whose look is up', () => {
    const { router, take } = rig();
    router.handle(0, [255, 90], 'no heads');
    router.handle(0, [100, 40], 'heads', [2]);
    router.clientGone('heads');
    take();
    // Channel 2 is a lamp to this one.
    router.clientGone('no heads');
    expect(take()).toEqual(['A 0 0', 'A 0 0', 'A 0 0']);
  });

  it('follows a scene that lets go of the head', () => {
    const { router, take } = rig();
    router.handle(0, [255, 90], 'page', [2]);
    take();
    router.handle(0, [0, 0], 'page', [2]);
    expect(take()).toEqual(['A 0 0', 'A 0 0', 'A 0 0']);
  });
});

describe('two universes that go out at one address', () => {
  // sACN has no universe 0, so a scene's 0 goes out on the base, here 1.
  const shared = (): ReturnType<typeof wire> => wire({
    keepsAlive: () => true, address: (target, universe) => `${target}${universe || 1}`,
  });

  it('sends no darkness for the one a scene has left', () => {
    const h = shared();
    h.router.handle(0, level(255), 'one');
    h.take();
    // The page's next message, light first.
    h.router.handle(1, level(200), 'one');
    h.router.handle(0, dark, 'one');
    for (let t = 0; t < DARK_KEEP_ALIVE_MS + 2000; t += 100) { h.advance(100); h.router.keepAlive(); }
    expect(new Set(h.take())).toEqual(new Set(['A1=200']));
  });

  it('still goes dark when both do', () => {
    const h = shared();
    h.router.handle(0, level(255), 'one');
    h.router.handle(1, level(200), 'one');
    h.take();
    h.router.clientGone('one');
    h.advance(500);
    expect(h.take()).toContain('A1=0');
  });
});
