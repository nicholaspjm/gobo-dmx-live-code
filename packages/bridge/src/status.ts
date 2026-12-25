/**
 * What the connector tells the page about its output.
 *
 * The connector often runs hidden, started at login with no window and no log
 * file, so a send that fails is invisible unless the page is told. This keeps
 * the current list of problems and says when it changes.
 *
 * Every message carries the whole state rather than a change to it, so a page
 * replaces what it had and cannot fall out of step. Pages that do not know the
 * message ignore it, as they do any type they have not heard of.
 */

import type { OutputMode } from './config.js';

export interface OutputProblem {
  /** Stays the same while the problem lasts, so a page can tell it is one. */
  id: string;
  /** 'error': light is not arriving. 'warning': it may not be what was meant. */
  level: 'error' | 'warning';
  /** One line, plain text. It can quote the scene, so never insert it as HTML. */
  text: string;
}

export interface ConnectorStatus {
  type: 'status';
  /** Where frames are going now, whichever page chose it. */
  output: { mode: OutputMode; target: string };
  /** Empty when nothing is wrong. */
  problems: OutputProblem[];
}

/** The least time between two messages. Send errors arrive at frame rate. */
export const STATUS_GAP_MS = 500;
/**
 * How long to wait before the first one. Running a scene clears what was
 * reported about the last run, and what still holds is reported again with the
 * next frame; without the wait the page would see it vanish and come back.
 */
export const STATUS_SETTLE_MS = 60;
/** So a scene that is wrong in fifty places does not send fifty lines. */
const MAX_PROBLEMS = 8;

export interface StatusBoardOpts {
  output: () => ConnectorStatus['output'];
  /** Send this to every connected page. */
  broadcast: (status: ConnectorStatus) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  now?: () => number;
}

export interface StatusBoard {
  raise(id: string, level: OutputProblem['level'], text: string): void;
  has(id: string): boolean;
  /** Drop one problem, or every problem whose id starts with `prefix` + ':'. */
  clear(prefix: string): void;
  /** The output may have changed: say so if it has. */
  refresh(): void;
  snapshot(): ConnectorStatus;
}

export function createStatusBoard(opts: StatusBoardOpts): StatusBoard {
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms).unref());
  const now = opts.now ?? Date.now;
  const problems = new Map<string, OutputProblem>();
  let said = '';
  let saidAt = -Infinity;
  let queued = false;

  function snapshot(): ConnectorStatus {
    return { type: 'status', output: opts.output(), problems: [...problems.values()].slice(0, MAX_PROBLEMS) };
  }

  function say(): void {
    const status = snapshot();
    const text = JSON.stringify(status);
    if (text === said) return;
    said = text;
    saidAt = now();
    opts.broadcast(status);
  }

  function refresh(): void {
    if (queued) return;
    queued = true;
    setTimer(() => {
      queued = false;
      say();
    }, Math.max(STATUS_SETTLE_MS, saidAt + STATUS_GAP_MS - now()));
  }

  return {
    raise(id, level, text) {
      const known = problems.get(id);
      if (known && known.level === level && known.text === text) return;
      problems.set(id, { id, level, text });
      refresh();
    },
    has: (id) => problems.has(id),
    clear(prefix) {
      let any = false;
      for (const id of [...problems.keys()]) {
        if (id === prefix || id.startsWith(`${prefix}:`)) any = problems.delete(id) || any;
      }
      if (any) refresh();
    },
    refresh,
    snapshot,
  };
}
