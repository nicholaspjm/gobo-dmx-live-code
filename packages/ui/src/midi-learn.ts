/**
 * Filling in a MIDI number by touching the thing.
 *
 *   wash.dim(midi(|))      move a fader     wash.dim(midi(74))
 *   strb.strobe(pad(|))    hit a pad        strb.strobe(pad(36))
 *
 * The number a fader sends is in a manual nobody has on them. With the cursor
 * where a number is missing, the next fader or pad to move writes its own.
 *
 * Only where one is missing: a number that is there stays, however long the
 * cursor sits beside it during a show.
 *
 * Text in, positions out. main.ts makes the edit.
 */

import type { MidiControl } from '@gobo/core';
import { stripNonCode } from './source-scan.js';

export interface LearnSpot {
  call: 'midi' | 'pad' | 'pads';
  /** What the number replaces: the gap between the brackets or the commas. */
  from: number;
  to: number;
}

const BEFORE = /(?<![\w$.])(midi|pads?)\s*\(([^()'"`]*)$/;
const AFTER = /^([^()'"`]*)/;

/** The gap the cursor is in, or null when it is not in one. */
export function learnSpot(code: string, at: number): LearnSpot | null {
  const lineFrom = code.lastIndexOf('\n', at - 1) + 1;
  const lineTo = code.indexOf('\n', at);
  // With the comments and strings blanked out, which are not calls.
  const left = stripNonCode(code.slice(lineFrom, at)).join('');
  const before = BEFORE.exec(left);
  if (before === null) return null;
  const call = before[1] as LearnSpot['call'];
  // Only pads() takes more than one.
  if (call !== 'pads' && before[2].includes(',')) return null;

  const gapLeft = /\s*$/.exec(before[2])![0];
  const previous = before[2].slice(0, before[2].length - gapLeft.length);
  if (previous !== '' && !previous.endsWith(',')) return null;
  const right = AFTER.exec(code.slice(at, lineTo === -1 ? undefined : lineTo))![1];
  const gapRight = /^\s*/.exec(right)![0];
  const next = right.slice(gapRight.length);
  // The end of the line is a bracket that has not been typed yet.
  const end = code[at + gapRight.length];
  if (next !== '' ? !next.startsWith(',') : end !== ')' && end !== '\n' && end !== undefined) return null;
  // The space after a comma is somebody's formatting and stays.
  return { call, from: previous === '' ? at - gapLeft.length : at, to: at + gapRight.length };
}

/** Whether this is the kind of thing the call reads. */
export function fits(spot: LearnSpot, control: MidiControl): boolean {
  return (spot.call === 'midi') === (control.kind === 'fader');
}

/** A control as a scene writes it. */
export function controlCall({ kind, number }: MidiControl): string {
  return `${kind === 'fader' ? 'midi' : 'pad'}(${number})`;
}
