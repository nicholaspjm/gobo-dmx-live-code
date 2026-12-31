/**
 * gobo desktop: one window, with the bridge running inside it.
 *
 * No browser has an API for opening a UDP socket, so Art-Net, sACN and OSC
 * always need a native process, and this build provides it. The main process
 * starts the same bridge the connector runs, in this process exactly as
 * scripts/start.mjs does, on port 3001.
 *
 * The window shows http://localhost:3001, and that address never reaches the
 * network: servePage() answers it from the files in the app. So the editor
 * opens whatever has the port, and keeps one origin, which is what the
 * browser's storage of scenes and settings hangs on. The page's WebSocket does
 * go to the port. Usually that is the bridge in here. When the connector is
 * already running it is that instead, and nobody has to quit it first.
 *
 * The renderer gets no Node access. The only thing crossing into the page is
 * window.gobo, from preload.cts.
 */

import { app, BrowserWindow, dialog, Menu, net, powerSaveBlocker, protocol, session, shell } from 'electron';
import { existsSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAwake } from './awake.js';
import { createComeback, createFrozen, isStopKey } from './frozen.js';
import { menuTemplate } from './menu.js';
import { pageFile } from './page-files.js';
import { isAllowed } from './permissions.js';
import { createTakeOver, isGobo, portTakenPage } from './port-taken.js';
import { choosePort } from './serial-ports.js';

/** The bridge's port. It is fixed there, and the UI connects to it by number. */
const BRIDGE_PORT = 3001;
const APP_URL = `http://localhost:${BRIDGE_PORT}`;

/** A link on a failure page that starts over. Caught before it loads. */
const RETRY_URL = `${APP_URL}/retry`;


/** How often to look whether a borrowed connector is still there. */
const TAKE_OVER_CHECK_MS = 2000;

/** How long to let the bridge come up before calling it a failure. */
const READY_TIMEOUT_MS = 15000;
const READY_POLL_MS = 100;

const here = dirname(fileURLToPath(import.meta.url));

/** The window, kept so 'second-instance' and macOS 'activate' can find it. */
let win: BrowserWindow | null = null;

/** What the bridge offers to a program it runs inside. */
interface Bridge {
  /** Darken the rig and close the port. Settles within half a second. */
  shutdown(): Promise<void>;
  /** Called when the rig goes from dark to lit, and back. */
  onDriving(listener: (driving: boolean) => void): void;
}

/** The bridge once it runs in this process, or null before that. */
let bridge: Bridge | null = null;

interface Payload {
  /** Directory holding the built UI, the one passed to the bridge as --ui. */
  uiDir: string;
  /** The bridge's built entry point, imported into this process. */
  bridgeEntry: string;
}

/**
 * Where the UI build and the bridge build are.
 *
 * Packaged, both are plain files under resources/ rather than inside app.asar:
 * the bridge is imported as ESM and loads `ws` through normal Node resolution,
 * and neither is worth making work through an archive.
 */
function payloadPaths(): Payload {
  if (app.isPackaged) {
    return {
      uiDir: join(process.resourcesPath, 'ui'),
      bridgeEntry: join(process.resourcesPath, 'bridge', 'dist', 'index.js'),
    };
  }
  // dist/main.js -> packages/desktop -> packages -> repo root
  const repoRoot = resolve(here, '..', '..', '..');
  return {
    uiDir: join(repoRoot, 'dist'),
    bridgeEntry: join(repoRoot, 'packages', 'bridge', 'dist', 'index.js'),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/**
 * Whether the bridge's port can still be bound.
 *
 * The bridge exits the process when it cannot listen, which in here would close
 * the app with no window and no explanation. Asking first turns that into a
 * message. There is a gap between this check and the bridge's own listen, so
 * the readiness wait below is still the backstop.
 */
function portIsFree(port: number): Promise<boolean> {
  // The same two addresses the bridge binds (bindAddresses in the bridge's
  // access.ts): both loopbacks, never every interface, since this build does
  // not pass --lan. Probing only one would miss a clash on the other, and the
  // bridge treats a clash on either as fatal.
  const probe = (host: string): Promise<'free' | 'taken' | 'absent'> => new Promise((done) => {
    const server = createServer();
    server.once('error', (err: NodeJS.ErrnoException) => {
      // No IPv6 on this machine means no ::1 to clash on, which the bridge
      // forgives too.
      done(host === '::1' && err.code !== 'EADDRINUSE' ? 'absent' : 'taken');
    });
    server.once('listening', () => server.close(() => done('free')));
    server.listen(port, host);
  });
  return (async () => {
    for (const host of ['127.0.0.1', '::1']) {
      if (await probe(host) === 'taken') return false;
    }
    return true;
  })();
}

/** What the HTTP server on the bridge's port says, or null if nothing answers. */
function askPort(): Promise<string | null> {
  return new Promise((done) => {
    const req = httpGet({ host: '127.0.0.1', port: BRIDGE_PORT, path: '/', timeout: 1000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (part: string) => { if (body.length < 4096) body += part; });
      res.on('end', () => done(body));
      res.on('error', () => done(body));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => done(null));
  });
}

/**
 * Answer the window's own address from the files in the app, and no other.
 *
 * Every http: address the page asks for comes here. Fetching the rest from this
 * process would hand a scene the page of any device on the network, which a
 * browser does not let it read. gobo itself asks for none.
 */
function servePage(uiDir: string): void {
  protocol.handle('http', (request) => {
    const file = pageFile(uiDir, request.url, APP_URL);
    if (file === undefined) return new Response('not allowed', { status: 403 });
    if (file === null || !existsSync(file)) return new Response('not found', { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
}

/**
 * Wait for the bridge to answer before the editor is shown, so the editor does
 * not open on a light that says disconnected.
 */
async function waitForServer(): Promise<boolean> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await askPort() !== null) return true;
    await delay(READY_POLL_MS);
  }
  return false;
}

/**
 * Start the bridge in this process.
 *
 * Same shape as scripts/start.mjs: hand it its flags through process.argv, then
 * import it. One process to start and one to stop. The bridge darkens the rig
 * when the window closes, and will-quit below gives it time to finish.
 */
async function startBridge(paths: Payload): Promise<void> {
  process.argv = [
    process.argv[0],
    paths.bridgeEntry,
    '--ui', paths.uiDir,
    // The bridge decides it is a packaged connector by looking at the name of
    // the running executable, and this one is not called node. Without this
    // flag it would register a login item pointing at the desktop app, which
    // nobody asked for. Its config path is passed for the same reason: the
    // default for a packaged build is beside the executable, which on Windows
    // is inside Program Files.
    '--no-install',
    '--config', join(app.getPath('userData'), 'bridge.config.json'),
  ];
  bridge = await import(pathToFileURL(paths.bridgeEntry).href) as Bridge;
  bridge.onDriving(createAwake({
    hold: () => powerSaveBlocker.start('prevent-display-sleep'),
    release: (id) => { powerSaveBlocker.stop(id); },
  }));
}

/**
 * A page for the cases where there is nothing to show.
 *
 * Deliberately static: no script and no IPC, because the only thing this build
 * puts into a page is the window.gobo flag, and a failure screen is not a
 * reason to widen that. Its "try again" is a link that will-navigate catches.
 */
function failurePage(heading: string, paragraphs: string[]): string {
  const body = paragraphs.map((p) => `<p>${p}</p>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>gobo</title><style>
  html, body { height: 100%; margin: 0; }
  body {
    background: #1a1714; color: #e8dfd0; font-size: 14px; line-height: 1.6;
    font-family: 'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, monospace;
    display: flex; align-items: center; justify-content: center; padding: 32px;
  }
  main { max-width: 46em; }
  h1 { font-size: 16px; color: #c4724a; margin: 0 0 16px; font-weight: 600; }
  p { margin: 0 0 12px; }
  code { color: #b8956a; }
  a { color: #b8956a; }
</style></head>
<body><main><h1>${heading}</h1>${body}</main></body></html>`;
}

async function showFailure(heading: string, paragraphs: string[]): Promise<void> {
  // Closing the window while the editor loads is a failed load too, with nobody
  // left to tell.
  if (!win || win.isDestroyed()) return;
  const html = failurePage(heading, paragraphs);
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  win.show();
}

/** Set once the process has been told to end, when there is nobody to ask. */
let stoppedFromOutside = false;

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    // Room for the editor and the console beside a stage, and small enough for
    // a laptop at a tech table.
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    title: 'gobo',
    // The editor's own background, so the frame does not flash white while the
    // first paint is on its way.
    backgroundColor: '#1a1714',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // A minimised window keeps its timers, and so do the lights.
      backgroundThrottling: false,
      spellcheck: false,
      // The only way to hand a sandboxed preload a value from here.
      additionalArguments: [`--gobo-version=${app.getVersion()}`],
    },
  });

  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { win = null; });
  rescue(w);

  // The page asks before it closes while a scene is lighting a rig. A browser
  // puts the question itself; here nobody does, and the window would only
  // refuse to close.
  w.webContents.on('will-prevent-unload', (event) => {
    if (stoppedFromOutside) { event.preventDefault(); return; }
    const choice = dialog.showMessageBoxSync(w, {
      type: 'question',
      message: 'The lights are running',
      detail: 'They go dark when gobo closes.',
      buttons: ['Close gobo', 'Keep running'],
      defaultId: 1,
      cancelId: 1,
    });
    // Preventing this event is what lets the window close.
    if (choice === 0) event.preventDefault();
  });

  // Links in the app (docs, the repository) open in the user's browser, since
  // this window has no address bar and no way back.
  w.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: 'deny' };
  });

  // Only fires for navigation the page starts, so the failure screens loaded
  // through loadURL below are not affected.
  w.webContents.on('will-navigate', (event, url) => {
    if (url === RETRY_URL) {
      event.preventDefault();
      void openEditor();
      return;
    }
    if (url === APP_URL || url.startsWith(`${APP_URL}/`)) return;
    event.preventDefault();
    openExternally(url);
  });

  return w;
}

/** Keep stop working when a scene has frozen the page, and put the editor back after. */
function rescue(w: BrowserWindow): void {
  const page = w.webContents;
  /** The page was ended from here, by a stop key or by Go dark. */
  let ended = false;
  const frozen = createFrozen({
    // A page still loading would only answer once it had finished.
    answers: async () => page.isLoadingMainFrame() || page.executeJavaScript('0'),
    ask: async () => (await dialog.showMessageBox(w, {
      type: 'warning',
      message: 'gobo is not responding',
      detail: 'The lights are holding the last look. Go dark restarts the editor and keeps your code.',
      buttons: ['Go dark', 'Wait'],
      defaultId: 0,
      cancelId: 1,
    })).response === 0,
    end: () => {
      if (w.isDestroyed()) return;
      ended = true;
      page.forcefullyCrashRenderer();
    },
  });
  const comeback = createComeback();

  // Seen here before the page gets it, so it arrives however stuck the page is.
  page.on('before-input-event', (_event, input) => { if (isStopKey(input)) void frozen.stopPressed(); });
  page.on('unresponsive', () => void frozen.unresponsive());
  page.on('render-process-gone', (_event, { reason }) => {
    const byHand = ended;
    ended = false;
    if (reason === 'clean-exit' || w.isDestroyed()) return;
    if (!comeback(byHand)) {
      void showFailure('The editor keeps stopping', [
        'It stopped again as soon as it was restarted.',
        `<a href="${RETRY_URL}">Try again</a>, or quit gobo and open it again.`,
      ]);
      return;
    }
    void openEditor().then(() => {
      if (w.isDestroyed()) return;
      void dialog.showMessageBox(w, {
        type: 'info',
        message: 'The editor stopped and was restarted',
        detail: 'Your code is still here. A loop that never ends would stop it again, so check the last change before you run it.',
        buttons: ['OK'],
      });
    });
  });
}

/**
 * Edit > Redo. The editor listens for the event a browser sends when it has
 * something to redo itself. Anywhere else, such as the search box, the
 * browser's own history is the one to ask.
 */
const REDO_IN_EDITOR = `(() => {
  const editor = document.activeElement?.closest('.cm-content');
  editor?.dispatchEvent(new InputEvent('beforeinput', { inputType: 'historyRedo', bubbles: true, cancelable: true }));
  return !!editor;
})()`;

function redo(): void {
  const page = win?.webContents;
  void page?.executeJavaScript(REDO_IN_EDITOR).then((done) => { if (done !== true) page.redo(); });
}

/** Hand a URL to the user's browser, http and https only. */
function openExternally(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  void shell.openExternal(url);
}

/** Turn down whatever gobo does not use. See permissions.ts. */
function limitPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_page, permission, answer) => answer(isAllowed(permission)));
  session.defaultSession.setPermissionCheckHandler((_page, permission) => isAllowed(permission));
}

/** Answer the page's request for a serial port, which usb() makes. */
function offerSerialPorts(): void {
  session.defaultSession.on('select-serial-port', (event, ports, _contents, choose) => {
    event.preventDefault();
    const ask = async (labels: string[]): Promise<number> => {
      const question = {
        type: 'question' as const,
        message: 'Which one is the USB DMX interface?',
        buttons: [...labels, 'Cancel'],
        cancelId: labels.length,
      };
      return (win ? await dialog.showMessageBox(win, question) : await dialog.showMessageBox(question)).response;
    };
    // The page waits until this is answered, so a dialog that fails is a no.
    choosePort(ports, ask).then(choose, () => choose(''));
  });
}

let opening: Promise<void> | null = null;

/** Put the editor in the window, starting the bridge first if it is not up. */
function openEditor(): Promise<void> {
  opening ??= startEditor().finally(() => { opening = null; });
  return opening;
}

async function main(): Promise<void> {
  // A second copy would fight the first for port 3001 and lose, and the first
  // one already has the window.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  await app.whenReady();
  stopWhenTold();
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(process.platform, app.isPackaged, redo)));
  limitPermissions();
  offerSerialPorts();
  servePage(payloadPaths().uiDir);
  win = createWindow();
  await openEditor();
}

async function startEditor(): Promise<void> {
  if (bridge) {
    await loadEditor();
    return;
  }

  const paths = payloadPaths();
  if (!existsSync(paths.bridgeEntry) || !existsSync(join(paths.uiDir, 'index.html'))) {
    await showFailure('Nothing to run yet', app.isPackaged
      ? [
          'This copy is missing the editor or the bridge, so there is nothing to serve.',
          'The install looks incomplete. Reinstall the app to fix it.',
        ]
      : [
          'The editor or the bridge has not been built, so there is nothing to serve.',
          'Run <code>npm run desktop:build</code> in the repository, then start this again.',
          `Looked for <code>${paths.uiDir}</code> and <code>${paths.bridgeEntry}</code>.`,
        ]);
    return;
  }

  if (!(await portIsFree(BRIDGE_PORT))) {
    if (!isGobo(await askPort() ?? '')) {
      await showFailure('Port 3001 is already taken', portTakenPage(RETRY_URL));
      return;
    }
    // The connector, or gobo from a checkout. It sends what this window plays.
    borrow(paths);
    await loadEditor();
    return;
  }

  try {
    await startBridge(paths);
  } catch (err) {
    await showFailure('The bridge did not start', [
      'Without it there is no output and nothing to serve the editor from.',
      `The error was: <code>${(err as Error).message}</code>`,
    ]);
    return;
  }

  if (!(await waitForServer())) {
    await showFailure('The bridge did not answer', [
      `It started but nothing was listening on port ${BRIDGE_PORT} after ${READY_TIMEOUT_MS / 1000} seconds.`,
      'Another program taking the port at the same moment would do this, as would a firewall '
        + 'blocking local connections. Close anything else that speaks Art-Net and try again.',
    ]);
    return;
  }

  await loadEditor();
}

let borrowing: NodeJS.Timeout | null = null;

/**
 * Use the connector that is already running, and be ready to send ourselves if
 * it goes. The page keeps trying the port, so it carries on by itself.
 */
function borrow(paths: Payload): void {
  if (borrowing) return;
  const takeOver = createTakeOver({
    isFree: () => portIsFree(BRIDGE_PORT),
    start: () => startBridge(paths),
  });
  borrowing = setInterval(() => {
    void takeOver().then((done) => {
      if (!done || !borrowing) return;
      clearInterval(borrowing);
      borrowing = null;
    });
  }, TAKE_OVER_CHECK_MS);
}

async function loadEditor(): Promise<void> {
  try {
    await win?.loadURL(APP_URL);
  } catch (err) {
    await showFailure('The editor did not load', [
      `The bridge is listening on ${APP_URL} but the page did not load.`,
      `The error was: <code>${(err as Error).message}</code>`,
    ]);
  }
}

app.on('window-all-closed', () => {
  // The bridge lives in this process, so on Windows and Linux, where closing
  // the last window means quitting, staying alive would hold port 3001 and the
  // rig's output for a window nobody can see. macOS apps are expected to stay
  // in the dock, and 'activate' below brings the window back.
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (win) return;
  win = createWindow();
  // Through the port check again: the last window may have been a failure page,
  // with something other than this app's bridge answering.
  void openEditor();
});

/**
 * Let the bridge finish darkening the rig before the process goes.
 *
 * In will-quit rather than before-quit, because by now the windows have closed
 * in the normal way, which is when the page saves its work and darkens usb()
 * and td(). Held back every time it fires, so quitting twice does not cut the
 * first one short; exit() does not come through here.
 */
let stopping: Promise<void> | null = null;
app.on('will-quit', (event) => {
  if (!bridge) return;
  event.preventDefault();
  stopping ??= bridge.shutdown().finally(() => app.exit(0));
});

/**
 * Told to stop from outside: the same way out as Quit, with no question.
 *
 * Called once the app is ready. Electron puts its own handlers on these signals
 * while it starts, over any that are there already.
 */
function stopWhenTold(): void {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      stoppedFromOutside = true;
      app.quit();
    });
  }
}

void main();
