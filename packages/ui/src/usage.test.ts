import { beforeEach, describe, expect, it } from 'vitest';

import contract from './usage-contract.json';
import { dayOf, Usage, type UsageHost, type UsageSetup } from './usage.js';

/** A browser with a clock, storage and a network, all of them made up. */
class World implements UsageHost {
  stored: string | null = null;
  time = new Date(2026, 11, 30, 20, 15);          // a Wednesday evening
  connected = true;
  arrives = true;
  sent: { path: string; body: any; leaving: boolean }[] = [];
  private due: (() => void)[] = [];
  private ids = 0;

  read = (): string | null => this.stored;
  write = (v: string): void => { this.stored = v; };
  now = (): Date => new Date(this.time);
  online = (): boolean => this.connected;
  later = (run: () => void): void => { this.due.push(run); };
  newId = (): string => `00000000-0000-4000-8000-00000000000${++this.ids}`;
  send = (path: string, body: string, leaving: boolean): Promise<boolean> => {
    this.sent.push({ path, body: JSON.parse(body), leaving });
    return Promise.resolve(this.arrives);
  };

  /** Let the wait before sending pass. */
  wait(): void { for (const run of this.due.splice(0)) run(); }
  days(n: number): void { this.time.setDate(this.time.getDate() + n); }
  counts(): string[][] { return this.sent.filter((s) => s.path === '/v1/counts').flatMap((s) => s.body.counts); }
  events(): any[] { return this.sent.filter((s) => s.path === '/v1/events').flatMap((s) => s.body.events); }
  saved(): any { return JSON.parse(this.stored ?? '{}'); }
}

const SETUP: UsageSetup = {
  version: '0.11.0', route: 'web', browser: 'chrome', system: 'mac',
  stop: null, source: 'github', usedBefore: false, offAtInstall: false,
};

let world: World;
beforeEach(() => { world = new World(); });

/** gobo opened in this world. */
function open(setup: Partial<UsageSetup> = {}): Usage {
  const usage = new Usage(world);
  usage.start({ ...SETUP, ...setup });
  return usage;
}

/** Everything gobo might ever say, said at once. */
function sayEverything(usage: Usage): void {
  for (const [kind, rule] of Object.entries(contract.counts)) {
    for (const name of rule.names) {
      for (const value of (rule as { values?: string[] }).values ?? ['']) usage.count(kind, name, value);
    }
  }
  for (const kind of contract.problems.names) usage.problem(kind, { message: 'TypeError', place: 'index.js:1:2' });
  for (const name of contract.counts.step.names) usage.step(name);
  for (const name of contract.events.function.names) usage.detail('function', name);
}

describe('when nothing is sent', () => {
  it.each(['asked-not-to', 'robot', 'elsewhere'] as const)('sends nothing at all when it is %s, whatever was chosen', (stop) => {
    world.stored = JSON.stringify({ choice: 'details', install: 'x' });
    const usage = open({ stop });
    sayEverything(usage);
    usage.choose('details');
    sayEverything(usage);
    world.wait();
    usage.leave();
    expect(world.sent).toEqual([]);
    expect(usage.shouldAsk()).toBe(false);
  });

  it('sends nothing from the app until somebody says yes', () => {
    const usage = open({ route: 'app' });
    sayEverything(usage);
    world.wait();
    usage.leave();
    expect(world.sent).toEqual([]);
    expect(world.saved().kept).toBeUndefined();
    usage.choose('details');
    world.wait();
    expect(world.counts()).toContainEqual(['visit', 'direct', 'new']);
  });

  it('sends nothing after a no, and keeps only the no', () => {
    const usage = open();
    world.wait();
    world.sent = [];
    usage.count('use', 'run');
    usage.choose('off');
    sayEverything(usage);
    world.wait();
    usage.leave();
    expect(world.sent).toEqual([]);
    expect(world.saved()).toEqual({ choice: 'off' });
    expect(open().on).toBe(false);
  });

  it('follows an off in another tab', () => {
    const usage = open();
    usage.count('use', 'run');
    new Usage(world).choose('off');
    world.wait();
    usage.count('use', 'stop');
    world.wait();
    expect(world.sent).toEqual([]);
  });

  it('does not ask when the installer turned it off, and remembers after an update', () => {
    const usage = open({ route: 'app', offAtInstall: true });
    expect(usage.shouldAsk()).toBe(false);
    expect(open({ route: 'app' }).shouldAsk()).toBe(false);
    usage.choose('details');
    expect(open({ route: 'app', offAtInstall: true }).detailed).toBe(true);
  });
});

describe('counts', () => {
  it('carry the day, the version and the kind of browser, and no ID', () => {
    open();
    world.wait();
    expect(world.sent).toEqual([{
      path: '/v1/counts', leaving: false,
      body: {
        day: '2026-12-30', version: '0.11.0', route: 'web', browser: 'chrome', system: 'mac',
        counts: [['visit', 'github', 'new'], ['first', 'week'], ['first', 'month']], problems: [],
      },
    }]);
    expect(world.stored).not.toContain('install');
  });

  it('are once a day, over reloads and tabs', () => {
    const first = open();
    const second = open();
    for (const usage of [first, second, first]) usage.count('use', 'run');
    world.wait();
    open().count('use', 'run');
    world.wait();
    expect(world.counts().filter(([, name]) => name === 'run')).toHaveLength(1);
    expect(world.counts().filter(([kind]) => kind === 'visit')).toHaveLength(1);
    world.days(1);
    open().count('use', 'run');
    world.wait();
    expect(world.counts().filter(([, name]) => name === 'run')).toHaveLength(2);
  });

  it('drop whatever is not in the contract', () => {
    const usage = open();
    world.wait();
    world.sent = [];
    usage.count('use', 'my scene.js');
    usage.count('search', 'everything', 'pink floyd');
    usage.count('visit', 'https://example.com/#secret', 'new');
    usage.count('nothing', 'run');
    usage.count('constructor', 'name');
    usage.problem('fixture(1, "venue")');
    world.wait();
    expect(world.sent).toEqual([]);
  });

  it('give a message only for faults in gobo itself', () => {
    const usage = open();
    usage.problem('scene-name', { message: 'secretLamp is not defined', place: 'x.js:1' });
    usage.problem('crash', { message: 'TypeError', place: 'index.js:3:4' });
    world.wait();
    expect(world.sent.flatMap((s) => s.body.problems)).toEqual([
      { kind: 'scene-name' }, { kind: 'crash', message: 'TypeError', place: 'index.js:3:4' },
    ]);
  });

  it('know the first visit of a week and of a month', () => {
    open(); world.wait();
    world.days(1); world.sent = []; open(); world.wait();          // Thursday
    expect(world.counts()).toEqual([['visit', 'github', 'back'], ['step', 'returned', 'first-week']]);
    world.days(1); world.sent = []; open(); world.wait();          // 1 January
    expect(world.counts()).toEqual([['visit', 'github', 'back'], ['first', 'month']]);
    world.days(3); world.sent = []; open(); world.wait();          // Monday
    expect(world.counts()).toEqual([['visit', 'github', 'back'], ['first', 'week']]);
  });

  it('are kept while there is no network, and tried once', async () => {
    const usage = open();
    world.connected = false;
    world.wait(); world.wait();
    expect(world.sent).toEqual([]);
    world.connected = true;
    world.arrives = false;
    world.wait();
    expect(world.sent).toHaveLength(1);
    await Promise.resolve();
    world.wait();
    usage.leave();
    expect(world.sent).toHaveLength(1);
  });

  it('go with the page on the website, and wait for the next start in the app', () => {
    const web = open();
    web.leave();
    expect(world.sent.map((s) => s.leaving)).toEqual([true]);

    world = new World();
    const app = open({ route: 'app' });
    app.choose('details');
    app.leave();
    expect(world.sent).toEqual([]);
    open({ route: 'app' });
    expect(world.sent.map((s) => s.path)).toEqual(['/v1/counts', '/v1/events']);
    expect(world.saved().kept).toBeUndefined();
  });

  it('count a day that begins while gobo is open', () => {
    const usage = open();
    world.wait();
    world.days(1);
    usage.count('use', 'cue');
    world.wait(); world.wait();
    expect(world.counts().filter(([kind]) => kind === 'visit')).toEqual([['visit', 'github', 'new'], ['visit', 'direct', 'back']]);
  });
});

describe('first steps', () => {
  it('are counted once ever, with how long after the first visit', () => {
    open().step('ran');
    world.wait();
    world.days(3);
    const usage = open();
    usage.step('ran');
    usage.step('sent');
    world.wait();
    world.days(30);
    open().step('edited');
    world.wait();
    expect(world.counts().filter(([kind]) => kind === 'step')).toEqual([
      ['step', 'ran', 'first-day'], ['step', 'returned', 'first-week'], ['step', 'sent', 'first-week'], ['step', 'edited', 'later'],
    ]);
  });

  it('are not counted for somebody who used gobo before it counted', () => {
    const usage = open({ usedBefore: true });
    usage.step('ran');
    world.wait();
    expect(world.counts()[0]).toEqual(['visit', 'github', 'back']);
    expect(world.counts().filter(([kind]) => kind === 'step')).toEqual([]);
  });
});

describe('details', () => {
  it('are nothing until a yes, then carry the time and a random ID', () => {
    const usage = open();
    usage.detail('function', 'fixture');
    world.wait();
    expect(world.events()).toEqual([]);
    usage.choose('details');
    usage.detail('function', 'fixture');
    usage.detail('session', 'close', '', 61.6);
    usage.detail('function', 'myVenue');
    world.wait();
    const { body } = world.sent.find((s) => s.path === '/v1/events')!;
    expect(body.install).toBe('00000000-0000-4000-8000-000000000001');
    expect(body.events).toEqual([
      { time: `${world.time.toISOString().slice(0, 19)}Z`, hour: 20, weekday: 3, kind: 'function', name: 'fixture' },
      { time: `${world.time.toISOString().slice(0, 19)}Z`, hour: 20, weekday: 3, kind: 'session', name: 'close', seconds: 62 },
    ]);
  });

  it('are deleted when they are turned off, and asked again if that did not arrive', async () => {
    const usage = open();
    usage.choose('details');
    usage.detail('function', 'fixture');
    world.arrives = false;
    usage.choose('counts');
    await Promise.resolve();
    expect(world.sent.at(-1)).toMatchObject({ path: '/v1/forget', body: { install: '00000000-0000-4000-8000-000000000001' } });
    world.wait();
    expect(world.events()).toEqual([]);
    expect(world.saved().install).toBeUndefined();

    world.sent = [];
    world.arrives = true;
    open();
    await Promise.resolve(); await Promise.resolve();
    expect(world.sent[0].path).toBe('/v1/forget');
    expect(world.saved().forget).toBeUndefined();
    usage.choose('details');
    expect(world.saved().install).not.toBe('00000000-0000-4000-8000-000000000001');
  });

  it('fit the size of a report and stop at a limit', () => {
    const usage = open();
    usage.choose('details');
    for (let i = 0; i < 5_000; i++) usage.detail('run', 'cue', 'ok');
    world.wait();
    const reports = world.sent.filter((s) => s.path === '/v1/events');
    expect(reports.length).toBe(5);
    for (const r of reports) expect(r.body.events.length).toBeLessThanOrEqual(contract.limits.events);
  });
});

describe('the question', () => {
  it('waits for a second day on the website, and is put three times at most', () => {
    expect(open().shouldAsk()).toBe(false);
    world.days(1);
    for (let i = 0; i < 3; i++) {
      const usage = open();
      expect(usage.shouldAsk()).toBe(true);
      usage.asked();
    }
    expect(open().shouldAsk()).toBe(false);
  });

  it('is put at once in the app, and never after an answer', () => {
    const usage = open({ route: 'app' });
    expect(usage.shouldAsk()).toBe(true);
    usage.choose('off');
    expect(usage.shouldAsk()).toBe(false);
  });
});

describe('in a browser that will not help', () => {
  it('never throws', () => {
    const broken = new Usage({
      read: () => 'not json', write: () => { throw new Error('full'); }, now: () => new Date(),
      online: () => true, later: (run) => run(), send: () => Promise.resolve(false), newId: () => { throw new Error('no'); },
    });
    expect(() => {
      broken.start(SETUP);
      sayEverything(broken);
      broken.choose('details');
      broken.leave();
    }).not.toThrow();
  });
});

it('a day is the one on the wall', () => {
  expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
});
