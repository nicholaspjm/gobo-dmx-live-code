/**
 * The bundled library, packed.
 *
 * Thousands of modes as plain fixture files come to 18 MB, nearly all of it the
 * same channels said again for every mode of a light. Packed, a light lists
 * each of its channels once and a mode is the numbers of the ones it uses.
 *
 * One light per line, so an update to the library reads as the lights that
 * changed.
 */

import type { ChannelDef, ChannelSlot } from '../fixtures.js';
import { finishLight, type LightMode, type NamedLight } from './light.js';

/** [name, 1 when it is a strobe, its channels, its modes]. A mode is its name,
 *  how many channels it takes, and which of them do something: a number is one
 *  of the light's channels at the next address, and a negative one skips that
 *  many addresses. */
type PackedLight = [name: string, strobe: 0 | 1, channels: string[], modes: Array<[string, number, number[]]>];

export interface PackedLibrary {
  version: 1;
  /** Lights by maker. */
  makers: Record<string, PackedLight[]>;
}

const TYPE_CODES: Readonly<Record<string, ChannelDef['type']>> = {
  i: 'intensity', c: 'color', p: 'position', s: 'strobe', o: 'control',
};
const CODE_OF = Object.fromEntries(Object.entries(TYPE_CODES).map(([code, type]) => [type, code]));

/** "0 open|10 red|20-29 blue": where each slot starts, and where it ends when
 *  that is not just before the next. */
function packSlots(slots: readonly ChannelSlot[]): string {
  return slots.map((slot, i) => {
    const from = slot.value ?? slot.from ?? 0;
    const to = slot.value ?? slot.to ?? from;
    const next = slots[i + 1];
    const until = next === undefined ? 255 : (next.value ?? next.from ?? 0) - 1;
    return `${from}${to === until ? '' : `-${to}`} ${slot.name}`;
  }).join('|');
}

function unpackSlots(packed: string): ChannelSlot[] {
  const parts = packed.split('|').map((p) => {
    const m = /^(\d+)(?:-(\d+))? (.*)$/.exec(p);
    if (m === null) throw new Error('the light library is damaged');
    return { from: Number(m[1]), to: m[2] === undefined ? undefined : Number(m[2]), name: m[3] };
  });
  return parts.map(({ from, to, name }, i) => {
    const end = to ?? (parts[i + 1]?.from ?? 256) - 1;
    return end === from ? { name, value: from } : { name, from, to: end };
  });
}

function packChannel(ch: ChannelDef): string {
  if (ch.type === 'strip') return `*${ch.name};${ch.pixelLayout};${ch.pixelCount};${ch.columns ?? ''}`;
  return `${CODE_OF[ch.type]}${ch.name};${ch.open ?? ''};${ch.slots === undefined ? '' : packSlots(ch.slots)}`.replace(/;+$/, '');
}

function unpackChannel(packed: string): Omit<ChannelDef, 'offset'> & { span: number } {
  const [head, second, third, fourth] = packed.split(';', 4);
  const name = head.slice(1);
  if (head[0] === '*') {
    const layout = second as 'rgb' | 'rgbw' | 'mono';
    const pixelCount = Number(third);
    const out = { name, type: 'strip' as const, pixelCount, pixelLayout: layout, span: pixelCount * (layout === 'rgbw' ? 4 : layout === 'mono' ? 1 : 3) };
    return fourth ? { ...out, columns: Number(fourth) } : out;
  }
  const out: Omit<ChannelDef, 'offset'> & { span: number } = { name, type: TYPE_CODES[head[0]], span: 1 };
  // A slot name may hold a semicolon, so this is read from the whole string.
  if (third) out.slots = unpackSlots(packed.slice(head.length + second.length + 2));
  if (second) out.open = Number(second);
  return out;
}

export function packLight(light: NamedLight): PackedLight {
  const pool: string[] = [];
  const modes = light.modes.map((mode): [string, number, number[]] => {
    const list: number[] = [];
    let at = 0;
    for (const ch of mode.channels) {
      if (ch.offset > at) list.push(at - ch.offset);
      const packed = packChannel(ch);
      let i = pool.indexOf(packed);
      if (i < 0) i = pool.push(packed) - 1;
      list.push(i);
      at = ch.offset + unpackChannel(packed).span;
    }
    return [mode.name, mode.channelCount, list];
  });
  return [light.name, light.strobe ? 1 : 0, pool, modes];
}

export function unpackLight(manufacturer: string, [name, strobe, pool, modes]: PackedLight): NamedLight {
  const channels = pool.map(unpackChannel);
  return {
    name,
    manufacturer,
    strobe: strobe === 1,
    modes: modes.map(([mode, channelCount, list]) => {
      let at = 0;
      const placed: ChannelDef[] = [];
      for (const i of list) {
        if (i < 0) { at -= i; continue; }
        const { span, ...ch } = channels[i];
        placed.push({ offset: at, ...ch });
        at += span;
      }
      return { name: mode, channelCount, channels: placed };
    }),
  };
}

/** Every mode of every light in the library, by id. */
export function unpackLibrary(library: PackedLibrary): Map<string, LightMode> {
  if (library?.version !== 1) throw new Error('the light library is damaged');
  const taken = new Set<string>();
  const out = new Map<string, LightMode>();
  for (const [maker, lights] of Object.entries(library.makers)) {
    for (const light of lights) {
      for (const mode of finishLight(unpackLight(maker, light), taken)) out.set(mode.id, mode);
    }
  }
  return out;
}

/** The library as the file it is kept in, one light to a line. */
export function writeLibrary(makers: ReadonlyMap<string, readonly NamedLight[]>): string {
  const blocks = [...makers].map(([maker, lights]) =>
    `${JSON.stringify(maker)}:[\n${lights.map((l) => JSON.stringify(packLight(l))).join(',\n')}\n]`);
  return `{"version":1,"makers":{\n${blocks.join(',\n')}\n}}\n`;
}
