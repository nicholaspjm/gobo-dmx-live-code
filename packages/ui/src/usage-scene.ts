/**
 * What the editor tells usage.ts, away from main.ts so it can be tested.
 *
 * Everything here waits until the browser has nothing better to do: a run goes
 * out first, and is counted after.
 */

import type { Settings } from './settings.js';
import type { Usage } from './usage.js';
import { functionsIn, sceneProblem } from './usage-words.js';

/** Run something once the page is idle. */
export function whenIdle(run: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 5_000 });
  else setTimeout(run, 500);
}

/** How a scene came to run. */
export type RunKind = 'new' | 'edited' | 'same' | 'block' | 'cue';

export interface Ran {
  kind: RunKind;
  /** What ran, read here for gobo's own words and no further. */
  code: string;
  theme: string;
  /** Lights of somebody's own are in every scene they run. */
  rig: boolean;
}

export function noteRun(usage: Usage, ran: Ran): void {
  usage.count('use', ran.kind === 'block' ? 'run-block' : ran.kind === 'cue' ? 'cue' : 'run');
  usage.count('theme', ran.theme);
  if (ran.rig) usage.count('use', 'my-rig');
  usage.step('ran');
  if (ran.kind === 'edited' || ran.kind === 'block') usage.step('edited');
  if (!usage.detailed) return;
  usage.detail('run', ran.kind, 'ok');
  // A cue runs the same scene again, which would count its words twice.
  if (ran.kind === 'new' || ran.kind === 'edited') for (const f of functionsIn(ran.code)) usage.detail('function', f);
}

export function noteFailedRun(usage: Usage, kind: RunKind, error: string, unread: boolean): void {
  usage.problem(sceneProblem(error, unread));
  usage.detail('run', kind, 'error');
}

/** Say which settings changed, for the few worth knowing about. */
export function noteSettings(usage: Usage, before: Settings, now: Settings): void {
  const onOff = (v: boolean): string => (v ? 'on' : 'off');
  const read: Record<string, (s: Settings) => string> = {
    font: (s) => (s.font === 'default' ? 'default' : 'other'),
    'font-size': (s) => String(s.fontSize),
    panel: (s) => s.panelSide,
    stop: (s) => s.stopAction,
    loading: (s) => s.onLoad,
    'format-on-run': (s) => onOff(s.formatOnRun),
    'block-on-enter': (s) => onOff(s.blockEval),
    autosave: (s) => onOff(s.autosave),
    'black-background': (s) => onOff(s.blackBackground),
    animations: (s) => onOff(s.animations),
  };
  for (const [name, of] of Object.entries(read)) {
    if (of(before) !== of(now)) usage.detail('setting', name, of(now));
  }
}

/** How the lights are doing, at one moment. */
export interface OutputNow {
  running: boolean;
  /** The output the scene chose, by its name. */
  id: string | null;
  delivered: boolean;
  /** The connector says it could not send. */
  failing: boolean;
}

/** Longer than starting a connector or plugging a box in takes. */
const LONG_WAIT_MS = 5 * 60_000;
/** Long enough that somebody who leaves now had seen that nothing arrived. */
const SHORT_WAIT_MS = 15_000;

/**
 * Whether light gets out.
 *
 * An output counts as working the first time it is reached, and as waiting
 * only when it stays unreached or somebody gives up on it, since every scene
 * waits a moment for its connector.
 */
export class OutputWatch {
  private id: string | null = null;
  private since = 0;

  constructor(private readonly usage: Usage) {}

  look(out: OutputNow, now: number): void {
    if (!out.running || out.id === null) { this.id = null; return; }
    // mock() goes to the log, which lights nothing.
    const real = out.id !== 'mock';
    if (real) this.usage.step('output');
    if (out.failing) this.usage.problem('output');
    if (out.delivered) {
      this.id = null;
      this.usage.count('output', out.id, 'sent');
      if (real) this.usage.step('sent');
      return;
    }
    if (this.id !== out.id) { this.id = out.id; this.since = now; return; }
    if (now - this.since >= LONG_WAIT_MS) this.usage.count('output', out.id, 'waiting');
  }

  leave(now: number): void {
    if (this.id !== null && now - this.since >= SHORT_WAIT_MS) this.usage.count('output', this.id, 'waiting');
  }
}

/**
 * Counts what a search finds once the typing stops, so 'p', 'pa' and 'par' are
 * one search. What was typed is not kept or passed on.
 */
export function searchNote(usage: Usage, wait = 1_500): (tab: string, found: boolean) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (tab, found) => {
    clearTimeout(timer);
    timer = setTimeout(() => usage.count('search', tab === 'fixtures' ? 'lights' : 'everything', found ? 'found' : 'empty'), wait);
  };
}
