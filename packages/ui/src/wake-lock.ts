/**
 * Keep the screen on while a scene runs.
 *
 * A show can go an hour without a key being pressed. If the computer sleeps in
 * that time the page and the connector stop together, with nothing left to
 * change the lights.
 *
 * The browser drops the lock whenever the tab is hidden, so it is asked for
 * again when the tab comes back. It can also refuse, on a low battery or on a
 * page served over plain http, and there is nothing to do about that here.
 */

interface Sentinel {
  readonly released: boolean;
  release(): Promise<void>;
}
interface WakeLockApi {
  request(type: 'screen'): Promise<Sentinel>;
}

let _wanted = false;
let _held: Sentinel | null = null;
let _asking = false;
let _watching = false;

/** Hold the lock or let it go. Cheap to call again with the same answer. */
export function keepAwake(on: boolean): void {
  if (on === _wanted) return;
  _wanted = on;
  if (on) {
    if (!_watching) {
      _watching = true;
      document.addEventListener('visibilitychange', () => { void ask(); });
    }
    void ask();
    return;
  }
  void _held?.release().catch(() => { /* already gone */ });
  _held = null;
}

async function ask(): Promise<void> {
  const api = (navigator as unknown as { wakeLock?: WakeLockApi }).wakeLock;
  if (!api || !_wanted || _asking || document.visibilityState !== 'visible') return;
  if (_held && !_held.released) return;
  _asking = true;
  try {
    const lock = await api.request('screen');
    // Stopped while the browser was deciding.
    if (_wanted) _held = lock;
    else await lock.release();
  } catch {
    // Refused. Asked again the next time the tab comes to the front.
  } finally {
    _asking = false;
  }
}
