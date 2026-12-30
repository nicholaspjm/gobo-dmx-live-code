/**
 * Stopping when the page cannot.
 *
 * A scene can be a loop that never ends, and then the page is stuck: nothing in
 * it hears the stop key, and the bridge goes on sending the last look because
 * the page is still connected. A browser offers to end a page like that. Here
 * the app has to. Ending it drops the connection, which darkens the rig.
 */

import type { Input } from 'electron';

/** How long the page has to answer after a stop key before it counts as stuck. */
export const ANSWER_MS = 1000;

/** Pages ended this close together are a page that cannot stay up. */
export const AGAIN_MS = 5000;

/**
 * The stop keys, as the main process sees them. The rules are the page's own,
 * in packages/ui/src/run-keys.ts, and the tests hold the two together.
 */
export function isStopKey(i: Pick<Input, 'type' | 'key' | 'code' | 'control' | 'alt' | 'meta'>): boolean {
  if (i.type !== 'keyDown') return false;
  const dot = i.key === '.';
  const space = i.key === ' ' || i.code === 'Space';
  if (i.meta) return dot || space;
  if (i.control) return !i.alt && (dot || space);
  return i.alt && (dot || i.key === '≥');
}

export interface FrozenSteps {
  /** Settles once the page has run something, and never does while it is stuck. */
  answers: () => Promise<unknown>;
  /** Ask whether to end the page. True for yes. */
  ask: () => Promise<boolean>;
  /** End the page. */
  end: () => void;
}

/**
 * `stopPressed` ends a stuck page without a question, since going dark is what
 * was asked for. `unresponsive` is for every other key and click, and asks.
 */
export function createFrozen(steps: FrozenSteps, ms = ANSWER_MS): { stopPressed: () => Promise<void>; unresponsive: () => Promise<void> } {
  let looking = false;
  let asking = false;
  return {
    async stopPressed() {
      if (looking) return;
      looking = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stuck = await Promise.race([
        // A page that is going away answers with an error, which is an answer.
        steps.answers().then(() => false, () => false),
        new Promise<boolean>((done) => { timer = setTimeout(() => done(true), ms); }),
      ]);
      clearTimeout(timer);
      looking = false;
      if (stuck) steps.end();
    },
    async unresponsive() {
      if (asking) return;
      asking = true;
      try {
        if (await steps.ask()) steps.end();
      } finally {
        asking = false;
      }
    },
  };
}

/**
 * Whether to put the editor back after the page has gone. Not when it has only
 * just been put back, unless a person ended it: that is no loop, and the editor
 * coming back is what darkens a USB box.
 */
export function createComeback(now: () => number = Date.now): (ended?: boolean) => boolean {
  let last = -Infinity;
  return (ended = false) => {
    if (ended) return true;
    const at = now();
    const again = at - last < AGAIN_MS;
    last = at;
    return !again;
  };
}
