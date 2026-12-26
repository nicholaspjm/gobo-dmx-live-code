#!/usr/bin/env node
/**
 * Does the built thing work, from the editor to the wire.
 *
 *   npm run build && npm run bridge:build
 *   npm run smoke                                  the editor in Chrome, through the connector
 *   npm run smoke -- --app <path> [args…]          a packaged connector or desktop app, no Chrome
 *
 * The unit tests cover the parts. This covers what they cannot: that the
 * production bundle boots, that a run reaches the connector, that the connector
 * puts the right bytes in an Art-Net packet, that opening another scene leaves
 * the light alone, and that the rig goes dark when the scene is stopped and when
 * the program is closed. Light left on after a program closes has nothing
 * running that could turn it off.
 *
 * Everything goes to 127.0.0.1 on a spare port. No packet leaves the machine.
 * It needs port 3001 free and stops everything it starts.
 */

import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { existsSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { WebSocket } = createRequire(join(root, 'package.json'))('ws');

const APP = 'http://localhost:3001/';
const DEBUG_PORT = 9224;
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const appFlag = process.argv.indexOf('--app');
const packaged = appFlag === -1 ? null : process.argv[appFlag + 1];
const packagedArgs = appFlag === -1 ? [] : process.argv.slice(appFlag + 2);

const started = [];
process.on('exit', () => {
  for (const child of started) {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }
});

function check(ok, what) {
  if (!ok) throw new Error(what);
  console.log(`  ok  ${what}`);
}

let onTimeout = async () => '';

/** Wait until `test` returns something truthy, and return it. */
async function until(test, what, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const got = await test();
    if (got) return got;
    await sleep(50);
  }
  throw new Error([`timed out waiting for ${what}`, await onTimeout()].filter(Boolean).join('; '));
}

// ─── The light at the far end ────────────────────────────────────────────────

const node = createSocket('udp4');
/** The first eight levels of the last frame to arrive, or null. */
let last = null;
node.on('message', (packet) => {
  if (packet.toString('latin1', 0, 7) === 'Art-Net' && packet.readUInt16LE(8) === 0x5000) {
    last = [...packet.subarray(18, 26)];
  }
});
await new Promise((ready) => node.bind(0, '127.0.0.1', ready));
const nodePort = node.address().port;

const lit = (channel, level) => () => last !== null && last[channel - 1] === level;
const dark = () => last !== null && last.every((v) => v === 0);

// ─── The program under test ──────────────────────────────────────────────────

const [command, args] = packaged
  ? [packaged, packagedArgs]
  : [process.execPath, [join(root, 'packages', 'bridge', 'dist', 'index.js'), '--ui', join(root, 'dist')]];
if (!existsSync(packaged ?? args[0])) {
  console.error(`[smoke] nothing at ${packaged ?? args[0]}; build first: npm run build && npm run bridge:build`);
  process.exit(1);
}
if (await fetch(APP).then(() => true, () => false)) {
  console.error('[smoke] something is already on port 3001; close it first');
  process.exit(1);
}

const program = spawn(command, args, { stdio: 'inherit' });
started.push(program);
const exited = new Promise((done) => program.on('exit', (code, signal) => done({ code, signal })));
await until(() => fetch(APP).then((r) => r.ok, () => false), 'port 3001 to answer', 30_000);
check(true, 'the program starts and answers on port 3001');

if (packaged) await throughSocket();
else await throughEditor();

// ─── Closing it ──────────────────────────────────────────────────────────────

// Windows has no signal a program can act on, so there is nothing to check.
if (process.platform !== 'win32') {
  check(!dark(), 'the light is on when the program is told to close');
  program.kill('SIGTERM');
  await Promise.race([exited, sleep(5000)]);
  await sleep(200);
  check(dark(), 'closing the program puts the light out');
}
node.close();
console.log('[smoke] passed');
process.exit(0);

// ─── A packaged program: speak to it the way the page does ───────────────────

async function throughSocket() {
  const ws = new WebSocket('ws://localhost:3001', { origin: 'http://localhost:3001' });
  await new Promise((open, fail) => { ws.once('open', open); ws.once('error', fail); });
  const levels = new Array(512).fill(0);
  levels[0] = 200;
  ws.send(JSON.stringify({ type: 'config', mode: 'artnet', artnet: { host: '127.0.0.1', port: nodePort } }));
  ws.send(JSON.stringify({ type: 'dmx', universes: { 0: levels } }));
  await until(lit(1, 200), 'an Art-Net frame with channel 1 at 200');
  check(true, 'a frame sent to it comes out as Art-Net');
}

// ─── The editor, in Chrome ───────────────────────────────────────────────────

async function throughEditor() {
  if (!existsSync(CHROME)) throw new Error(`no Chrome at ${CHROME}; set CHROME to its path`);
  started.push(spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gobo-smoke-'))}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,800',
    'about:blank',
  ], { stdio: 'ignore' }));

  const target = await until(
    () => fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).then((r) => r.json())
      .then((list) => list.find((t) => t.type === 'page')?.webSocketDebuggerUrl, () => null),
    'Chrome to start', 30_000,
  );
  const cdp = new WebSocket(target);
  await new Promise((open) => cdp.once('open', open));
  const waiting = new Map();
  const problems = [];
  let nextId = 0;
  cdp.on('message', (raw) => {
    const msg = JSON.parse(String(raw));
    if (msg.id !== undefined) { waiting.get(msg.id)?.(msg); waiting.delete(msg.id); return; }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      problems.push(d.exception?.description ?? d.text);
    }
  });
  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++nextId;
    waiting.set(id, (msg) => (msg.error ? fail(new Error(`${method}: ${msg.error.message}`)) : done(msg.result)));
    cdp.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) =>
    (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
  // What the status bar says is usually why nothing arrived.
  onTimeout = async () => `the status bar says "${await status()}"`;
  const status = () => evaluate("document.getElementById('eval-status')?.textContent ?? ''");
  const press = async (key, code, keyCode, modifiers) => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, modifiers });
    }
  };
  const CTRL = 2;
  const SHIFT = 8;

  // Three separate levels, so a block run and a full run can be told apart.
  const scene = [
    `artnet('127.0.0.1', ${nodePort})`, '',
    'ch(1, 0.2)', '',
    'ch(2, 0.2)', '',
  ].join('\n');

  await send('Page.enable');
  await send('Runtime.enable');
  // Before the app boots, on every load: the page writes its own buffer back on
  // the way out, over anything put there afterwards.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `if (!localStorage.getItem('gobo-smoke')) {
      localStorage.setItem('gobo-smoke', '1');
      localStorage.setItem('gobo-buffer-v1', ${JSON.stringify(scene)});
      localStorage.setItem('gobo-seen-connector-v1', '1');
    }`,
  });
  await send('Page.navigate', { url: APP });
  await until(() => evaluate("document.querySelector('.cm-content')?.textContent.includes('ch(1') ?? false"),
    'the editor to open on the scene', 20_000);
  check(true, 'the editor boots and restores the scene');

  /** Put the caret after the last character of the nth line of code, then type. */
  const retype = async (line, erase, text) => {
    const at = await evaluate(`(() => {
      const r = document.createRange();
      r.selectNodeContents(document.querySelectorAll('.cm-line')[${line - 1}]);
      const b = [...r.getClientRects()].at(-1);
      return { x: b.right - 1, y: b.top + b.height / 2 };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    }
    await press('End', 'End', 35, 0);
    for (let i = 0; i < erase; i++) await press('Backspace', 'Backspace', 8, 0);
    for (const ch of text) await send('Input.insertText', { text: ch });
  };

  await evaluate("document.querySelector('.cm-content').focus()");
  await press('Enter', 'Enter', 13, CTRL);
  await until(lit(1, 51), 'channel 1 at 51');
  check(last[1] === 51, 'ctrl+enter puts the scene on the wire');

  // Two edits, several keys each; only the second is run.
  await retype(3, 4, '0.4)');
  await retype(5, 4, '0.6)');
  await press('Escape', 'Escape', 27, 0);
  await press('Enter', 'Enter', 13, CTRL | SHIFT);
  await until(lit(2, 153), 'channel 2 at 153');
  check(last[0] === 51, 'ctrl+shift+enter runs that block and leaves the other edit out');

  await press('Enter', 'Enter', 13, CTRL);
  await until(lit(1, 102), 'channel 1 at 102');
  check(last[1] === 153, 'ctrl+enter then runs everything');

  await retype(5, 1, '');
  await press('Enter', 'Enter', 13, CTRL);
  await until(async () => (await status()).startsWith('×'), 'an error in the status bar');
  await sleep(300);
  check(last[0] === 102 && last[1] === 153, 'a scene that does not parse leaves the rig as it was');

  await press('.', 'Period', 190, CTRL);
  await until(dark, 'every channel at 0');
  check(true, 'ctrl+. blacks out');

  await retype(5, 0, ')');
  await press('Enter', 'Enter', 13, CTRL);
  await until(lit(1, 102), 'channel 1 at 102 again');

  // Another scene over this one. The one that was here goes to the recent list.
  await evaluate("location.hash = '#example=colours'");
  await until(() => evaluate("document.querySelector('.cm-content').textContent.includes('colours in time')"),
    'the other scene to be in the editor');
  await sleep(300);
  check(last[0] === 102 && last[1] === 153, 'opening another scene leaves the lights on the last one');
  check(await evaluate("(localStorage.getItem('gobo-recent-v1') ?? '').includes('ch(2, 0.6)')"),
    'and keeps the last one in the recent scenes');

  await press('Enter', 'Enter', 13, CTRL);
  await until(() => last[1] === 0, 'channel 2 to go out with the last scene');
  check(!dark(), 'ctrl+enter swaps the new scene in');

  check(problems.length === 0, `no uncaught errors in the page${problems.length ? `: ${problems.join('; ')}` : ''}`);
}
