/**
 * The desktop app's decisions, without Electron. What only a running app can
 * show (the menu's shortcuts, the message box, quitting) is not covered here.
 */

import { join, sep } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { MenuItemConstructorOptions, SerialPort } from 'electron';

import { AWAKE_AFTER_DARK_MS, createAwake } from './awake.js';
import { AGAIN_MS, createComeback, createFrozen, isStopKey } from './frozen.js';
import { menuTemplate } from './menu.js';
import { pageFile } from './page-files.js';
import { isAllowed } from './permissions.js';
import { createTakeOver, isGobo, portTakenPage } from './port-taken.js';
import { choosePort, portLabel } from './serial-ports.js';
import { isMetaStop, runKey } from '../../ui/src/run-keys.js';

describe('choosing a serial port', () => {
  const box: SerialPort = { portId: 'a', portName: 'cu.usbserial-1', displayName: 'DMX USB PRO', vendorId: '1027', serialNumber: 'EN1' };
  const other: SerialPort = { portId: 'b', portName: 'cu.usbmodem2', vendorId: '9025' };
  const bluetooth: SerialPort = { portId: 'c', portName: 'cu.Bluetooth-Incoming-Port' };
  const never = (): Promise<number> => { throw new Error('asked'); };

  it('takes the only USB device without asking', async () => {
    expect(await choosePort([bluetooth, box], never)).toBe('a');
  });

  it('asks when there are two, and offers only those', async () => {
    let asked: string[] = [];
    const port = await choosePort([bluetooth, box, other], async (labels) => { asked = labels; return 1; });
    expect(asked).toEqual(['DMX USB PRO (EN1)', 'cu.usbmodem2']);
    expect(port).toBe('b');
  });

  it('chooses nothing when cancelled, or when there is nothing', async () => {
    expect(await choosePort([box, other], async (labels) => labels.length)).toBe('');
    expect(await choosePort([], never)).toBe('');
  });

  it('asks about a port that does not say it is USB, rather than opening it', async () => {
    expect(await choosePort([bluetooth], async () => 0)).toBe('c');
    await expect(choosePort([bluetooth], never)).rejects.toThrow('asked');
  });

  it('names a port by its device where it can', () => {
    expect(portLabel({ portId: 'd', portName: 'COM3', displayName: 'USB Serial Port' })).toBe('USB Serial Port (COM3)');
  });
});

describe('the menu', () => {
  const roles = (items: MenuItemConstructorOptions[]): string[] => items.flatMap((i) => [
    ...(i.role ? [i.role] : []),
    ...(Array.isArray(i.submenu) ? roles(i.submenu) : []),
  ]);

  it.each(['darwin', 'win32', 'linux'])('cannot drop the page mid-show on %s', (platform) => {
    const all = roles(menuTemplate(platform, true));
    // fileMenu and viewMenu bring Close and Reload with them, and windowMenu
    // brings Close outside macOS.
    for (const role of ['reload', 'forceReload', 'close', 'fileMenu', 'viewMenu', 'windowMenu']) {
      expect(all).not.toContain(role);
    }
    for (const role of ['undo', 'cut', 'copy', 'paste', 'selectAll']) expect(all).toContain(role);
    expect(all).toContain('togglefullscreen');
    expect(all).toContain('quit');
  });

  it('calls the app gobo in its own menu on a Mac', () => {
    const [own] = menuTemplate('darwin', true);
    const items = own.submenu as Array<{ role?: string; label?: string }>;
    expect(own.label).toBe('gobo');
    expect(items.filter((i) => ['about', 'hide', 'quit'].includes(i.role ?? '')).map((i) => i.label))
      .toEqual(['About gobo', 'Hide gobo', 'Quit gobo']);
  });

  it.each([['darwin', 'Shift+Command+Z'], ['win32', 'Control+Y']])('hands Redo to the editor on %s', (platform, keys) => {
    let asked = 0;
    const edit = menuTemplate(platform, true, () => { asked += 1; }).find((m) => m.label === 'Edit');
    const item = (edit?.submenu as Array<{ label?: string; accelerator?: string; click?: () => void }>).find((i) => i.label === 'Redo');
    expect(item?.accelerator).toBe(keys);
    item?.click?.();
    expect(asked).toBe(1);
  });

  it('keeps reload for development', () => {
    expect(roles(menuTemplate('darwin', false))).toContain('reload');
  });
});

describe('staying awake', () => {
  function harness() {
    const calls: string[] = [];
    let timer: { fn: () => void; ms: number } | null = null;
    const awake = createAwake({
      hold: () => { calls.push('hold'); return 7; },
      release: (id) => calls.push(`release ${id}`),
      setTimer: (fn, ms) => { timer = { fn, ms }; return 1; },
      clearTimer: () => { timer = null; },
    });
    return { calls, awake, timer: () => timer };
  }

  it('holds from the first light until the rig has been dark for a while', () => {
    const h = harness();
    h.awake(true);
    h.awake(false);
    expect(h.calls).toEqual(['hold']);
    expect(h.timer()?.ms).toBe(AWAKE_AFTER_DARK_MS);
    h.timer()?.fn();
    expect(h.calls).toEqual(['hold', 'release 7']);
  });

  it('does not let go between two looks', () => {
    const h = harness();
    h.awake(true);
    h.awake(false);
    h.awake(true);
    expect(h.timer()).toBeNull();
    expect(h.calls).toEqual(['hold']);
  });
});

describe('when the port is taken', () => {
  it('knows gobo by what it answers', () => {
    expect(isGobo('gobo bridge running')).toBe(true);
    expect(isGobo('<!DOCTYPE html><html><head><title>gobo</title>')).toBe(true);
    expect(isGobo('<title>Grafana</title>')).toBe(false);
    expect(isGobo('')).toBe(false);
  });

  it('asks for whatever else has it to be closed', () => {
    const page = portTakenPage('http://localhost:3001/retry').join('\n');
    expect(page).toContain('href="http://localhost:3001/retry"');
  });

  it('takes over once the connector has been gone for a while, and only once', async () => {
    const looks = [false, true, false, true, true, true, true];
    let started = 0;
    const look = createTakeOver({ isFree: async () => looks.shift() ?? true, start: async () => { started++; } });
    const said: boolean[] = [];
    for (let i = 0; i < 7; i++) said.push(await look());
    expect(said).toEqual([false, false, false, false, false, true, true]);
    expect(started).toBe(1);
  });

  it('goes on looking when starting fails', async () => {
    let tries = 0;
    const look = createTakeOver({
      isFree: async () => true,
      start: async () => { if (++tries === 1) throw new Error('taken'); },
    });
    for (let i = 0; i < 5; i++) expect(await look()).toBe(false);
    expect(await look()).toBe(true);
  });
});

describe('the files the window is shown', () => {
  const ui = join('/apps', 'gobo', 'ui');
  const file = (url: string): string | null | undefined => pageFile(ui, url, 'http://localhost:3001');

  it('finds the page and what goes with it', () => {
    expect(file('http://localhost:3001/')).toBe(join(ui, 'index.html'));
    expect(file('http://localhost:3001/assets/main.js?x=1#y')).toBe(join(ui, 'assets', 'main.js'));
  });

  it('leaves every other address to the network', () => {
    expect(file('http://localhost:3000/')).toBeUndefined();
    expect(file('http://127.0.0.1:3001/')).toBeUndefined();
  });

  it('gives nothing from outside the folder', () => {
    for (const path of ['/..%2f..%2fetc/passwd', '/%2e%2e/%2e%2e/x', '/..%2fui-old/a', '/%00', '/%']) {
      const got = file(`http://localhost:3001${path}`);
      expect(got === null || got?.startsWith(ui + sep), path).toBe(true);
    }
    expect(file('http://localhost:3001/..%2f..%2fetc/passwd')).toBeNull();
    expect(file('http://localhost:3001/..%2fui-old/a')).toBeNull();
  });
});

describe('a page that has stopped answering', () => {
  const never = (): Promise<unknown> => new Promise(() => {});

  function harness(answers: () => Promise<unknown>, ask: () => Promise<boolean> = async () => true) {
    const seen = { asked: 0, ended: 0 };
    const frozen = createFrozen({
      answers,
      ask: () => { seen.asked++; return ask(); },
      end: () => { seen.ended++; },
    }, 20);
    return { frozen, seen };
  }

  it('is ended by the stop key, without a question', async () => {
    const { frozen, seen } = harness(never);
    await frozen.stopPressed();
    expect(seen).toEqual({ asked: 0, ended: 1 });
  });

  it('is left alone while it answers, or is on its way out', async () => {
    for (const answers of [async () => 0, async () => { throw new Error('gone'); }]) {
      const { frozen, seen } = harness(answers);
      await frozen.stopPressed();
      expect(seen.ended).toBe(0);
    }
  });

  it('is ended once, however often the key is pressed', async () => {
    const { frozen, seen } = harness(never);
    await Promise.all([frozen.stopPressed(), frozen.stopPressed(), frozen.stopPressed()]);
    expect(seen.ended).toBe(1);
  });

  it('asks after any other key, one question at a time', async () => {
    let answer: (yes: boolean) => void = () => {};
    const { frozen, seen } = harness(never, () => new Promise((done) => { answer = done; }));
    const first = frozen.unresponsive();
    await frozen.unresponsive();
    expect(seen).toEqual({ asked: 1, ended: 0 });
    answer(false);
    await first;
    expect(seen.ended).toBe(0);
    const second = frozen.unresponsive();
    answer(true);
    await second;
    expect(seen).toEqual({ asked: 2, ended: 1 });
  });

  it('comes back, but not over and over', () => {
    let now = 0;
    const comeback = createComeback(() => now);
    expect(comeback()).toBe(true);
    now += AGAIN_MS - 1;
    expect(comeback()).toBe(false);
    now += AGAIN_MS;
    expect(comeback()).toBe(true);
  });

  it('always puts the editor back after a page somebody ended', () => {
    let now = 0;
    const comeback = createComeback(() => now);
    expect(comeback(true)).toBe(true);
    now += 1;
    expect(comeback(true)).toBe(true);
    // One that then stops by itself still counts from its own first time.
    now += 1;
    expect(comeback()).toBe(true);
    now += 1;
    expect(comeback()).toBe(false);
  });

  it('knows the same stop keys as the page', () => {
    const keys = [['.', 'Period'], [' ', 'Space'], ['≥', 'Period'], ['\u00a0', 'Space'], ['Enter', 'Enter'], ['a', 'KeyA']];
    for (const [key, code] of keys) {
      for (let held = 0; held < 8; held++) {
        const [control, alt, meta] = [1, 2, 4].map((bit) => (held & bit) !== 0);
        const press = { key, code, ctrlKey: control, altKey: alt, metaKey: meta, repeat: false };
        expect(isStopKey({ type: 'keyDown', key, code, control, alt, meta }), JSON.stringify(press))
          .toBe(runKey(press) === 'stop' || isMetaStop(press));
      }
    }
    expect(isStopKey({ type: 'keyUp', key: '.', code: 'Period', control: true, alt: false, meta: false })).toBe(false);
  });
});

describe('what the page may use', () => {
  it('allows what gobo uses', () => {
    for (const name of ['midi', 'midiSysex', 'serial', 'clipboard-sanitized-write', 'fileSystem', 'screen-wake-lock', 'fullscreen']) {
      expect(isAllowed(name), name).toBe(true);
    }
  });

  it('refuses the rest, a name it has never heard of included', () => {
    for (const name of ['media', 'display-capture', 'geolocation', 'notifications', 'clipboard-read', 'local-fonts', 'hid', 'usb', 'unknown', 'new-in-a-later-version']) {
      expect(isAllowed(name), name).toBe(false);
    }
  });
});
