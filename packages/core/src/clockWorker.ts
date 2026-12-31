/**
 * Clock worker: drives gobo's scheduler from a background thread so DMX
 * output continues when the browser tab is hidden.
 *
 * Chromium throttles main-thread timers on hidden tabs: requestAnimationFrame
 * pauses entirely and setInterval is clamped to 1 Hz. Workers are exempt, so a
 * setInterval in one is not held to that. A Mac can still slow the whole
 * process down while its page is hidden, which the page has to prevent
 * (keep-pace.ts in the UI).
 *
 * The worker's code is a string in the bundle. As a file of its own it would be
 * fetched on every run, and a run made after the laptop has joined a lighting
 * network with no internet would start a scene with no clock behind it.
 *
 * Protocol:
 *   main → worker: { type: 'start', intervalMs: number }
 *   main → worker: { type: 'stop' }
 *   worker → main: 'tick'   (bare string, sent every intervalMs)
 */
export const CLOCK_SOURCE = `
let id = null;
self.onmessage = (ev) => {
  if (id !== null) clearInterval(id);
  id = null;
  if (ev.data.type === 'start') id = setInterval(() => self.postMessage('tick'), ev.data.intervalMs);
};
`;

/** One URL for the life of the page: every run starts a worker from it. */
let _url: string | null = null;

export function createClockWorker(): Worker {
  _url ??= URL.createObjectURL(new Blob([CLOCK_SOURCE], { type: 'text/javascript' }));
  return new Worker(_url);
}
