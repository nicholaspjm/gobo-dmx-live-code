/**
 * What to do when something else already has the bridge's port.
 *
 * It is nearly always gobo's own connector, which starts at login with no
 * window. The app uses that one. Anything else has to be closed first.
 */

/** Whether the answer from the port is gobo's, going by the page it sends. */
export function isGobo(body: string): boolean {
  return /^gobo bridge running/.test(body) || /<title>[^<]*gobo/i.test(body);
}

/** The failure page's paragraphs, as HTML. `retryUrl` checks the port again. */
export function portTakenPage(retryUrl: string): string[] {
  return [
    'Another program is using port 3001, which gobo needs for sending to your lights.',
    `Close it. Then <a href="${retryUrl}">try again</a>.`,
  ];
}

/** Looks in a row that have to find the port free. A connector that is updating
 *  itself is away for a second or two, and the port is still its own. */
export const FREE_LOOKS = 3;

/**
 * Returns what to call every couple of seconds while another gobo is doing the
 * sending. Once that one has gone it starts ours, and answers true.
 */
export function createTakeOver(opts: {
  isFree: () => Promise<boolean>;
  start: () => Promise<void>;
}): () => Promise<boolean> {
  let free = 0;
  let busy = false;
  let done = false;
  return async () => {
    if (done) return true;
    if (busy) return false;
    busy = true;
    try {
      free = await opts.isFree() ? free + 1 : 0;
      if (free < FREE_LOOKS) return false;
      await opts.start();
      done = true;
    } catch {
      free = 0;                                   // somebody else was quicker
    } finally {
      busy = false;
    }
    return done;
  };
}
