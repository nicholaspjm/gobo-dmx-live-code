import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import contract from './usage-contract.json';
import { EXAMPLES } from './examples.js';
import { HELP_ENTRIES } from './help-data.js';
import type { Settings } from './settings.js';
import { THEME_LIST } from './themes.js';
import type { Usage } from './usage.js';
import { noteFailedRun, noteRun, noteSettings, OutputWatch, searchNote } from './usage-scene.js';

function fake(detailed = false): { usage: Usage; said: string[] } {
  const said: string[] = [];
  const say = (what: string) => (...a: unknown[]): void => { said.push([what, ...a].join(' ')); };
  return { said, usage: { detailed, count: say('count'), step: say('step'), problem: say('problem'), detail: say('detail') } as unknown as Usage };
}

describe('a run', () => {
  it('is a first step, and an edit when the scene changed', () => {
    const { usage, said } = fake();
    noteRun(usage, { kind: 'edited', code: 'fixture(1)', theme: 'ember', rig: true });
    expect(said).toEqual(['count use run', 'count theme ember', 'count use my-rig', 'step ran', 'step edited']);
  });
  it('says which functions only with details on', () => {
    const { usage, said } = fake(true);
    noteRun(usage, { kind: 'new', code: 'fixture(1).dim(1)', theme: 'ember', rig: false });
    expect(said.slice(-3)).toEqual(['detail run new ok', 'detail function fixture', 'detail function .dim']);
  });
  it('that failed says a kind and never the message', () => {
    const { usage, said } = fake(true);
    noteFailedRun(usage, 'same', 'myVenue is not defined', false);
    expect(said).toEqual(['problem scene-name', 'detail run same error']);
  });
});

describe('an output', () => {
  const now = { running: true, id: 'artnet', delivered: false, failing: false };
  it('is sent once light gets out', () => {
    const { usage, said } = fake();
    new OutputWatch(usage).look({ ...now, delivered: true }, 0);
    expect(said).toEqual(['step output', 'count output artnet sent', 'step sent']);
  });
  it('is waiting after five minutes, or when somebody gives up on it', () => {
    const { usage, said } = fake();
    const watch = new OutputWatch(usage);
    watch.look(now, 0);
    watch.leave(5_000);
    expect(said).not.toContain('count output artnet waiting');
    watch.leave(20_000);
    expect(said).toContain('count output artnet waiting');
    said.length = 0;
    watch.look(now, 300_000);
    expect(said).toContain('count output artnet waiting');
  });
  it('is nothing while no scene runs, and mock() is no light', () => {
    const { usage, said } = fake();
    const watch = new OutputWatch(usage);
    watch.look({ ...now, running: false }, 0);
    watch.leave(999_999);
    expect(said).toEqual([]);
    watch.look({ ...now, id: 'mock', delivered: true }, 0);
    expect(said).toEqual(['count output mock sent']);
  });
});

describe('a search', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it('is counted once the typing stops', () => {
    const { usage, said } = fake();
    const note = searchNote(usage);
    note('docs', true); note('docs', true); note('fixtures', false);
    vi.advanceTimersByTime(2_000);
    expect(said).toEqual(['count search lights empty']);
  });
});

it('settings say only what changed, in words of the contract', () => {
  const { usage, said } = fake();
  const a = { font: 'default', fontSize: 13, panelSide: 'right', stopAction: 'blackout', onLoad: 'keep', autosave: true } as Settings;
  noteSettings(usage, a, { ...a, fontSize: 18, font: 'fira', autosave: false } as Settings);
  expect(said).toEqual(['detail setting font other', 'detail setting font-size 18', 'detail setting autosave off']);
});

describe('the contract', () => {
  it('knows every bundled scene and theme', () => {
    expect([...contract.counts.example.names].sort()).toEqual(EXAMPLES.map((e) => e.id).sort());
    expect([...contract.counts.theme.names].sort()).toEqual(THEME_LIST.map((t) => t.id).sort());
  });
  it('knows every function in the docs', () => {
    const known = new Set(contract.events.function.names);
    const names = HELP_ENTRIES.map((e) => (e.context !== 'command' ? `.${e.label}` : e.label));
    // The shortcuts have entries too, and are no word in a scene.
    expect(names.filter((n) => !known.has(n) && !n.includes('+'))).toEqual([]);
  });
  // A name that is not in the list is dropped without a word, so a typo would
  // only show as a number that never moves.
  it('has every name the code counts', () => {
    const here = new URL('.', import.meta.url);
    const missing: string[] = [];
    let seen = 0;
    for (const file of readdirSync(here).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))) {
      const text = readFileSync(new URL(file, here), 'utf8');
      for (const [, call, kind, name] of text.matchAll(/usage\.(count|step|problem|detail)\('([\w-]+)'(?:, '([\w-]+)')?/g)) {
        seen++;
        const names: Record<string, string[] | undefined> = {
          count: (contract.counts as Record<string, { names: string[] }>)[kind]?.names,
          step: contract.counts.step.names,
          problem: contract.problems.names,
          detail: (contract.events as Record<string, { names?: string[] }>)[kind]?.names ?? Object.keys(contract.events.setting.choices),
        };
        const word = call === 'count' || call === 'detail' ? name : kind;
        if (names[call] === undefined || (word !== undefined && !names[call].includes(word))) missing.push(`${file}: ${call} ${kind} ${name ?? ''}`);
      }
    }
    expect(missing).toEqual([]);
    expect(seen).toBeGreaterThan(40);
  });
});
