/**
 * usage.ts in a real browser: what this copy is, whether it may say anything,
 * and how long the page was in front.
 *
 * The editor and the pages under /docs/ both start here.
 */

import contract from './usage-contract.json';
import { browserName, systemName } from './report.js';
import { isHandheld } from './platform.js';
import { Usage, type UsageHost, type UsageStop } from './usage.js';
import { browserFamily, needsAYes, ownFault, sourceOf, stayFor, systemFamily } from './usage-words.js';

const KEY = 'gobo-usage-v1';
/** Keys gobo wrote before it counted anything. */
const EARLIER_KEYS = ['gobo-buffer-v1', 'gobo-first-visit-v1', 'gobo-settings-v1'];

/** What the desktop app says about itself. Not a global declaration, for the
 *  same reason as in outputs.ts. */
const app = (globalThis as { gobo?: { desktop?: boolean } }).gobo;

const host: UsageHost = {
  read: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  write: (value) => { localStorage.setItem(KEY, value); },
  now: () => new Date(),
  online: () => navigator.onLine !== false,
  // Between other things. A browser without this has a timer, which is close.
  later: (run, ms) => { setTimeout(() => { (window.requestIdleCallback ?? ((f: () => void) => { f(); }))(run, { timeout: 4_000 }); }, ms); },
  newId: () => crypto.randomUUID(),
  async send(path, body, leaving) {
    try {
      // Text, so the browser does not ask the server first. No cookies, and
      // no address of this page: it holds the whole scene.
      const reply = await fetch(contract.address + path, {
        method: 'POST', body, headers: { 'Content-Type': 'text/plain' },
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: leaving,
      });
      return reply.ok;
    } catch {
      return false;
    }
  },
};

export const usage = new Usage(host);

interface Signals {
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
  webdriver?: boolean;
  userAgent: string;
}

/** Programs that open pages and run what is on them, link previews included. */
const ROBOTS = /headless|bot\b|crawl|spider|slurp|facebookexternalhit|facebookcatalog|externalagent|embedly|preview|lighthouse|pagespeed|inspectiontool|phantom|puppeteer|playwright|selenium|validator|archive\.org/i;

/** Why this copy says nothing whatever is chosen, or null when it may. */
export function mustStop(nav: Signals, hostname: string, desktop: boolean, timeZone: string | undefined): UsageStop | null {
  if (nav.doNotTrack === '1' || nav.doNotTrack === 'yes' || nav.globalPrivacyControl === true) return 'asked-not-to';
  if (nav.webdriver === true || nav.userAgent === '' || ROBOTS.test(nav.userAgent)) return 'robot';
  // npm start, a checkout, somebody's own copy: all somebody else's business.
  if (!desktop && !/^(www\.)?gobolive\.cc$/.test(hostname)) return 'elsewhere';
  if (needsAYes(timeZone)) return 'region';
  return null;
}

/** Whether gobo has been open here before. Ask before it writes anything. */
function openedBefore(): boolean {
  try { return EARLIER_KEYS.some((k) => localStorage.getItem(k) !== null); } catch { return false; }
}

const before = openedBefore();

/** Start counting on a page. `sharedScene` is whether it was opened from a link with a scene in it. */
export function startUsage(page: string, version: string, sharedScene = false): void {
  try {
    const desktop = app?.desktop === true;
    const nav = navigator as Navigator & Signals & { userAgentData?: { brands?: { brand: string; version: string }[]; platform?: string } };
    usage.start({
      version,
      route: desktop ? 'app' : 'web',
      browser: browserFamily(browserName(nav.userAgent, nav.userAgentData?.brands)),
      // An iPad says it is a Mac.
      system: isHandheld() && /Macintosh/.test(nav.userAgent) ? 'ios' : systemFamily(systemName(nav.userAgent, nav.userAgentData?.platform)),
      stop: mustStop(nav, location.hostname, desktop, Intl.DateTimeFormat().resolvedOptions().timeZone),
      source: desktop ? 'direct' : sourceOf(document.referrer, location.search, sharedScene, nav.userAgent),
      usedBefore: before,
    });
    usage.count('page', page);
    usage.detail('session', 'open');
    watchStay(page);
    watchFaults();
    watchDownloads();
  } catch { /* the page matters more */ }
}

const _beforeLeaving: (() => void)[] = [];
/** Something to count as the page goes, before the last of it is sent. */
export function beforeLeaving(run: () => void): void {
  _beforeLeaving.push(run);
}

/** Adds up the time the page is in front, and says so as it goes. */
function watchStay(page: string): void {
  let since = document.visibilityState === 'visible' ? performance.now() : null;
  let total = 0;
  const stop = (): void => { if (since !== null) { total += performance.now() - since; since = null; } };
  const go = (): void => { since ??= performance.now(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') go(); else stop(); });
  window.addEventListener('pagehide', () => {
    stop();
    const seconds = total / 1000;
    total = 0;
    for (const run of _beforeLeaving) { try { run(); } catch { /* the page is going */ } }
    usage.count('stay', page, stayFor(seconds));
    usage.detail('session', 'close', '', seconds);
    usage.leave();
  });
  // Back from the browser's own store of pages, which is another stay.
  window.addEventListener('pageshow', (e) => { if (e.persisted) go(); });
}

function watchFaults(): void {
  const told = (error: unknown): void => {
    const fault = ownFault(error, location.origin);
    if (fault !== null) usage.problem('crash', fault);
  };
  window.addEventListener('error', (e) => told(e.error));
  window.addEventListener('unhandledrejection', (e) => told(e.reason));
}

/** Which program a link gets, by the name of the file it ends in. */
export function downloadIn(href: string): string | null {
  const file = /\/releases\/[\w./-]*\/([\w.-]+)$/.exec(href)?.[1] ?? '';
  if (file.startsWith('gobo-connector-')) return 'get-connector';
  return ({ 'gobo-mac.dmg': 'get-mac', 'gobo-windows.exe': 'get-windows' } as Record<string, string>)[file] ?? null;
}

function watchDownloads(): void {
  document.addEventListener('click', (e) => {
    const href = (e.target as Element | null)?.closest?.('a')?.href;
    const what = href === undefined ? null : downloadIn(href);
    if (what !== null) usage.count('use', what);
  }, true);
}
