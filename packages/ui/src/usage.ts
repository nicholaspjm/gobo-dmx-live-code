/**
 * What gobo says about how it is used, and when it says nothing.
 *
 * docs/privacy.md is the promise and this file keeps it. Everything that can
 * be sent is a name out of usage-contract.json: record() looks each one up
 * and drops what is not there, so no code, link, search, file name or address
 * can get in by accident, here or in whatever calls this.
 *
 * Counts say that something happened, once a day, and carry no ID. Details
 * are the same things as they happen, with a random ID, and only leave after
 * somebody has said yes. The app sends neither until then.
 *
 * gobo runs live shows, so none of this may be noticed. Recording is a push
 * onto a list. Sending waits for a quiet moment, is tried once, and a failure
 * is nobody's business: no retry, no message.
 *
 * The browser is passed in as a UsageHost, so all of it runs in a test.
 */

import contract from './usage-contract.json';

export type UsageChoice = 'off' | 'counts' | 'details';

/** Why nothing is ever sent from here, whatever is chosen. */
export type UsageStop = 'asked-not-to' | 'robot' | 'elsewhere';

/** How long things wait for each other before they are sent together. */
const WAIT_MS = 8_000;
/** The question is put this many times, then never again. */
const MOST_ASKS = 3;
/** One visit's details, at most. A cue pressed all night is not worth more. */
const MOST_EVENTS = 2_000;

type Rule = { names?: string[]; values?: string[]; choices?: Record<string, string[]> };
const COUNTS = contract.counts as Record<string, Rule>;
const EVENTS = contract.events as Record<string, Rule>;

export interface UsageHost {
  read(): string | null;
  write(value: string): void;
  now(): Date;
  online(): boolean;
  later(run: () => void, ms: number): void;
  /** Resolves to whether it arrived. Never rejects. */
  send(path: string, body: string, leaving: boolean): Promise<boolean>;
  newId(): string;
}

export interface UsageSetup {
  version: string;
  route: 'web' | 'app';
  browser: string;
  system: string;
  /** Set when this copy must stay quiet. */
  stop: UsageStop | null;
  /** Where this visit came from, by name. */
  source: string;
  /** gobo was used here before it counted anything, so this is nobody new. */
  usedBefore: boolean;
  /** Turned off while the app was being installed. */
  offAtInstall: boolean;
}

interface Saved {
  /** What was picked. Missing until somebody picks. */
  choice?: UsageChoice;
  /** The date of the first visit, or '' when it was before counting began. */
  first?: string;
  /** The last date counted, and how many there have been. */
  last?: string;
  days?: number;
  /** What has been counted on that date. */
  sent?: string[];
  /** The first steps already counted. */
  steps?: string[];
  asked?: number;
  /** Goes with details, and only with them. */
  install?: string;
  /** IDs whose details are still to be deleted. */
  forget?: string[];
  /** The app's last reports, for the next start. See leave(). */
  kept?: [path: string, body: string][];
}

interface Report { day: string; counts: string[][]; problems: Problem[] }
interface Problem { kind: string; message?: string; place?: string }
interface Happening { time: string; hour: number; weekday: number; kind: string; name: string; value?: string; seconds?: number }

const pad = (n: number): string => String(n).padStart(2, '0');

/** Somebody's own date, which is what a day means to them. */
export const dayOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const number = (day: string): number => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
/** Weeks begin on a Monday. 1 January 1970 was a Thursday. */
const weekOf = (day: string): number => Math.floor((number(day) + 3) / 7);

/** Whether the contract has this, and everything about it. */
function known(rule: Rule | undefined, name: string, value: string): boolean {
  if (rule === undefined) return false;
  const values = rule.choices ? rule.choices[name] : rule.names?.includes(name) ? rule.values ?? [''] : undefined;
  return values?.includes(value) ?? false;
}

export class Usage {
  private setup: UsageSetup | null = null;
  private report: Report | null = null;
  private happenings: Happening[] = [];
  private happened = 0;
  private waiting = false;
  /** What may be sent, as of the last look. Read again at every send, so a
   *  choice made in another tab is followed from there on. */
  private level: UsageChoice = 'off';
  /** Counted on `day` already, so the common case costs one lookup. */
  private seen = new Set<string>();
  private day = '';

  constructor(private readonly host: UsageHost) {}

  /** Call once, before anything is counted. */
  start(setup: UsageSetup): void {
    this.quietly(() => {
      this.setup = setup;
      const saved = this.load();
      // Kept here, because an update of the app replaces the installer's note.
      if (setup.offAtInstall && saved.choice === undefined) { saved.choice = 'off'; this.save(saved); }
      if (setup.stop !== null) return;
      if (saved.kept?.length) {
        for (const [path, body] of saved.kept) void this.host.send(path, body, false);
        delete saved.kept;
        this.save(saved);
      }
      this.sendForgets();
      this.level = this.levelIn(saved);
      if (this.level !== 'off') this.visit(setup.source);
    });
  }

  // ── What to call ───────────────────────────────────────────────────────

  /** Something was used. Counted once a day, whatever the number of times. */
  count(kind: string, name: string, value = ''): void {
    this.quietly(() => {
      if (this.level === 'off' || !known(COUNTS[kind], name, value)) return;
      this.happen(kind, name, value);
      // A page can be left many times in a day, and each is a different length.
      this.add(kind, name, value, kind === 'stay');
    });
  }

  /** One of the first things anybody does here. Counted once, ever. */
  step(name: string): void {
    this.quietly(() => {
      if (this.seen.has(`step ${name}`) || this.level === 'off') return;
      this.seen.add(`step ${name}`);
      const saved = this.load();
      if (saved.steps?.includes(name)) return;
      // Somebody who was here before counting began took theirs long ago.
      if (saved.first === '' || saved.first === undefined) return;
      const after = number(this.today()) - number(saved.first);
      const when = after <= 0 ? 'first-day' : after < 7 ? 'first-week' : 'later';
      if (!known(COUNTS.step, name, when)) return;
      saved.steps = [...(saved.steps ?? []), name];
      this.save(saved);
      this.happen('step', name, when);
      this.add('step', name, when, true);
    });
  }

  /** Something went wrong. Counted once a day for each kind and message. */
  problem(kind: string, about: { message?: string; place?: string } = {}): void {
    this.quietly(() => {
      if (this.level === 'off' || !contract.problems.names.includes(kind)) return;
      this.happen('problem', kind, '');
      const told = contract.problems.described.includes(kind) ? about : {};
      const key = `problem ${kind} ${told.message ?? ''} ${told.place ?? ''}`;
      if (!this.first(key)) return;
      this.current().problems.push({ kind, ...told });
      this.wait();
    });
  }

  /** Something only the details have. */
  detail(kind: string, name: string, value = '', seconds?: number): void {
    this.quietly(() => {
      if (this.level !== 'details' || !known(EVENTS[kind], name, value)) return;
      this.happen(kind, name, value, seconds);
    });
  }

  /** The page is going away. What is waiting goes with it. */
  leave(): void {
    this.quietly(() => this.flush(true));
  }

  get on(): boolean {
    return this.level !== 'off';
  }

  /** Whether details are being kept, for work only they need. */
  get detailed(): boolean {
    return this.level === 'details';
  }

  // ── What was chosen ────────────────────────────────────────────────────

  /** What is being sent now, and why it is nothing when it cannot be more. */
  state(): { choice: UsageChoice; stop: UsageStop | null; answered: boolean } {
    const saved = this.load();
    return { choice: this.levelIn(saved), stop: this.setup?.stop ?? null, answered: saved.choice !== undefined };
  }

  /**
   * Whether to put the question.
   *
   * The app asks from the first time it opens, because it sends nothing until
   * there is an answer. The website asks somebody who came back another day.
   */
  shouldAsk(): boolean {
    const saved = this.load();
    return this.setup !== null && this.setup.stop === null && saved.choice === undefined
      && (saved.asked ?? 0) < MOST_ASKS && (this.setup.route === 'app' || (saved.days ?? 0) >= 2);
  }

  asked(): void {
    this.quietly(() => {
      const saved = this.load();
      this.save({ ...saved, asked: (saved.asked ?? 0) + 1 });
    });
  }

  /** Take an answer, from the question, the settings or a link. */
  choose(choice: UsageChoice): void {
    this.quietly(() => {
      const saved = this.load();
      const was = this.levelIn(saved);
      if (choice !== 'details' && saved.install !== undefined) {
        saved.forget = [...(saved.forget ?? []), saved.install];
        delete saved.install;
        this.happenings = [];
      }
      if (choice === 'details') saved.install ??= this.host.newId();
      if (choice === 'off') {
        // Nothing about the person is kept either, only that they said no.
        this.report = null;
        this.seen.clear();
        this.save({ choice, ...(saved.forget ? { forget: saved.forget } : {}) });
      } else {
        this.save({ ...saved, choice });
      }
      this.level = this.levelIn(this.load());
      this.sendForgets();
      if (was === 'off' && choice !== 'off' && this.setup?.stop === null) this.visit('direct');
    });
  }

  // ── Inside ─────────────────────────────────────────────────────────────

  private levelIn(saved: Saved): UsageChoice {
    if (this.setup === null || this.setup.stop !== null) return 'off';
    return saved.choice ?? (this.setup.route === 'web' ? 'counts' : 'off');
  }

  private today(): string {
    return dayOf(this.host.now());
  }

  /** Counts today, once, and says whether this is somebody new. */
  private visit(source: string): void {
    const day = this.today();
    const saved = this.load();
    this.day = day;
    if (saved.last === day) {
      for (const key of saved.sent ?? []) this.seen.add(key);
      return;
    }
    const isNew = saved.first === undefined && !this.setup!.usedBefore;
    const { last } = saved;
    saved.first ??= isNew ? day : '';
    saved.last = day;
    saved.days = (saved.days ?? 0) + 1;
    saved.sent = [];
    this.save(saved);
    this.seen.clear();
    this.count('visit', source, isNew ? 'new' : 'back');
    if (last === undefined || weekOf(last) !== weekOf(day)) this.count('first', 'week');
    if (last === undefined || last.slice(0, 7) !== day.slice(0, 7)) this.count('first', 'month');
    if (!isNew) this.step('returned');
  }

  private add(kind: string, name: string, value: string, again: boolean): void {
    if (!again && !this.first(`${kind} ${name} ${value}`)) return;
    this.current().counts.push(value === '' ? [kind, name] : [kind, name, value]);
    this.wait();
  }

  /** Whether this is the first of its kind today. */
  private first(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }

  private current(): Report {
    return this.report ??= { day: this.day || this.today(), counts: [], problems: [] };
  }

  private happen(kind: string, name: string, value: string, seconds?: number): void {
    if (this.level !== 'details' || this.happened >= MOST_EVENTS) return;
    this.happened++;
    const now = this.host.now();
    this.happenings.push({
      time: `${now.toISOString().slice(0, 19)}Z`,
      hour: now.getHours(),
      weekday: now.getDay() || 7,
      kind, name,
      ...(value === '' ? {} : { value }),
      ...(seconds === undefined ? {} : { seconds: Math.round(Math.min(seconds, contract.limits.seconds)) }),
    });
    this.wait();
  }

  private wait(): void {
    if (this.waiting) return;
    this.waiting = true;
    this.host.later(() => { this.waiting = false; this.quietly(() => this.flush(false)); }, WAIT_MS);
  }

  private flush(leaving: boolean): void {
    const { report, setup } = this;
    if (setup === null || (report === null && this.happenings.length === 0)) return;
    // Kept until there is a network, as long as the page is open.
    if (!leaving && !this.host.online()) { this.wait(); return; }
    this.report = null;
    const events = this.happenings.splice(0);

    // Read again: another tab may have counted the same things, or been told no.
    const saved = this.load();
    this.level = this.levelIn(saved);
    if (this.level === 'off') return;
    const out: [string, string][] = [];
    const { version, route, browser, system } = setup;
    if (report !== null) {
      const done = new Set(saved.last === report.day ? saved.sent : []);
      const counts = report.counts.filter((c) => c[0] === 'stay' || c[0] === 'step' || !done.has(keyOf(c)));
      const problems = report.problems.filter((p) => !done.has(problemKey(p)));
      if (saved.last === report.day) {
        saved.sent = [...done, ...counts.filter((c) => c[0] !== 'stay' && c[0] !== 'step').map(keyOf), ...problems.map(problemKey)];
        this.save(saved);
      }
      if (counts.length + problems.length > 0) {
        out.push(['/v1/counts', JSON.stringify({ day: report.day, version, route, browser, system, counts, problems })]);
      }
    }
    if (this.level === 'details' && saved.install !== undefined) {
      for (let at = 0; at < events.length; at += contract.limits.events) {
        out.push(['/v1/events', JSON.stringify({ install: saved.install, version, route, browser, system, events: events.slice(at, at + contract.limits.events) })]);
      }
    }
    // The app's window takes its requests with it when it closes, so what is
    // left goes out the next time it opens.
    if (leaving && route === 'app') this.save({ ...this.load(), kept: out });
    else for (const [path, body] of out) void this.host.send(path, body, leaving);

    // A show that runs past midnight is there on the next day too.
    if (this.today() !== this.day && !leaving) this.visit('direct');
  }

  private sendForgets(): void {
    for (const install of this.load().forget ?? []) {
      void this.host.send('/v1/forget', JSON.stringify({ install }), false).then((arrived) => {
        if (!arrived) return;   // tried again the next time gobo opens
        const saved = this.load();
        const left = (saved.forget ?? []).filter((id) => id !== install);
        if (left.length > 0) saved.forget = left; else delete saved.forget;
        this.save(saved);
      });
    }
  }

  private load(): Saved {
    try {
      const saved: unknown = JSON.parse(this.host.read() ?? '{}');
      return typeof saved === 'object' && saved !== null && !Array.isArray(saved) ? saved as Saved : {};
    } catch {
      return {};
    }
  }

  private save(saved: Saved): void {
    try { this.host.write(JSON.stringify(saved)); } catch { /* counted again next time */ }
  }

  /** Nothing in here may reach the person, or the scene. */
  private quietly(run: () => void): void {
    try { run(); } catch { /* not worth a word */ }
  }
}

const keyOf = (c: string[]): string => `${c[0]} ${c[1]} ${c[2] ?? ''}`;
const problemKey = (p: Problem): string => `problem ${p.kind} ${p.message ?? ''} ${p.place ?? ''}`;
