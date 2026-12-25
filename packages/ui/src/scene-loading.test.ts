import { describe, it, expect } from 'vitest';

import {
  fateOfRunning, landedLine, planLoad, type OnLoad, type RigNow, type SceneSource,
} from './scene-loading.js';

const SETTINGS: OnLoad[] = ['keep', 'run', 'stop'];
const SOURCES: SceneSource[] = ['example', 'file', 'link', 'new'];

describe('planLoad', () => {
  it('leaves the running scene alone by default', () => {
    for (const source of SOURCES) {
      expect(planLoad({ onLoad: 'keep', source, running: true })).toEqual({ stop: false, run: false });
    }
  });

  it('never runs a scene that came from a link or a file, whatever the setting', () => {
    for (const onLoad of SETTINGS) {
      for (const running of [true, false]) {
        expect(planLoad({ onLoad, source: 'link', running }).run).toBe(false);
        expect(planLoad({ onLoad, source: 'file', running }).run).toBe(false);
      }
    }
  });

  it('does not run a blank scene, which would put the lights out', () => {
    expect(planLoad({ onLoad: 'run', source: 'new', running: true })).toEqual({ stop: false, run: false });
  });

  it('starts an example at once when asked to', () => {
    expect(planLoad({ onLoad: 'run', source: 'example', running: false }).run).toBe(true);
    expect(planLoad({ onLoad: 'run', source: 'example', running: true })).toEqual({ stop: false, run: true });
  });

  // Under "freeze last frame" a second stop is the blackout, so stopping a rig
  // that is already stopped would darken a look somebody is holding.
  it('only stops a rig that is running', () => {
    for (const source of SOURCES) {
      expect(planLoad({ onLoad: 'stop', source, running: true }).stop).toBe(true);
      expect(planLoad({ onLoad: 'stop', source, running: false }).stop).toBe(false);
    }
  });
});

describe('what the person is told', () => {
  it('says what becomes of the lights, before', () => {
    expect(fateOfRunning({ stop: false, run: false })).toMatch(/carries on until you run/);
    expect(fateOfRunning({ stop: true, run: false })).toMatch(/stops/);
    expect(fateOfRunning({ stop: false, run: true })).toMatch(/straight away/);
  });

  it('says which scene is lit, after', () => {
    const line = (rig: RigNow): string => landedLine('opened friday.js', 'ctrl+enter', rig);
    expect(line('dark')).toBe('opened friday.js · ctrl+enter to run');
    expect(line('running')).toMatch(/last scene runs until then/);
    expect(line('holding')).toMatch(/holds its last look/);
  });
});
