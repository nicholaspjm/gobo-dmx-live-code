/**
 * Asking a yes or no question without stopping the lights.
 *
 * window.confirm() blocks the page's only thread, and the clock's ticks, the
 * DMX frames and the sends all run on it, so the rig would hold one frame
 * until somebody answered. This asks in a <dialog> of the page's own: the
 * browser keeps the focus inside it, Escape is a no, and the stop key still
 * works, because everything else carries on behind it.
 */

export interface Question {
  title: string;
  body: string;
  /** What the button that goes ahead says, as an action: 'replace it'. */
  yes: string;
  /** What the button that does not says. */
  no: string;
}

/** The elements the dialog is made of. */
export interface AskElements {
  dialog: Pick<HTMLDialogElement, 'open' | 'showModal' | 'close' | 'addEventListener'>;
  title: Pick<HTMLElement, 'textContent'>;
  body: Pick<HTMLElement, 'textContent'>;
  yes: Pick<HTMLElement, 'textContent' | 'addEventListener'>;
  no: Pick<HTMLElement, 'textContent' | 'addEventListener' | 'focus'>;
}

/** Build the asking function over one dialog element. */
export function createAsk(els: AskElements): (q: Question) => Promise<boolean> {
  let answer: ((yes: boolean) => void) | null = null;

  function finish(yes: boolean): void {
    const waiting = answer;
    answer = null;
    if (els.dialog.open) els.dialog.close();
    waiting?.(yes);
  }

  els.yes.addEventListener('click', () => finish(true));
  els.no.addEventListener('click', () => finish(false));
  // Escape. The event arrives after the dialog has closed, and by then a
  // second question may be up; that one is still waiting for its own answer.
  els.dialog.addEventListener('close', () => { if (!els.dialog.open) finish(false); });

  return (q) => {
    // One question at a time: a new one is the answer "no" to the last.
    finish(false);
    els.title.textContent = q.title;
    els.body.textContent = q.body;
    els.yes.textContent = q.yes;
    els.no.textContent = q.no;
    return new Promise<boolean>((resolve) => {
      answer = resolve;
      els.dialog.showModal();
      // Enter on a dialog nobody has read keeps things as they are.
      els.no.focus();
    });
  };
}

let _ask: ((q: Question) => Promise<boolean>) | null = null;

/** Ask in the page's dialog. Resolves false for no, Escape, or a newer question. */
export function ask(q: Question): Promise<boolean> {
  const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
  _ask ??= createAsk({
    dialog: el('ask-dialog') as HTMLDialogElement,
    title: el('ask-title'),
    body: el('ask-body'),
    yes: el('ask-yes'),
    no: el('ask-no'),
  });
  return _ask(q);
}
