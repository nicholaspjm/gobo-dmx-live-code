/**
 * Turning what happens in gobo into the fixed names usage.ts may send.
 *
 * Everything here takes something that could be personal (an error, a scene,
 * the page somebody came from) and gives back a word from a list, or nothing.
 */

import contract from './usage-contract.json';

/**
 * What kind of mistake a scene's error is.
 *
 * The message itself quotes the scene, so it never leaves: only which of these
 * it was. `unread` is set when the scene did not parse.
 */
export function sceneProblem(message: string, unread = false): string {
  const said = message.replace(/^(?:in the scene that is running, |my rig, )?(?:line \d+: )?/, '');
  if (unread || /^(?:Unexpected|Invalid or unexpected|Unterminated|missing )|opened and never closed|imports nothing|already been declared|await is/i.test(said)) return 'scene-syntax';
  if (/^Unknown fixture|^The kind of light|has no light in front of it|not a fixture, a strip or a group|not in the (?:light )?library/i.test(said)) return 'scene-light';
  if (/ is not defined|before initialization|is used above/.test(said)) return 'scene-name';
  if (/ is not a function|has no \.[\w$]+\(\)|^Cannot read propert|hands nothing back/.test(said)) return 'scene-method';
  if (/\bneeds\b|\btakes\b|must be|out of range|is not a (?:pattern|colour)|no slot named|between|at least|whole number|given twice|already declared|has a colour channel/.test(said)) return 'scene-value';
  return 'scene-other';
}

const FUNCTIONS = new Set(contract.events.function.names);

/**
 * Which of gobo's own functions a scene uses.
 *
 * Only words gobo has are looked for, so a name somebody made up is never in
 * the answer. What is in quotes and in comments is not code.
 */
export function functionsIn(code: string): string[] {
  const bare = code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, '0')
    .replace(/\/\/.*$/gm, '');
  const found = new Set<string>();
  for (const [word] of bare.matchAll(/\.?[A-Za-z_$][\w$]*/g)) {
    if (FUNCTIONS.has(word)) found.add(word);
  }
  return [...found];
}

/** What browsers say when code breaks, and how it is written down. An error
 *  quotes names and values, so the message is one of these or it is left out. */
const BREAKS: [RegExp, string][] = [
  [/^Cannot (read|set) propert(?:y|ies) .*\bof (undefined|null)\b/, 'cannot $1 a property of $2'],
  [/ is not a function|not a function/, 'not a function'],
  [/ is not defined|Can't find variable/, 'not defined'],
  [/ is not iterable/, 'not iterable'],
  [/ is not a constructor/, 'not a constructor'],
  [/before initialization/, 'used before it was made'],
  [/Assignment to constant|invalid assignment to const|readonly property|read only property/, 'cannot be changed'],
  [/ (?:is|are) (?:undefined|null)\b|(?:undefined|null) is not an object/, 'undefined or null'],
  [/Maximum call stack|too much recursion/, 'too much recursion'],
  [/Invalid array length|Array buffer allocation|out of memory/i, 'out of memory'],
  [/dynamically imported module|Importing a module script/, 'a part of gobo did not load'],
  [/Failed to fetch|NetworkError|Load failed/, 'a request failed'],
  [/circular structure|cyclic object/, 'circular'],
];

const ERROR_NAMES = /^(?:Type|Range|Reference|Syntax|URI|Eval|Aggregate)?Error$|^[A-Z][A-Za-z]{2,30}Error$/;

/** An error without anything in it that a person wrote: its type, and what
 *  went wrong when that is one of the usual things. */
export function breakage(error: unknown): string {
  const { name, message } = (typeof error === 'object' && error !== null ? error : {}) as { name?: unknown; message?: unknown };
  const type = typeof name === 'string' && ERROR_NAMES.test(name) ? name : 'Error';
  if (typeof message !== 'string') return type;
  for (const [re, words] of BREAKS) {
    const hit = re.exec(message);
    if (hit) return `${type}: ${words.replace(/\$(\d)/g, (_all, n: string) => hit[Number(n)])}`;
  }
  return type;
}

/**
 * An uncaught error as gobo's own fault, or null when it is somebody else's.
 *
 * It is gobo's when every step the browser lists is in a file gobo serves. A
 * scene's functions run later as well, and an extension's code runs here too:
 * neither is a fault in gobo, and either could carry something private.
 */
export function ownFault(error: unknown, origin: string): { message: string; place: string } | null {
  const stack = (error as { stack?: unknown } | null | undefined)?.stack;
  if (typeof stack !== 'string') return null;
  const steps = stack.split('\n').filter((line) => /^\s*at |@/.test(line));
  if (steps.length === 0) return null;
  // eval and Function are how a scene runs, in every browser's wording.
  if (/\beval\b|<anonymous>:\d|\banonymous\b.*:\d|> (?:eval|Function)/.test(stack)) return null;
  const files = steps.map((line) => /((?:https?|file|[a-z]+-extension):\/\/[^\s)]*?):(\d+):(\d+)\)?$/.exec(line.trim()));
  const placed = files.filter((f) => f !== null);
  if (placed.length === 0 || placed.some((f) => !f[1].startsWith(`${origin}/`))) return null;
  const file = placed[0][1].slice(origin.length).replace(/[?#].*$/, '').split('/').pop() ?? '';
  return /^[\w.-]+\.js$/.test(file) ? { message: breakage(error), place: `${file}:${placed[0][2]}:${placed[0][3]}` } : null;
}

const SITES: [RegExp, string][] = [
  [/(^|\.)google\.[a-z.]+$/, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)(ecosia\.org|yahoo\.com|kagi\.com|startpage\.com|search\.brave\.com|qwant\.com|baidu\.com|yandex\.[a-z]+)$/, 'search'],
  [/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|copilot\.microsoft\.com)$/, 'assistant'],
  [/(^|\.)github\.com$/, 'github'],
  [/(^|\.)npmjs\.com$/, 'npm'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)facebook\.com$/, 'facebook'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/^(t\.co|x\.com|(.*\.)?twitter\.com)$/, 'x'],
  [/(^|\.)bsky\.app$/, 'bluesky'],
  [/^(mastodon\..+|post\.lurk\.org|mas\.to|social\.toplap\.org)$/, 'mastodon'],
  [/(^|\.)(discord\.com|discordapp\.com)$/, 'discord'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/^news\.ycombinator\.com$/, 'hacker-news'],
  [/(^|\.)toplap\.org$/, 'toplap'],
  [/(^|\.)strudel\.cc$/, 'strudel'],
  [/(^|\.)(derivative\.ca|touchdesigner\.com)$/, 'touchdesigner'],
  [/^((www\.)?nicholaspjm\.com|nicholaspjm\.github\.io)$/, 'portfolio'],
  [/(^|\.)patreon\.com$/, 'patreon'],
];

/**
 * Time zones of the EU, the rest of the EEA and the UK, with their islands.
 *
 * Counting there may need a yes first, and gobo does not ask, so it leaves
 * them out. The clock is a guess made here, so that nothing is kept or sent.
 * The server checks the country as well, for a clock set to somewhere else.
 */
const LEFT_OUT = new Set([
  ...('Amsterdam Athens Belfast Berlin Bratislava Brussels Bucharest Budapest Busingen Copenhagen Dublin Gibraltar Guernsey '
    + 'Helsinki Isle_of_Man Jersey Lisbon Ljubljana London Luxembourg Madrid Malta Mariehamn Nicosia Oslo Paris Prague Riga '
    + 'Rome Sofia Stockholm Tallinn Vaduz Vienna Vilnius Warsaw Zagreb').split(' ').map((city) => `Europe/${city}`),
  'Asia/Nicosia', 'Asia/Famagusta', 'Arctic/Longyearbyen', 'Atlantic/Jan_Mayen', 'Atlantic/Reykjavik', 'Atlantic/Azores',
  'Atlantic/Canary', 'Atlantic/Madeira', 'Africa/Ceuta', 'America/Cayenne', 'America/Guadeloupe', 'America/Marigot',
  'America/Martinique', 'Indian/Mayotte', 'Indian/Reunion',
]);

/** Whether somebody here would have to be asked first. A clock that names no place, such as UTC, counts as yes. */
export function needsAYes(timeZone: string | undefined): boolean {
  return !timeZone?.includes('/') || timeZone.startsWith('Etc/') || LEFT_OUT.has(timeZone);
}

/** Apps that open links in a browser of their own and often do not say so. */
const APPS: [RegExp, string][] = [
  [/Instagram/, 'instagram'], [/FBAN|FBAV/, 'facebook'], [/LinkedInApp/, 'linkedin'],
  [/musical_ly|Bytedance|TikTok/i, 'tiktok'], [/Twitter/, 'x'],
];

/**
 * Where a visit came from, as one of a fixed list.
 *
 * A link gobo's own posts use can say it itself, `?from=instagram`, because an
 * app on a phone does not pass on where it was. Anything not in the list is
 * 'other', and the address is never kept.
 */
export function sourceOf(referrer: string, search: string, sharedScene: boolean, userAgent = ''): string {
  const said = new URLSearchParams(search).get('from');
  if (said !== null && contract.counts.visit.names.includes(said)) return said;
  if (sharedScene) return 'scene-link';
  const app = APPS.find(([re]) => re.test(userAgent))?.[1];
  if (app !== undefined) return app;
  let host: string;
  try { host = new URL(referrer).hostname.toLowerCase(); } catch { return 'direct'; }
  if (/^(www\.)?gobolive\.cc$/.test(host)) return 'direct';
  return SITES.find(([re]) => re.test(host))?.[1] ?? 'other';
}

/** The browser as one of a few names. */
export function browserFamily(name: string): string {
  const known: [RegExp, string][] = [[/Edge/, 'edge'], [/Opera/, 'opera'], [/Brave/, 'brave'], [/Firefox/, 'firefox'], [/Chrom/, 'chrome'], [/Safari/, 'safari']];
  return known.find(([re]) => re.test(name))?.[1] ?? 'other';
}

/** The system as one of a few names. */
export function systemFamily(name: string): string {
  return ({ macOS: 'mac', Windows: 'windows', Linux: 'linux', iOS: 'ios', Android: 'android' } as Record<string, string>)[name] ?? 'other';
}

/** How long something took, as one of six ranges. */
export function stayFor(seconds: number): string {
  const ends: [number, string][] = [[10, '10s'], [60, '1m'], [300, '5m'], [1800, '30m'], [7200, '2h']];
  return ends.find(([end]) => seconds < end)?.[1] ?? 'longer';
}
