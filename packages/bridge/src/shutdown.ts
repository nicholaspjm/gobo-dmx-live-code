/**
 * Stopping without leaving the rig lit.
 *
 * DMX receivers hold their last value, so a connector that just exits leaves
 * whatever was on stage there with nothing running that could turn it off.
 */

import { BLACKOUT_REPEATS_MS } from './frames.js';

/** Long enough for the last repeat of a blackout to have gone. */
const REPEATS_MS = Math.max(...BLACKOUT_REPEATS_MS) + 10;
/** It exits after this whatever is still outstanding. */
export const SHUTDOWN_LIMIT_MS = 500;

export interface ShutdownSteps {
  /**
   * Stop taking frames and connections. First, because a page streaming forty
   * frames a second would light the rig again straight after the blackout.
   */
  stopInput: () => void;
  /** Darken everything lit. */
  darken: () => void;
  /** Whether a blackout still has repeats to send. */
  repeating: () => boolean;
  /** Whatever a protocol says last. */
  farewell: () => void;
  /** Resolves when every packet has left. */
  flushed: () => Promise<void>;
}

/**
 * One shutdown, however many times it is asked for: Ctrl+C under npm delivers
 * the signal twice, once from the terminal and once passed on by npm.
 */
export function createShutdown(steps: ShutdownSteps, limitMs = SHUTDOWN_LIMIT_MS): () => Promise<void> {
  let running: Promise<void> | null = null;

  async function run(): Promise<void> {
    steps.stopInput();
    steps.darken();
    if (steps.repeating()) await new Promise((done) => setTimeout(done, REPEATS_MS));
    steps.farewell();
    await steps.flushed();
  }

  return () => {
    running ??= Promise.race([
      run().catch((err: Error) => console.error(`[bridge] while stopping: ${err.message}`)),
      new Promise<void>((done) => { setTimeout(done, limitMs).unref(); }),
    ]);
    return running;
  };
}

/**
 * Carry on when there is nowhere left to print.
 *
 * Closing the terminal takes the output away as well. Every line after that is
 * an error on the stream, and an error nobody listens for ends up in the
 * handler below, which prints it, which is the next error. So the connector
 * would never get as far as leaving.
 */
export function ignoreLostOutput(streams: readonly SignalSource[]): void {
  for (const stream of streams) stream.on('error', () => { /* nobody to tell */ });
}

/** The part of `process`, or of a stream, this needs. */
export interface SignalSource {
  // any, because each event passes its own arguments.
  on(event: string, listener: (...args: any[]) => void): unknown;
}

/**
 * Shut down properly when told to stop, and leave with code 0: being asked to
 * stop is not a failure, and systemd's Restart=on-failure would bring it back.
 * Windows cannot warn a program that is being ended from Task Manager.
 */
export function stopOnSignals(
  proc: SignalSource,
  shutdown: () => Promise<void>,
  exit: (code: number) => void,
  platform: string = process.platform,
): void {
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', ...(platform === 'win32' ? ['SIGBREAK'] : [])];
  for (const signal of signals) {
    proc.on(signal, () => void shutdown().then(() => exit(0)));
  }
  // The process is in an unknown state and has to go, but not before trying to
  // take the light with it.
  proc.on('uncaughtException', (err: Error) => {
    console.error(`[bridge] stopping after an unexpected error: ${err?.stack ?? err}`);
    void shutdown().then(() => exit(1));
  });
}
