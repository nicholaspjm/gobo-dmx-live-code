/**
 * Noticing a page that has gone without saying so.
 *
 * A tablet that drops off the Wi-Fi closes nothing. Its socket stays open here
 * until the operating system gives up, which can take many minutes, and its
 * last look would hold for all of them. So every client is pinged, and one that
 * stops answering is cut off, which darkens what it was lighting the same way a
 * closed tab does. Browsers answer pings by themselves, a stalled page too.
 */

export const PING_EVERY_MS = 5000;
/** Pings in a row that may go unanswered before a client is cut off. */
export const MISSED_PINGS = 2;

export interface PingedSocket {
  ping(): void;
  terminate(): void;
}

export interface Heartbeat<S> {
  /** This client was heard from: a pong, or anything else it sent. */
  alive(client: S): void;
  /** Ping everyone, and cut off whoever has stopped answering. */
  beat(): void;
}

export function createHeartbeat<S extends PingedSocket & object>(clients: () => Iterable<S>): Heartbeat<S> {
  const unanswered = new WeakMap<S, number>();
  return {
    alive(client) {
      unanswered.set(client, 0);
    },
    beat() {
      for (const client of clients()) {
        const missed = unanswered.get(client) ?? 0;
        if (missed >= MISSED_PINGS) {
          client.terminate();
          continue;
        }
        unanswered.set(client, missed + 1);
        client.ping();
      }
    },
  };
}
