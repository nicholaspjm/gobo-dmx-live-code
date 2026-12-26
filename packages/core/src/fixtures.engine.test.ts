/**
 * Fixture and group calls run as whole scenes, through the real pattern engine.
 *
 * The other fixture tests write channels directly. These cover what depends on
 * a pattern being the one Strudel builds, and what the end of a run adds.
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import type { FixtureDef } from './fixtures.js';

// The bridge client reads `window` as it loads; nothing here opens a socket.
const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert };
g.document ??= inert;

type Core = typeof import('./index.js');
let core: Core;

beforeAll(async () => {
  core = await import('./index.js');
  await core.initStrudel();
}, 30_000);

beforeEach(() => {
  core.clearDefs();
});

/** Register a fixture from `name:type` words, in address order. */
function define(id: string, channels: string): void {
  const list = channels.split(' ').map((word, offset) => {
    const [name, type] = word.split(':');
    return { offset, name, type: type as FixtureDef['channels'][number]['type'] };
  });
  core.defineFixture(id, { name: id, manufacturer: 'Test', type: 'generic', channelCount: list.length, channels: list });
}

function run(code: string): void {
  const r = core.evalCode(code);
  if (!r.success) throw new Error(r.error);
}

/** Channels `from`..`to` of universe 0 at cycle position `t`. */
function read(from: number, to: number, t = 0.05): number[] {
  core.tick(t);
  return Array.from(core.getUniverseBuffer(0).slice(from - 1, to));
}

describe('a value placed along a group', () => {
  const PARS = "const r = group(fixture(1, 'rgb'), fixture(4, 'rgb'), fixture(7, 'rgb'))\n";

  it('is placed in each component of .color(r, g, b) as it is in .red()', () => {
    run(`${PARS}r.color('0.5'.fan(0.6), 0, 0)`);
    expect(read(1, 9)).toEqual([51, 0, 0, 128, 0, 0, 204, 0, 0]);
    run(`${PARS}r.color('1'.across(0), 0, 0)`);
    expect(read(1, 9)).toEqual([255, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('pan and tilt on a head with fine channels', () => {
  const HEAD = "const h = fixture(1, 'moving-head-spot')\n";
  /** Pan as one 16-bit number. */
  const pan = (t: number): number => {
    const [high, low] = read(1, 2, t);
    return high * 256 + low;
  };

  it('moves in 16-bit steps', () => {
    run(`${HEAD}h.pan(saw.slow(16))`);
    const seen = new Set<number>();
    for (let t = 0; t < 1; t += 1 / 256) {
      const at = pan(t);
      expect(Math.abs(at - (t / 16) * 65535)).toBeLessThan(2);
      seen.add(at);
    }
    // One sixteenth of the travel is 16 coarse steps; every frame is distinct.
    expect(seen.size).toBe(256);
  });

  it('reaches both ends, and keeps a raw DMX value on its byte', () => {
    run(`${HEAD}h.pan(1)\nh.tilt(0)`);
    expect(read(1, 4)).toEqual([255, 255, 0, 0]);
    run(`${HEAD}h.pan(37)\nh.tilt(0.5)`);
    expect([read(1, 1)[0], read(3, 3)[0]]).toEqual([37, 128]);
  });

  it('leaves a fine channel the scene drives to the scene, on either side of the coarse line', () => {
    run(`${HEAD}h.pan(0.3)\nh.panFine(10)`);
    expect(read(1, 2)).toEqual([77, 10]);
    run(`${HEAD}h.panFine(10)\nh.pan(0.3)`);
    expect(read(1, 2)).toEqual([77, 10]);
  });

  it('points a head nothing aimed at the middle, not into a corner', () => {
    run(`${HEAD}h.dim(1)`);
    expect(read(1, 4)).toEqual([128, 0, 128, 0]);
    // One axis at a time, and in every look a pattern chooses between.
    run(`${HEAD}h.pan(0)`);
    expect(read(1, 4)).toEqual([0, 0, 128, 0]);
    run(`${HEAD}a: {\n  h.pan(1)\n}\nb: {\n  h.dim(1)\n}\ncue(a, b, '<b a>')`);
    expect(read(1, 3)).toEqual([128, 0, 128]);
  });

  it('works through a group with a fan, and through cue()', () => {
    run("const a = fixture(1, 'moving-head-spot')\nconst b = fixture(13, 'moving-head-spot')\n"
      + "group(a, b).pan('0.5'.fan(0.2))");
    expect(read(1, 2)).toEqual([102, 102]);
    expect(read(13, 14)).toEqual([153, 153]);
    run(`${HEAD}left: {\n  h.pan(0.2)\n}\nright: {\n  h.pan(0.8)\n}\ncue(left, right, '<left right>')`);
    expect([read(1, 2, 0.1), read(1, 2, 1.1)]).toEqual([[51, 51], [204, 204]]);
  });

  it('takes the highest of stacked values whole, not byte by byte', () => {
    run(`${HEAD}h.pan('[0.1,0.3]')`);
    const word = Math.round(0.3 * 65535);
    expect(read(1, 2)).toEqual([word >> 8, word & 255]);
  });

  it('reports a pattern that is not a level once, on the coarse channel', () => {
    run(`${HEAD}h.pan('0.5 up')`);
    read(1, 2, 0.6);
    expect(core.getQueryFailures().map((f) => f.channel)).toEqual([1]);
  });
});

describe("a group's setters for the channels its members have", () => {
  const RIG = "const spot = fixture(1, 'moving-head-spot')\nconst par = fixture(13, 'rgba')\nconst rig = group(spot, par)\n";

  it('reaches every member that has the channel and skips the rest', () => {
    run(`${RIG}rig.strobe('1 0')\nrig.zoom(0.5)\nrig.amber(1)`);
    expect(read(7, 8, 0.1)).toEqual([255, 128]);
    expect(read(7, 7, 0.6)).toEqual([0]);
    expect(read(13, 16)).toEqual([0, 0, 0, 255]);
  });

  it('takes a slot name where the channel has slots', () => {
    core.defineFixture('wheel-head', {
      name: 'Wheel head', manufacturer: 'Test', type: 'moving-head', channelCount: 2,
      channels: [
        { offset: 0, name: 'dim', type: 'intensity' },
        { offset: 1, name: 'gobo', type: 'control', slots: [{ name: 'open', value: 0 }, { name: 'dots', value: 40 }] },
      ],
    });
    run("const r = group(fixture(1, 'wheel-head'), fixture(3, 'wheel-head'))\nr.gobo('dots')");
    expect([read(2, 2)[0], read(4, 4)[0]]).toEqual([40, 40]);
  });

  it('never gives a group method away to a channel of the same name', () => {
    define('odd-names', 'size:control color:control each:control');
    run("const r = group(fixture(1, 'odd-names'))\nr.set('size', r.size / 2)");
    expect(read(1, 3)).toEqual([128, 0, 0]);
  });

  it('solo() keeps every member, a bar passed as its pixels included', () => {
    core.defineFixture('solo-px', {
      name: 'Bar', manufacturer: 'Test', type: 'generic', channelCount: 4,
      channels: [
        { offset: 0, name: 'dim', type: 'intensity' },
        { offset: 1, name: 'pixels', type: 'strip', pixelCount: 1 },
      ],
    });
    run("const a = fixture(1, 'rgb')\nconst b = fixture(4, 'rgb')\nconst bar = fixture(7, 'solo-px')\n"
      + 'for (const l of [a, b, bar]) l.full()\ngroup(group(a), bar.pixels).solo()');
    expect(read(1, 10)).toEqual([255, 255, 255, 0, 0, 0, 255, 255, 255, 255]);
  });
});

describe('.temp() with a pattern', () => {
  // On each light it is the colour the plain number gives.
  const plain = (kelvin: number): number[] => {
    run(`fixture(1, 'rgb').temp(${kelvin})`);
    return read(1, 3);
  };

  it('steps and sweeps on a fixture, a strip and a group', () => {
    const [warm, cold] = [plain(2700), plain(6500)];
    for (const light of ["fixture(1, 'rgb')", 'rgbStrip(1, 1)', 'rgbwStrip(1, 1)', "group(fixture(1, 'rgb'))"]) {
      run(`${light}.temp('<2700 6500>')`);
      expect([read(1, 3, 0.1), read(1, 3, 1.1)], light).toEqual([warm, cold]);
      run(`${light}.temp(saw.range(2700, 6500))`);
      expect(read(1, 3, 0), light).toEqual(warm);
    }
  });

  it('fans along a group in Kelvin', () => {
    const [warm, cold] = [plain(3000), plain(6000)];
    run("const r = group(fixture(1, 'rgb'), fixture(4, 'rgb'))\nr.temp('4500'.fan(3000))");
    expect([read(1, 3), read(4, 6)]).toEqual([warm, cold]);
  });

  it('dims a placed step instead of changing its temperature', () => {
    const warm = plain(2700);
    run("const r = group(fixture(1, 'rgb'), fixture(4, 'rgb'))\nr.temp('2700'.across(0))");
    expect([read(1, 3), read(4, 6)]).toEqual([warm, [0, 0, 0]]);
  });

  it('refuses a word as it refuses one outside a pattern', () => {
    const r = core.evalCode("fixture(1, 'rgb').temp('<warm cold>')");
    expect(r.success).toBe(false);
    expect(r.error).toContain('a colour temperature is a number in Kelvin');
  });

  it('keeps its colour under a level, as the docs pair them', () => {
    run("const w = fixture(1, 'dim-rgb')\nw.temp(2700)\nw.dim(0.4)\nconst p = fixture(5, 'rgb')\np.temp(2700)\ngroup(p).each(0.4)");
    const [dim, ...warm] = read(1, 4);
    expect([dim, ...warm]).toEqual([102, ...warm]);
    expect(warm[0]).toBeGreaterThan(warm[2]);
    expect(read(5, 7)).toEqual([102, 67, 35]);
    expect(core.getOverwrittenChannels()).toEqual([]);
  });
});
