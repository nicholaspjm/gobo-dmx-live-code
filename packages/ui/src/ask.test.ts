import { describe, it, expect, beforeEach } from 'vitest';

import { createAsk, type AskElements, type Question } from './ask.js';

/** Just enough of an element: text, listeners, and a dialog's open state. */
class FakeElement {
  textContent: string | null = '';
  open = false;
  focused = false;
  private listeners: Record<string, Array<() => void>> = {};
  addEventListener(type: string, fn: () => void): void { (this.listeners[type] ??= []).push(fn); }
  fire(type: string): void { for (const fn of this.listeners[type] ?? []) fn(); }
  focus(): void { this.focused = true; }
  showModal(): void {
    if (this.open) throw new Error('InvalidStateError');
    this.open = true;
  }
  /** The browser queues the close event rather than firing it here. */
  closes = 0;
  close(): void { this.open = false; this.closes++; }
}

const question: Question = { title: 'Load it?', body: 'It replaces your scene.', yes: 'replace it', no: 'keep mine' };

let els: Record<'dialog' | 'title' | 'body' | 'yes' | 'no', FakeElement>;
let ask: (q: Question) => Promise<boolean>;

beforeEach(() => {
  els = {
    dialog: new FakeElement(), title: new FakeElement(), body: new FakeElement(),
    yes: new FakeElement(), no: new FakeElement(),
  };
  ask = createAsk(els as unknown as AskElements);
});

describe('ask', () => {
  it('shows the question with the focus on the answer that changes nothing', () => {
    void ask(question);
    expect(els.dialog.open).toBe(true);
    expect(els.title.textContent).toBe('Load it?');
    expect(els.yes.textContent).toBe('replace it');
    expect(els.no.focused).toBe(true);
  });

  it('answers with the button pressed and closes', async () => {
    const yes = ask(question);
    els.yes.fire('click');
    expect(await yes).toBe(true);
    expect(els.dialog.open).toBe(false);

    const no = ask(question);
    els.no.fire('click');
    expect(await no).toBe(false);
  });

  it('takes Escape as no', async () => {
    const answer = ask(question);
    els.dialog.open = false;
    els.dialog.fire('close');
    expect(await answer).toBe(false);
  });

  it('answers no to a question a newer one replaces, and keeps the newer one waiting', async () => {
    const first = ask(question);
    const second = ask({ ...question, title: 'Something else?' });
    // The first dialog's close event arrives only now.
    els.dialog.fire('close');
    expect(await first).toBe(false);
    expect(els.dialog.open).toBe(true);
    els.yes.fire('click');
    expect(await second).toBe(true);
  });
});
