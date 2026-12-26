/**
 * What the connector says is wrong with its output.
 *
 * It often runs hidden, started at login, so a send the network refuses is
 * invisible unless the page shows it. Each message carries the whole list, so
 * the page replaces what it had. Connectors before this message send none.
 */

export interface ConnectorProblem {
  /** The same for as long as the problem lasts. */
  id: string;
  /** 'error': light is not arriving. 'warning': it may not be what was meant. */
  level: 'error' | 'warning';
  /** One line of plain text. It can quote the scene, so never put it in as HTML. */
  text: string;
}

const MAX_PROBLEMS = 8;
const MAX_TEXT = 400;

/** The problems in a status message, empty when all is well, or null for any other message. */
export function parseConnectorStatus(raw: unknown): ConnectorProblem[] | null {
  if (typeof raw !== 'string') return null;
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof msg !== 'object' || msg === null || (msg as { type?: unknown }).type !== 'status') return null;
  const listed = (msg as { problems?: unknown }).problems;
  if (!Array.isArray(listed)) return null;

  const out: ConnectorProblem[] = [];
  for (const p of listed.slice(0, MAX_PROBLEMS)) {
    if (typeof p !== 'object' || p === null) continue;
    const { id, level, text } = p as Record<string, unknown>;
    if (typeof text !== 'string' || text.trim() === '') continue;
    out.push({
      id: typeof id === 'string' ? id : text,
      // A level this page has not heard of is shown, but does not turn the bar red.
      level: level === 'error' ? 'error' : 'warning',
      text: text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT),
    });
  }
  return out;
}

/** The universes another page has while this one sends to them too, or null for
 *  any other message. */
export function parseHeld(raw: unknown): number[] | null {
  if (typeof raw !== 'string') return null;
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof msg !== 'object' || msg === null || (msg as { type?: unknown }).type !== 'held') return null;
  const { universes } = msg as { universes?: unknown };
  if (!Array.isArray(universes)) return null;
  return universes.filter((u): u is number => Number.isInteger(u) && (u as number) >= 0).slice(0, 64);
}
