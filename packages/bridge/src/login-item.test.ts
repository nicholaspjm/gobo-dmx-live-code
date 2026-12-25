import { describe, it, expect } from 'vitest';
import {
  dropLoginItem, ensureLoginItem, loginItemBody, loginItemPath, repointLoginItem, type LoginItemSystem,
} from './login-item.js';

/** A computer with a few files, where systemctl can be made to fail. */
function computer(systemctlError: string | null = null) {
  const files = new Map<string, string>();
  const ran: string[] = [];
  const sys: LoginItemSystem = {
    read: (path) => files.get(path) ?? null,
    write: (path, body) => void files.set(path, body),
    remove: (path) => void files.delete(path),
    systemctl: (...args) => { ran.push(args.join(' ')); return systemctlError; },
  };
  return { files, ran, sys };
}

const exes: Record<string, [string, string]> = {
  darwin: ['/Users/x/Downloads/gobo-connector-macos', '/Users/x/bin & tools/gobo-connector-macos'],
  linux: ['/home/x/Downloads/gobo-connector-linux', '/home/x/My Apps/gobo 100%/gobo-connector-linux'],
  win32: ['C:\\Users\\x\\Downloads\\gobo-connector-windows.exe', 'C:\\My Tools\\gobo-connector-windows.exe'],
};

describe.each(Object.entries(exes))('the login item on %s', (platform, [first, second]) => {
  const home = platform === 'win32' ? 'C:\\Users\\x' : '/home/x';

  it('is written once and then left alone', () => {
    const c = computer();
    expect(ensureLoginItem(platform, home, first, c.sys)).toEqual({ did: 'installed' });
    expect(ensureLoginItem(platform, home, first, c.sys)).toEqual({ did: 'nothing' });
  });

  it('follows the connector when it is moved, keeping what was added by hand', () => {
    const c = computer();
    ensureLoginItem(platform, home, first, c.sys);
    const path = loginItemPath(platform, home);
    const added = c.files.get(path)!.replace(
      platform === 'darwin' ? '<string>--no-open</string>' : '--no-open',
      platform === 'darwin' ? '<string>--no-open</string><string>--lan</string>' : '--no-open --lan',
    );
    c.files.set(path, added);
    expect(ensureLoginItem(platform, home, second, c.sys)).toEqual({ did: 'repointed' });
    const now = c.files.get(path)!;
    expect(now).toContain('--lan');
    expect(now).not.toContain('Downloads');
    expect(ensureLoginItem(platform, home, second, c.sys)).toEqual({ did: 'nothing' });
  });

  it('is left alone when it is not a file this can read', () => {
    expect(repointLoginItem(platform, 'something else entirely', first)).toBeNull();
  });
});

describe('escaping the path', () => {
  it('makes a plist that parses', () => {
    expect(loginItemBody('darwin', '/a & b/<c>')).toContain('<string>/a &amp; b/&lt;c&gt;</string>');
  });

  it('makes a unit that systemd reads as one word', () => {
    expect(loginItemBody('linux', '/home/x/My Apps/100%')).toContain('ExecStart="/home/x/My Apps/100%%" --no-install');
  });
});

describe('systemd', () => {
  const home = '/home/x';
  const [exe] = exes.linux;

  it('is told to start the unit at login', () => {
    const c = computer();
    ensureLoginItem('linux', home, exe, c.sys);
    expect(c.ran).toEqual(['daemon-reload', 'enable gobo-connector.service']);
  });

  it('leaves no file behind when it will not, so the next run tries again', () => {
    const c = computer('no user manager');
    expect(ensureLoginItem('linux', home, exe, c.sys)).toEqual({ did: 'failed', why: 'no user manager' });
    expect(c.files.size).toBe(0);
  });

  it('finishes the job for a unit an earlier version wrote and never enabled', () => {
    const c = computer();
    const spaced = exes.linux[1];
    c.files.set(loginItemPath('linux', home),
      `[Service]\nExecStart=${spaced} --no-install --no-open\nRestart=on-failure\n`);
    expect(ensureLoginItem('linux', home, spaced, c.sys)).toEqual({ did: 'repointed' });
    expect(c.files.get(loginItemPath('linux', home))).toBe(
      '[Service]\nExecStart="/home/x/My Apps/gobo 100%%/gobo-connector-linux" --no-install --no-open\nRestart=on-failure\n',
    );
    expect(c.ran).toContain('enable gobo-connector.service');
  });

  it('is told to forget it before the file goes', () => {
    const c = computer();
    ensureLoginItem('linux', home, exe, c.sys);
    c.ran.length = 0;
    expect(dropLoginItem('linux', home, c.sys)).toBe(true);
    expect(c.ran).toEqual(['disable gobo-connector.service', 'daemon-reload']);
    expect(c.files.size).toBe(0);
    expect(dropLoginItem('linux', home, c.sys)).toBe(false);
  });
});
