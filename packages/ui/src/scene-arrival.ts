/**
 * What the address bar is asking for, and what to do about it.
 *
 * Three things put a hash on gobo's address: somebody's share link, a short
 * link to a bundled scene or a docs page, and gobo itself, which keeps the
 * running scene there. Only the first may replace what is in the editor, and
 * mistaking the last for it loses the work done since the last run. The rules
 * are here, away from the editor and the browser, so they can be tested.
 */

export type Arrival =
  /** #example=showcase: a bundled scene. */
  | { kind: 'example'; id: string }
  /** #docs=patterns, or #docs=fadeOut: a docs tab, or something to look up. */
  | { kind: 'docs'; topic: string }
  /** #usage=off: send nothing about how gobo is used from this browser. */
  | { kind: 'usage-off' }
  /** Anything else, which may be a scene. share.ts decides. */
  | { kind: 'maybe-scene' }
  | null;

/** Read the hash of an address. */
export function readArrival(hash: string): Arrival {
  if (hash === '' || hash === '#') return null;
  // Only off. A link that turned it on would be somebody else's yes.
  if (hash === '#usage=off') return { kind: 'usage-off' };
  const short = /^#(example|docs)=([\w.-]+)$/.exec(hash);
  if (short === null) return { kind: 'maybe-scene' };
  return short[1] === 'example'
    ? { kind: 'example', id: short[2] }
    : { kind: 'docs', topic: short[2] };
}

/**
 * What to do with a scene found in the address bar.
 *
 *   'same'  the editor already holds it: nothing to load, nothing to ask.
 *   'keep'  this tab wrote it at the last run and the editor has moved on
 *           since. The saved buffer is the newer of the two.
 *   'open'  it came from a link.
 *
 * `own` only counts while the page is loading. Later the hash changes only
 * when somebody navigates, by pasting a link or going back, and that is a
 * request even for a scene this tab once ran.
 */
export function placeScene(opts: {
  incoming: string;
  buffer: string;
  own: boolean;
  loading: boolean;
}): 'same' | 'keep' | 'open' {
  if (opts.incoming === opts.buffer) return 'same';
  return opts.own && opts.loading ? 'keep' : 'open';
}
