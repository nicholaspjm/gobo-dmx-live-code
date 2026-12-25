/**
 * The desktop app's decisions, without Electron. What only a running app can
 * show (the menu's shortcuts, the message box, quitting) is not covered here.
 */

import { describe, it, expect } from 'vitest';
import type { MenuItemConstructorOptions, SerialPort } from 'electron';

import { AWAKE_AFTER_DARK_MS, createAwake } from './awake.js';
import { menuTemplate } from './menu.js';
import { isGobo, portTakenPage, stopCommand } from './port-taken.js';
import { choosePort, portLabel } from './serial-ports.js';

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
    expect(all).toContain('editMenu');
    expect(all).toContain('togglefullscreen');
    expect(all).toContain(platform === 'darwin' ? 'appMenu' : 'quit');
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

  it.each(['darwin', 'win32', 'linux'])('gives the command that stops the connector on %s', (platform) => {
    const page = portTakenPage(platform, true, 'http://localhost:3001/retry', 'https://gobolive.cc/').join('\n');
    expect(page).toContain(stopCommand(platform));
    expect(page).toContain('href="http://localhost:3001/retry"');
  });

  it('does not tell anyone to stop a connector that is not there', () => {
    const page = portTakenPage('darwin', false, 'http://localhost:3001/retry', 'https://gobolive.cc/').join('\n');
    expect(page).not.toContain('pkill');
    expect(page).toContain('try again');
  });
});
