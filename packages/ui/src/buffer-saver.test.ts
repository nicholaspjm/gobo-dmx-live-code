/**
 * Two tabs share one saved scene, so most of these run two savers over one
 * store, the way two tabs do.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { BufferSaver, SAVE_DELAY_MS } from './buffer-saver.js';

let stored = '';
let refuse = false;
let failures = 0;

/** A tab: its editor text, and the saver over the shared store. */
function tab(text: string): { text: string; saver: BufferSaver; type: (t: string, autosave?: boolean) => void } {
  const t = {
    text,
    saver: null as unknown as BufferSaver,
    type(next: string, autosave = true): void { t.text = next; t.saver.edited(autosave); },
  };
  t.saver = new BufferSaver({
    write: (code) => { if (refuse) return false; stored = code; return true; },
    read: () => t.text,
    onFailing: () => { failures++; },
  });
  return t;
}

beforeEach(() => {
  vi.useFakeTimers();
  stored = 'start';
  refuse = false;
  failures = 0;
});
afterEach(() => { vi.useRealTimers(); });

describe('BufferSaver', () => {
  it('saves once typing pauses', () => {
    const a = tab('start');
    a.type('one');
    vi.advanceTimersByTime(SAVE_DELAY_MS - 1);
    a.type('two');
    vi.advanceTimersByTime(SAVE_DELAY_MS - 1);
    expect(stored).toBe('start');
    vi.advanceTimersByTime(1);
    expect(stored).toBe('two');
  });

  it('keeps an edit made just before the tab closes', () => {
    const a = tab('start');
    a.type('last words');
    a.saver.saveEdits();
    expect(stored).toBe('last words');
  });

  it('does not let an old tab closed last put its text over newer work', () => {
    const old = tab('start');
    const busy = tab('start');
    busy.type('the afternoon');
    vi.advanceTimersByTime(SAVE_DELAY_MS);
    old.saver.saveEdits();
    expect(stored).toBe('the afternoon');
  });

  it('keeps edits on closing with autosave off', () => {
    const a = tab('start');
    a.type('unsaved', false);
    vi.advanceTimersByTime(SAVE_DELAY_MS * 10);
    expect(stored).toBe('start');
    a.saver.saveEdits();
    expect(stored).toBe('unsaved');
  });

  it('says once that saving fails, and again if it fails after working', () => {
    const a = tab('start');
    refuse = true;
    a.type('one'); vi.advanceTimersByTime(SAVE_DELAY_MS);
    a.type('two'); vi.advanceTimersByTime(SAVE_DELAY_MS);
    expect(failures).toBe(1);
    refuse = false;
    a.type('three'); vi.advanceTimersByTime(SAVE_DELAY_MS);
    expect(stored).toBe('three');
    refuse = true;
    a.type('four'); vi.advanceTimersByTime(SAVE_DELAY_MS);
    expect(failures).toBe(2);
  });

  it('tries again on closing when the save was refused', () => {
    const a = tab('start');
    refuse = true;
    a.type('one'); vi.advanceTimersByTime(SAVE_DELAY_MS);
    refuse = false;
    a.saver.saveEdits();
    expect(stored).toBe('one');
  });

  it('mentions another tab once, until this one saves', () => {
    const a = tab('start');
    expect(a.saver.otherTabSaved('start')).toBe(false);
    expect(a.saver.otherTabSaved('theirs')).toBe(true);
    expect(a.saver.otherTabSaved('theirs, longer')).toBe(false);
    a.type('mine'); vi.advanceTimersByTime(SAVE_DELAY_MS);
    expect(a.saver.otherTabSaved('theirs again')).toBe(true);
  });
});
