/**
 * Keep the lights moving at full rate while the tab is out of sight.
 *
 * A browser slows down a page nobody can see. Chrome on a Mac does it to the
 * page's whole process, the clock worker included, so frames went out five
 * times a second instead of forty. Another tab in front is enough, and so is
 * another program's window over this one.
 *
 * A page with an audio output open is not slowed, which is why Strudel never
 * runs into this. So while the page is hidden and has lights to send to, it
 * holds one open with nothing playing into it. It makes no sound, and it is
 * closed again as soon as the page is back in view.
 */

let _wanted = false;
let _watching = false;
let _output: AudioContext | null = null;

/** Say whether a scene is sending to lights. Cheap to call again with the same answer. */
export function keepPace(on: boolean): void {
  if (on === _wanted) return;
  _wanted = on;
  if (on && !_watching) {
    _watching = true;
    document.addEventListener('visibilitychange', refresh);
  }
  refresh();
}

function refresh(): void {
  const needed = _wanted && document.visibilityState === 'hidden';
  if (needed === (_output !== null)) return;
  if (!needed) {
    void _output?.close().catch(() => { /* already closed */ });
    _output = null;
    return;
  }
  try {
    _output = new AudioContext({ latencyHint: 'playback' });
    void _output.resume().catch(() => { /* refused: the page runs slower */ });
  } catch {
    // No audio on this computer. The page runs slower while it is hidden.
  }
}
