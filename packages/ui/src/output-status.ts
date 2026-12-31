/**
 * Where DMX is going, in the words of the status line.
 *
 * artnet() and friends only queue a message for the connector. With none
 * running the scene still evaluates and the visualizer still animates, so
 * nothing on screen says the rig is receiving nothing. The status line names
 * the target on every run, and says when it is not being reached.
 *
 * Handed the state of the links rather than reading it, so it can be tested.
 */

import type { ConnectorProblem, LocalNetwork } from '@gobo/core';
import { artnetTargetProblem, isLoopbackHost } from './artnet-target.js';

export interface Links {
  /** The td() receiver, or null when the scene does not use one. */
  td: { url: string; connected: boolean } | null;
  /** The output the connector was given, or null when the scene chose none. */
  connector: { config: Record<string, unknown>; delivered: boolean } | null;
  networks: readonly LocalNetwork[];
  /** What the connector says is wrong with its output. */
  problems: readonly ConnectorProblem[];
  /** The universes another gobo page has the use of. See getHeldUniverses(). */
  held?: readonly number[];
  /** The universes the scene drives. */
  universes?: readonly number[];
  /** False when the scene names no output and uses the one it was left. */
  named?: boolean;
  /** What runs the scene here, which takes them back. */
  runKeys?: string;
  usb: {
    connected: boolean;
    /** The scene calls usb(), as opposed to a box that is only plugged in. */
    named: boolean;
    /** It was unplugged and has not come back. */
    lost: boolean;
  };
}

export interface OutputState {
  /** Every output in use, for "running · …". */
  text: string;
  /** The call that chose the output, for use inside a longer sentence. */
  short: string;
  /** False when any output in use is not being reached. `short` is then that one. */
  delivered: boolean;
}

/** The outputs in use, or null when there are none. */
export function describeLinks(links: Links): OutputState | null {
  const all: OutputState[] = [];
  if (links.td) all.push({ text: `td() → ${links.td.url}`, short: 'td()', delivered: links.td.connected });
  if (links.connector) all.push(describeConnector(links.connector, links.networks));
  const { usb } = links;
  if (usb.named || (all.length === 0 && (usb.connected || usb.lost))) {
    all.push({ text: 'usb', short: 'usb()', delivered: usb.connected });
  }
  if (all.length === 0) return null;
  const missing = all.find((o) => !o.delivered);
  return {
    text: all.map((o) => o.text).join(' + '),
    short: (missing ?? all[0]).short,
    delivered: missing === undefined,
  };
}

function describeConnector(out: { config: Record<string, unknown>; delivered: boolean }, networks: readonly LocalNetwork[]): OutputState {
  const c = out.config as {
    mode?: string;
    artnet?: { host?: string; port?: number };
    osc?: { host?: string; port?: number };
    sacn?: { universe?: number };
  };
  const mode = String(c.mode ?? 'unknown');
  let text = mode;
  // artnet() with no address sends to this machine, which is right for a
  // visualiser or TouchDesigner here and silent for a node on the network. The
  // bare address reads as a destination either way, so the line says which.
  if (mode === 'artnet') {
    const host = c.artnet?.host ?? '?';
    const port = c.artnet?.port ?? 6454;
    if (isLoopbackHost(host)) {
      text = `art-net to this computer only (${host}:${port}), artnet('node ip') for the rig`;
    } else if (artnetTargetProblem(host, networks) !== null) {
      text = `art-net ${host}:${port}, which this computer cannot reach: see outputs`;
    } else {
      text = `art-net ${host}:${port}`;
    }
  }
  else if (mode === 'osc') text = `osc ${c.osc?.host ?? '?'}:${c.osc?.port ?? 9000}`;
  else if (mode === 'sacn') text = `sacn base universe ${c.sacn?.universe ?? 1}`;
  else if (mode === 'mock') text = 'mock (console only)';
  return { text, short: `${mode}()`, delivered: out.delivered };
}

/**
 * The status line for a running scene.
 *
 * `note` is what the run itself had to say. The bar shows a short mark for it,
 * short enough to keep the output name on the line; `full` has the text.
 *
 * `swapKeys` is given while the editor holds a different scene from the one on
 * the rig, and is what swaps them. Nothing else on screen explains where the
 * light is coming from then, so the line does.
 */
export function runningStatus(
  links: Links, note: string | null, hint: string, swapKeys: string | null = null,
): { kind: '' | 'ok' | 'error'; msg: string; full?: string } {
  const running = swapKeys === null ? 'running' : 'the last scene is running';
  const out = describeLinks(links);
  if (out && !out.delivered) {
    const msg = out.short !== 'usb()'
      ? links.named === false
        ? `${running}, but ${out.short}, kept from an earlier run, is not getting through. ${hint} Reload the page to drop it.`
        : `${running}, but ${out.short} is not getting through. ${hint}`
      : links.usb.lost
        ? `${running}, but the usb interface is unplugged. Plug it back in and it picks up where the scene is.`
        : `${running}, but the usb interface is disconnected. ${hint}`;
    return { kind: 'error', msg };
  }

  // Only while the scene uses the connector: what it cannot do with an output
  // nobody asked for is no concern of this scene's.
  const problems = links.connector ? links.problems : [];
  const failing = problems.find((p) => p.level === 'error');
  if (failing) return { kind: 'error', msg: `${running}, but ${failing.text}` };

  const held = links.connector ? links.held ?? [] : [];
  if (held.length > 0) {
    const all = (links.universes ?? held).every((u) => held.includes(u));
    const what = all ? 'the lights' : `universe ${held.join(', ')}`;
    return { kind: '', msg: `${running}, but another gobo tab has ${what} · ${links.runKeys ?? 'run'} takes ${held.length > 1 || all ? 'them' : 'it'} back` };
  }

  const full = [note, ...problems.map((p) => p.text)].filter((n) => n !== null).join(' ');
  const where = `${out ? ` · ${out.text}` : ''}${full === '' ? '' : ' · ⚠ see log'}`;
  return {
    kind: swapKeys === null ? 'ok' : '',
    msg: swapKeys === null
      ? `✓ running${where}`
      : `the last scene is still running${where} · ${swapKeys} swaps this one in`,
    ...(full === '' ? {} : { full }),
  };
}
