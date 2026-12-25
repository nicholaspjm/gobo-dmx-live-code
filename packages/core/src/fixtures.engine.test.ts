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
