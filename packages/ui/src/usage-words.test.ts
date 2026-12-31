import { describe, expect, it } from 'vitest';

import contract from './usage-contract.json';
import { downloadIn, mustStop } from './usage-live.js';
import { breakage, browserFamily, functionsIn, ownFault, sceneProblem, sourceOf, stayFor, systemFamily } from './usage-words.js';

describe('a mistake in a scene', () => {
  it.each([
    ['Unexpected token }', 'scene-syntax'],
    ['line 4: this ( is opened and never closed', 'scene-syntax'],
    ['Unknown fixture "my lamp". Did you mean "rgb"?', 'scene-light'],
    ["line 1: The kind of light goes in quotes, as in fixture(1, 'rgb').", 'scene-light'],
    ['line 2: wash is not defined', 'scene-name'],
    ["Cannot access 'wash' before initialization", 'scene-name'],
    ['line 9: wash.sparkle is not a function', 'scene-method'],
    ['fixture: startChannel must be an integer >= 1 (got 0)', 'scene-value'],
    ['group: needs at least one fixture, strip or group', 'scene-value'],
    ['the venue exploded', 'scene-other'],
  ])('%s is %s', (message, kind) => {
    expect(sceneProblem(message)).toBe(kind);
    expect(contract.problems.names).toContain(kind);
  });

  it('is a syntax one whenever the scene could not be read', () => {
    expect(sceneProblem('red is a name gobo uses', true)).toBe('scene-syntax');
  });
});

describe('the functions in a scene', () => {
  it('are gobo\'s own words, once each', () => {
    expect(functionsIn('const wash = fixture(1, "rgb")\nwash.dim(sine.slow(2)).dim(1)')).toEqual(['fixture', '.dim', 'sine', '.slow']);
  });
  it('are never names, strings or comments', () => {
    const scene = "const venueName = 1 // strobe(1)\n/* laser artnet() */ const x = 'pulse(2)' + `flash`\nvenueName.secretThing()";
    expect(functionsIn(scene)).toEqual([]);
  });
});

describe('a fault in gobo', () => {
  const at = (...lines: string[]): { name: string; message: string; stack: string } => ({
    name: 'TypeError', message: "Cannot read properties of undefined (reading 'myVenue')",
    stack: ["TypeError: Cannot read properties of undefined (reading 'myVenue')", ...lines].join('\n'),
  });
  const SITE = 'https://gobolive.cc';

  it('says the type and the line, and nothing it quotes', () => {
    const fault = ownFault(at('    at tick (https://gobolive.cc/assets/index-Ab_1.js:12:345)', '    at https://gobolive.cc/assets/index-Ab_1.js:2:3'), SITE);
    expect(fault).toEqual({ message: 'TypeError: cannot read a property of undefined', place: 'index-Ab_1.js:12:345' });
  });
  it('is read in Firefox and Safari as well', () => {
    expect(ownFault({ name: 'TypeError', message: 'x is undefined', stack: 'tick@https://gobolive.cc/assets/index.js:1:2\n@https://gobolive.cc/assets/index.js:3:4\n' }, SITE))
      .toEqual({ message: 'TypeError: undefined or null', place: 'index.js:1:2' });
  });
  it.each([
    ['a scene', '    at eval (eval at evalCode (https://gobolive.cc/assets/index.js:1:2), <anonymous>:3:4)'],
    ['a scene in Firefox', 'anonymous@https://gobolive.cc/assets/index.js line 9 > Function:3:4'],
    ['an extension', '    at x (chrome-extension://abcdef/content.js:1:2)'],
    ['another site', '    at x (https://example.com/a.js:1:2)'],
  ])('is not one that ran through %s', (_who, line) => {
    expect(ownFault(at('    at tick (https://gobolive.cc/assets/index.js:12:345)', line), SITE)).toBeNull();
  });
  it('needs a stack to be sure', () => {
    expect(ownFault(new Proxy({}, { get: () => undefined }), SITE)).toBeNull();
    expect(ownFault('a string', SITE)).toBeNull();
    expect(ownFault(null, SITE)).toBeNull();
  });
  it('leaves out a message it does not know', () => {
    expect(breakage(new Error('Nick at 2.0.0.50 said hello'))).toBe('Error');
    expect(breakage({ name: 'my scene', message: 'x' })).toBe('Error');
    expect(breakage(new RangeError('Maximum call stack size exceeded'))).toBe('RangeError: too much recursion');
  });
});

describe('where a visit came from', () => {
  it.each([
    ['https://www.google.com.au/', '', 'google'],
    ['https://github.com/someone/private-repo', '', 'github'],
    ['https://t.co/abc', '', 'x'],
    ['https://notgithub.com/', '', 'other'],
    ['https://intranet.example/people/nick', '', 'other'],
    ['https://gobolive.cc/docs/', '', 'direct'],
    ['', '', 'direct'],
    ['not an address', '', 'direct'],
    ['https://www.google.com/', '?from=instagram', 'instagram'],
    ['https://www.google.com/', '?from=nick', 'google'],
  ])('%s %s is %s', (referrer, search, name) => {
    expect(sourceOf(referrer, search, false)).toBe(name);
    expect(contract.counts.visit.names).toContain(name);
  });
  it('is the app whose own browser it is, which often gives no address', () => {
    const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/23B85';
    expect(sourceOf('', '', false, `${phone} Instagram 410.0`)).toBe('instagram');
    expect(sourceOf('', '', false, `${phone} musical_ly_2026`)).toBe('tiktok');
    expect(sourceOf('', '', false, `${phone} [FBAN/FBIOS]`)).toBe('facebook');
    expect(sourceOf('', '', false, phone)).toBe('direct');
  });
  it('is the link when it was opened from a shared scene', () => {
    expect(sourceOf('https://discord.com/', '', true)).toBe('scene-link');
  });
});

describe('who is left out', () => {
  const HOME = 'Australia/Melbourne';
  const person = { userAgent: 'Mozilla/5.0 (Macintosh) Chrome/143.0 Safari/537.36' };
  it('nobody on the site or in the app', () => {
    expect(mustStop(person, 'gobolive.cc', false, HOME)).toBeNull();
    expect(mustStop(person, 'localhost', true, HOME)).toBeNull();
    expect(mustStop({ ...person, doNotTrack: '0', globalPrivacyControl: false }, 'www.gobolive.cc', false, HOME)).toBeNull();
  });
  it('whoever asked not to be tracked, in the app too', () => {
    expect(mustStop({ ...person, doNotTrack: '1' }, 'gobolive.cc', false, HOME)).toBe('asked-not-to');
    expect(mustStop({ ...person, globalPrivacyControl: true }, 'localhost', true, HOME)).toBe('asked-not-to');
  });
  it('programs', () => {
    expect(mustStop({ ...person, webdriver: true }, 'gobolive.cc', false, HOME)).toBe('robot');
    expect(mustStop({ userAgent: 'Mozilla/5.0 HeadlessChrome/143.0' }, 'gobolive.cc', false, HOME)).toBe('robot');
    expect(mustStop({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }, 'gobolive.cc', false, HOME)).toBe('robot');
    expect(mustStop({ userAgent: 'facebookexternalhit/1.1' }, 'gobolive.cc', false, HOME)).toBe('robot');
    expect(mustStop({ userAgent: '' }, 'gobolive.cc', false, HOME)).toBe('robot');
  });
  it('every other copy', () => {
    for (const host of ['localhost', '127.0.0.1', '192.168.1.4', 'gobolive.cc.example.com', 'notgobolive.cc', '']) {
      expect(mustStop(person, host, false, HOME)).toBe('elsewhere');
    }
  });
  it('the EU, the EEA and the UK, on the site and in the app, and a clock that names no place', () => {
    for (const zone of ['Europe/London', 'Europe/Berlin', 'Europe/Oslo', 'Atlantic/Reykjavik', 'Atlantic/Canary', 'Asia/Nicosia', 'America/Martinique', 'UTC', 'Etc/UTC', 'CET', '', undefined]) {
      expect(mustStop(person, 'gobolive.cc', false, zone), zone).toBe('region');
      expect(mustStop(person, 'localhost', true, zone), zone).toBe('region');
    }
    for (const zone of ['America/New_York', 'Asia/Tokyo', 'Europe/Zurich', 'Europe/Kyiv', 'Europe/Istanbul', 'Atlantic/Bermuda', 'Pacific/Auckland']) {
      expect(mustStop(person, 'gobolive.cc', false, zone), zone).toBeNull();
    }
  });
});

it('browsers and systems have a name in the contract', () => {
  for (const b of ['Google Chrome 143', 'Microsoft Edge 143', 'Opera 1', 'Firefox 145', 'Safari 26', 'Brave 1', 'unknown browser']) {
    expect(contract.browsers).toContain(browserFamily(b));
  }
  for (const s of ['macOS', 'Windows', 'Linux', 'iOS', 'Android', 'unknown system']) expect(contract.systems).toContain(systemFamily(s));
  expect(browserFamily('Microsoft Edge 143')).toBe('edge');
});

it('time is one of six ranges', () => {
  expect([3, 30, 200, 900, 4_000, 90_000].map(stayFor)).toEqual(contract.counts.stay.values);
});

it('a download is known by its file', () => {
  const at = 'https://github.com/nicholaspjm/gobo-dmx-live-code/releases/latest/download/';
  expect(downloadIn(`${at}gobo-mac.dmg`)).toBe('get-mac');
  expect(downloadIn(`${at}gobo-windows.exe`)).toBe('get-windows');
  expect(downloadIn(`${at}gobo-connector-linux`)).toBe('get-connector');
  expect(downloadIn('https://gobolive.cc/docs/')).toBeNull();
  for (const what of ['get-mac', 'get-windows', 'get-connector']) expect(contract.counts.use.names).toContain(what);
});
