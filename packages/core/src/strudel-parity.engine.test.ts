/**
 * Strudel's vocabulary, compared with Strudel.
 *
 * Every expression in strudel-parity.txt is evaluated twice: by @strudel/core
 * on its own, and by gobo as `ch(1, …)`. The levels have to match at 64 points
 * over four bars. This is what says whether an upgrade of the pattern engine,
 * or a change to what gobo wraps around it, moved something.
 *
 * Strudel is read first, and all of it, because gobo then replaces some of the
 * methods on the Pattern class the two share.
 */

import { readFileSync } from 'node:fs';

import { describe, it, expect, beforeAll, vi } from 'vitest';

const inert: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert as object,
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= { location: { hostname: 'localhost', protocol: 'http:', search: '', hash: '' }, addEventListener() {}, document: inert };
g.document ??= inert;

const EXPRESSIONS = readFileSync(new URL('./strudel-parity.txt', import.meta.url), 'utf8')
  .split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));

/**
 * What differs on purpose. velocity() scales a level here, adsr() and its
 * stages shape the light, clip() shortens the step, and jux() is two halves of
 * a rig, so none of them is in the list. These are, to pin that they still run.
 */
const DIFFERENT = new Set(['"1 0 0.5 0".jux(rev)', '"1 0.5".flux(rev)']);

/** Binary fractions, as tick() rounds to, clear of the step boundaries. */
const TIMES = Array.from({ length: 64 }, (_, i) => i / 16 + 1515 / 65536);
/** As wide as the slice tick() reads. */
const SLICE = 1 / 8192;

interface Outcome { levels?: number[]; error?: string }

function levelOf(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  // open, close and time count in fractions, which read as numbers.
  if (typeof v?.valueOf() === 'number') return Number(v);
  const { value, gain } = (v ?? {}) as { value?: unknown; gain?: unknown };
  return typeof value === 'number' ? value * (typeof gain === 'number' ? gain : 1) : 0;
}

const strudel = new Map<string, Outcome>();
const gobo = new Map<string, Outcome>();

beforeAll(async () => {
  for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => {});

  const S = await import('@strudel/core') as Record<string, unknown>;
  const { mini } = await import('@strudel/mini') as { mini: (s: string) => unknown };
  (S.setStringParser as (p: unknown) => void)(mini);
  const names = Object.keys(S).filter((n) => /^[A-Za-z_$][\w$]*$/.test(n) && !['default', 'eval', 'arguments', 'mini'].includes(n));
  for (const e of EXPRESSIONS) {
    try {
      const source = e.replace(/"([^"]*)"/g, (_m, s: string) => `mini(${JSON.stringify(s)})`);
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const made = new Function(...names, 'mini', `return (${source})`)(...names.map((n) => S[n]), mini) as unknown;
      const p = (S.reify as (v: unknown) => { queryArc(b: number, e: number): Array<{ value: unknown }> })(made);
      strudel.set(e, {
        levels: TIMES.map((t) => {
          const best = Math.max(0, ...p.queryArc(t, t + SLICE).map((h) => levelOf(h.value)));
          return Math.round(Math.min(1, best) * 255);
        }),
      });
    } catch (err) {
      strudel.set(e, { error: String(err) });
    }
  }

  const core = await import('./index.js');
  await core.initStrudel();
  for (const e of EXPRESSIONS) {
    core.clearDefs();
    const r = core.evalCode(`ch(1, ${e})`);
    if (!r.success) {
      gobo.set(e, { error: r.error });
      continue;
    }
    const levels = TIMES.map((t) => {
      core.tick(t);
      return core.getUniverseBuffer(0)[0];
    });
    const [failure] = core.getQueryFailures();
    gobo.set(e, failure ? { error: failure.message } : { levels });
  }
}, 60_000);

describe('Strudel expressions on a channel', () => {
  it.each(EXPRESSIONS)('%s', (e) => {
    const want = strudel.get(e);
    const got = gobo.get(e);
    expect(want?.error, 'Strudel itself').toBeUndefined();
    expect(got?.error).toBeUndefined();
    if (DIFFERENT.has(e)) return;
    const off = TIMES.filter((_, i) => Math.abs((got?.levels?.[i] ?? 0) - (want?.levels?.[i] ?? 0)) > 1);
    expect(off, 'bars where the level differs').toEqual([]);
  });
});
