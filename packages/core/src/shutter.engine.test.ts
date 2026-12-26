/**
 * A shutter that 0 closes opens itself for a scene that lights the fixture.
 *
 * Most moving heads are dark with every channel at 0 but the dimmer, because
 * their shutter channel starts at "closed". The definition says where it is
 * open, and a run that never sets it gets that value.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The bridge client reads `window` and the screen fixtures touch `document` as
// they load. Nothing here needs either to work, only to exist.
const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert };
g.document ??= inert;

let core: typeof import('./index.js');
beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  core = await import('./index.js');
  await core.initStrudel();
}, 30_000);

function run(code: string): number[] {
  const result = core.evalCode(code);
  expect(result.success, result.error).toBe(true);
  core.tick(0);
  return Array.from(core.getUniverseBuffer(0).slice(0, 8));
}

beforeEach(() => {
  core.clearDefs();
  core.getUniverseBuffer(0).fill(0);
  vi.mocked(console.log).mockClear();
  core.defineFixture('test-spot', {
    name: 'Spot', manufacturer: 'test', type: 'moving-head', channelCount: 4,
    channels: [
      { offset: 0, name: 'strobe', type: 'strobe', open: 48, slots: [{ name: 'closed', from: 0, to: 31 }, { name: 'open', from: 32, to: 63 }] },
      { offset: 1, name: 'dim', type: 'intensity' },
      { offset: 2, name: 'color', type: 'control', slots: [{ name: 'open', from: 0, to: 9 }, { name: 'red', from: 10, to: 20 }] },
      { offset: 3, name: 'pan', type: 'position' },
    ],
  });
  core.defineFixture('test-zones', {
    name: 'Zones', manufacturer: 'test', type: 'rgb', channelCount: 8,
    channels: ['1', '2'].flatMap((n, i) => [
      { offset: i * 4, name: `dim${n}`, type: 'intensity' as const, open: 255 },
      { offset: i * 4 + 1, name: `red${n}`, type: 'color' as const },
      { offset: i * 4 + 2, name: `green${n}`, type: 'color' as const },
      { offset: i * 4 + 3, name: `blue${n}`, type: 'color' as const },
    ]),
  });
});

describe('a shutter that 0 closes', () => {
  it('opens when the light is dimmed up', () => {
    expect(run("const spot = fixture(1, 'test-spot')\nspot.dim(1)").slice(0, 2)).toEqual([48, 255]);
  });

  it('stays where the scene puts it, closed included', () => {
    expect(run("const spot = fixture(1, 'test-spot')\nspot.dim(1)\nspot.strobe('closed')").slice(0, 2)).toEqual([16, 255]);
    expect(run("const spot = fixture(1, 'test-spot')\nspot.strobe(0)\nspot.dim(1)")[0]).toBe(0);
  });

  it('stays closed on a light nothing lit', () => {
    expect(run("const spot = fixture(1, 'test-spot')\nspot.pan(0.5)")[0]).toBe(0);
  });

  it('is in the log and not a warning', () => {
    const result = core.evalCode("const spot = fixture(1, 'test-spot')\nspot.dim(1)");
    expect(result.warning).toBeUndefined();
    expect(vi.mocked(console.log).mock.calls.flat().join(' ')).toContain('shutter opened: Spot at 0:1');
  });
});

describe('a dimmer for each part of a light', () => {
  it('comes up with a colour', () => {
    expect(run("const par = fixture(1, 'test-zones')\npar.color(1, 0, 0)")).toEqual([255, 255, 0, 0, 255, 255, 0, 0]);
  });

  it('is left alone once the scene runs one of them', () => {
    expect(run("const par = fixture(1, 'test-zones')\npar.color(1, 0, 0)\npar.dim1(0.5)")).toEqual([128, 255, 0, 0, 0, 255, 0, 0]);
  });

  it('follows .dim()', () => {
    expect(run("const par = fixture(1, 'test-zones')\npar.color(1, 0, 0)\npar.dim(0)")).toEqual([0, 255, 0, 0, 0, 255, 0, 0]);
  });
});
