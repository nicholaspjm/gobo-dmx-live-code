import { describe, it, expect } from 'vitest';

import { hasCmdKey, isHandheld, isMacSafari } from './platform.js';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/';
const SAFARI = `${MAC}605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15`;
const CHROME = `${MAC}537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36`;
const PIXEL = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

describe('isHandheld', () => {
  it('knows phones, and an iPad that says it is a Mac', () => {
    expect(isHandheld({ userAgent: PIXEL, maxTouchPoints: 5 })).toBe(true);
    expect(isHandheld({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(true);
    expect(isHandheld({ userAgent: SAFARI, maxTouchPoints: 5 })).toBe(true);
  });

  it('does not take a computer for one, with or without a touch screen', () => {
    expect(isHandheld({ userAgent: SAFARI, maxTouchPoints: 0 })).toBe(false);
    expect(isHandheld({ userAgent: CHROME, maxTouchPoints: 0 })).toBe(false);
    expect(isHandheld({ userAgent: WINDOWS, maxTouchPoints: 10 })).toBe(false);
  });
});

describe('isMacSafari', () => {
  it('is Safari and not a browser that mentions it', () => {
    expect(isMacSafari({ userAgent: SAFARI, maxTouchPoints: 0 })).toBe(true);
    expect(isMacSafari({ userAgent: CHROME, maxTouchPoints: 0 })).toBe(false);
    expect(isMacSafari({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(false);
  });
});

describe('hasCmdKey', () => {
  it('is every Apple machine and nothing else', () => {
    for (const userAgent of [SAFARI, CHROME, IPHONE]) expect(hasCmdKey({ userAgent })).toBe(true);
    for (const userAgent of [WINDOWS, PIXEL]) expect(hasCmdKey({ userAgent })).toBe(false);
  });
});
