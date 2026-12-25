/**
 * The per-user login item that starts a downloaded connector.
 *
 * What goes in the file, how to read it back, and what else each system needs.
 * Files and commands are handed in, so all three can be tested on any of them.
 */

import { posix, win32 } from 'path';

export const SYSTEMD_UNIT = 'gobo-connector.service';

export function loginItemPath(platform: string, home: string): string {
  if (platform === 'win32') {
    return win32.resolve(home, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'gobo-connector.vbs');
  }
  if (platform === 'darwin') {
    return posix.resolve(home, 'Library', 'LaunchAgents', 'dev.gobo.connector.plist');
  }
  return posix.resolve(home, '.config', 'systemd', 'user', SYSTEMD_UNIT);
}

function xmlEscape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function xmlUnescape(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** Quoted, because systemd splits on spaces, and with its own % escaped. */
function systemdQuote(path: string): string {
  return `"${path.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%')}"`;
}

function systemdUnquote(text: string): string {
  return text.replace(/%%/g, '%').replace(/\\([\\"])/g, '$1');
}

export function loginItemBody(platform: string, exe: string): string {
  if (platform === 'win32') {
    // .vbs rather than .cmd so no console window appears at every login.
    // Built with explicit CRLF escapes: Windows Script Host wants CRLF,
    // and this file must not carry raw control characters.
    return [
      "' Starts the gobo connector at login, with no visible window.",
      "' Remove it by deleting this file, or run the connector with --uninstall.",
      'Set sh = CreateObject("WScript.Shell")',
      `sh.Run """${exe}"" --no-install --no-open", 0, False`,
      '',
    ].join(String.fromCharCode(13, 10));
  }
  if (platform === 'darwin') {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.gobo.connector</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(exe)}</string>
    <string>--no-install</string>
    <string>--no-open</string>
  </array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`;
  }
  return `[Unit]
Description=gobo connector

[Service]
ExecStart=${systemdQuote(exe)} --no-install --no-open
Restart=on-failure

[Install]
WantedBy=default.target
`;
}

/** Where each file names the program: before it, the path, and after it. */
const PATTERNS: Record<string, RegExp> = {
  win32: /(sh\.Run """)([^"\r\n]*)("")/,
  darwin: /(<key>ProgramArguments<\/key>\s*<array>\s*<string>)([^<]*)(<\/string>)/,
  // Quoted, or as connectors up to 0.7.5 wrote it: bare, so with a space in the
  // path the program ends where the first option starts.
  linux: /^(ExecStart=)("(?:[^"\\]|\\.)*"|.*?)(?=(\s+--.*)?$)/m,
};

/**
 * The login item with its program changed to `exe`, or null when it already
 * starts that one or is not a file this can read.
 *
 * Only the path changes. Someone may have added --lan or --allow-origin to the
 * file by hand, and rewriting the whole of it would take that away.
 */
export function repointLoginItem(platform: string, body: string, exe: string): string | null {
  const pattern = PATTERNS[platform === 'win32' || platform === 'darwin' ? platform : 'linux'];
  const found = pattern.exec(body);
  if (!found) return null;

  let current = found[2];
  let wanted = exe;
  if (platform === 'darwin') {
    current = xmlUnescape(current);
  } else if (platform !== 'win32') {
    // A bare path is always rewritten, which also marks the unit as one this
    // version has set up: earlier ones wrote it and never enabled it.
    current = current.startsWith('"') ? systemdUnquote(current.slice(1, -1)) : '';
  }
  if (current === exe) return null;
  if (platform === 'darwin') wanted = xmlEscape(exe);
  else if (platform !== 'win32') wanted = systemdQuote(exe);

  const at = found.index + found[1].length;
  return body.slice(0, at) + wanted + body.slice(at + found[2].length);
}

/** What this needs from the computer. */
export interface LoginItemSystem {
  /** The file's contents, or null when there is none. */
  read(path: string): string | null;
  write(path: string, body: string): void;
  remove(path: string): void;
  /** Run `systemctl --user` with these. Returns what went wrong, or null. */
  systemctl(...args: string[]): string | null;
}

export type LoginItemResult =
  | { did: 'installed' | 'repointed' | 'nothing' }
  | { did: 'failed'; why: string };

/**
 * Make sure the login item exists and starts `exe`.
 *
 * On Linux the file is not enough: systemd starts a unit at login only once it
 * is enabled. When that fails the file is put back as it was, so the next run
 * tries again instead of finding a file and taking the job as done.
 */
export function ensureLoginItem(platform: string, home: string, exe: string, sys: LoginItemSystem): LoginItemResult {
  const path = loginItemPath(platform, home);
  try {
    const before = sys.read(path);
    const body = before === null ? loginItemBody(platform, exe) : repointLoginItem(platform, before, exe);
    if (body === null) return { did: 'nothing' };
    sys.write(path, body);
    if (platform !== 'win32' && platform !== 'darwin') {
      const why = sys.systemctl('daemon-reload') ?? sys.systemctl('enable', SYSTEMD_UNIT);
      if (why !== null) {
        if (before === null) sys.remove(path);
        else sys.write(path, before);
        return { did: 'failed', why };
      }
    }
    return { did: before === null ? 'installed' : 'repointed' };
  } catch (err) {
    return { did: 'failed', why: (err as Error).message };
  }
}

/** Take the login item away. Returns whether there was one. */
export function dropLoginItem(platform: string, home: string, sys: LoginItemSystem): boolean {
  const path = loginItemPath(platform, home);
  if (sys.read(path) === null) return false;
  const systemd = platform !== 'win32' && platform !== 'darwin';
  // Before the file goes: systemctl reads it to know which links to remove.
  if (systemd) sys.systemctl('disable', SYSTEMD_UNIT);
  sys.remove(path);
  if (systemd) sys.systemctl('daemon-reload');
  return true;
}
