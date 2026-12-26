/**
 * GDTF files (.gdtf), the format most makers publish and most desks read.
 *
 * A GDTF is a zip with a description.xml in it. A mode lists its channels with
 * their addresses, and every channel belongs to a piece of the light's body. A
 * light with pixels draws one pixel and refers to it as many times as there
 * are, so a channel on that pixel is there once for every reference.
 */

import type { RawChannel, RawLight, RawMode } from './light.js';
import { slotsOf } from './light.js';
import { isUnused, openValue } from './roles.js';
import { childOf, childrenOf, parseXml, type XmlNode } from './xml.js';

/** The largest description this reads, unpacked. */
const MAX_XML_BYTES = 32 * 1024 * 1024;

/** One file out of a zip. */
export async function fileInZip(zip: Uint8Array, wanted: string): Promise<string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const broken = (): Error => new Error('the file is damaged, or is not a GDTF');
  try {
    let end = zip.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw broken();
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    for (let i = 0; i < count; i++) {
      if (view.getUint32(at, true) !== 0x02014b50) throw broken();
      const method = view.getUint16(at + 10, true);
      const packed = view.getUint32(at + 20, true);
      const size = view.getUint32(at + 24, true);
      const nameLength = view.getUint16(at + 28, true);
      const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
      if (name.toLowerCase() === wanted) {
        if (size > MAX_XML_BYTES) throw broken();
        const local = view.getUint32(at + 42, true);
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const bytes = zip.slice(start, start + packed);
        if (method === 0) return new TextDecoder().decode(bytes);
        if (method !== 8) throw broken();
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        const reader = stream.getReader();
        const decoder = new TextDecoder();
        let out = '';
        let total = 0;
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
          total += part.value.length;
          // The size a zip gives is only what it claims.
          if (total > MAX_XML_BYTES) { await reader.cancel(); throw broken(); }
          out += decoder.decode(part.value, { stream: true });
        }
        return out + decoder.decode();
      }
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
  } catch {
    throw broken();
  }
  throw broken();
}

const ROLES: Readonly<Record<string, string>> = {
  Dimmer: 'dim', Pan: 'pan', Tilt: 'tilt', PanRotate: 'panSpin', TiltRotate: 'tiltSpin',
  PositionMSpeed: 'speed', PanTiltSpeed: 'speed',
  ColorAdd_R: 'red', ColorAdd_G: 'green', ColorAdd_B: 'blue', ColorAdd_W: 'white',
  ColorAdd_RY: 'amber', ColorAdd_GY: 'lime', ColorAdd_UV: 'uv', ColorAdd_WW: 'warmWhite', ColorAdd_CW: 'coldWhite',
  ColorAdd_C: 'cyan', ColorAdd_M: 'magenta', ColorAdd_Y: 'yellow', ColorAdd_BM: 'indigo',
  ColorRGB_Red: 'red', ColorRGB_Green: 'green', ColorRGB_Blue: 'blue',
  ColorSub_C: 'cyan', ColorSub_M: 'magenta', ColorSub_Y: 'yellow',
  HSB_Hue: 'hue', HSB_Saturation: 'saturation', HSB_Brightness: 'value',
  CTO: 'cto', CTC: 'cto', CTB: 'ctb', Zoom: 'zoom', Iris: 'iris', StrobeFrequency: 'strobe', StrobeDuration: 'strobeDuration',
};

/** The same for attributes that carry a number: Gobo1, Shutter2, Frost1. */
const NUMBERED: ReadonlyArray<[RegExp, string]> = [
  [/^Shutter\d+/, 'strobe'], [/^Focus\d+$/, 'focus'], [/^Frost\d+$/, 'frost'],
  [/^Gobo\d+(?:SelectShake|SelectSpin|SelectEffects|WheelSpin|WheelShake)?$/, 'gobo'], [/^Gobo\d+Pos/, 'goboRotation'],
  [/^Color\d+(?:WheelIndex|WheelSpin|WheelRandom)?$/, 'color'], [/^Prism\d+(?:SelectSpin|Macro)?$/, 'prism'], [/^Prism\d+Pos/, 'prismRotation'],
  [/^ColorMacro\d+$/, 'macro'], [/^(?:Fog|Haze)\d+$/, 'fog'], [/^Fan(?:s|\d+)?$/, 'fan'],
];

/** The first byte of a value written as 512/2: a number, over how many bytes. */
function firstByte(value: string | undefined): number {
  const [n, bytes] = (value ?? '0/1').split('/');
  const size = Math.max(1, Math.min(4, Number.parseInt(bytes ?? '1', 10) || 1));
  return Math.min(255, Math.floor((Number.parseInt(n, 10) || 0) / 256 ** (size - 1)));
}

function readChannel(node: XmlNode): RawChannel | null {
  const logical = childOf(node, 'LogicalChannel');
  const attribute = logical?.attrs.Attribute ?? '';
  if (attribute === '' || attribute === 'NoFeature' || isUnused(attribute)) return null;
  const role = ROLES[attribute] ?? NUMBERED.find(([re]) => re.test(attribute))?.[1];
  // A maker's own attribute is written like the standard ones: ColorMixMode.
  const raw: RawChannel = { label: attribute.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/_/g, ' ') };
  if (role !== undefined) raw.role = role;

  const starts: Array<{ name: string; from: number }> = [];
  for (const fn of childrenOf(logical, 'ChannelFunction')) {
    const sets = childrenOf(fn, 'ChannelSet').filter((s) => (s.attrs.Name ?? '').trim() !== '');
    if (sets.length === 0) starts.push({ name: fn.attrs.Name ?? '', from: firstByte(fn.attrs.DMXFrom) });
    for (const set of childrenOf(fn, 'ChannelSet')) starts.push({ name: set.attrs.Name ?? '', from: firstByte(set.attrs.DMXFrom) });
  }
  starts.sort((a, b) => a.from - b.from);
  const ranges = starts.map((s, i) => ({
    name: s.name,
    from: s.from,
    to: Math.max(s.from, (starts.slice(i + 1).find((n) => n.from > s.from)?.from ?? 256) - 1),
  }));
  const slots = slotsOf(ranges);
  if (slots !== undefined) raw.slots = slots;
  if (role === 'strobe') {
    const open = openValue(ranges);
    if (open !== undefined) raw.open = open;
  }
  return raw;
}

/** For every piece of the body that is referred to, the addresses it is at. */
function referencesIn(geometries: XmlNode | undefined): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const walk = (node: XmlNode): void => {
    for (const child of node.children) {
      if (child.name === 'GeometryReference') {
        const breaks = childrenOf(child, 'Break');
        const at = breaks.find((b) => b.attrs.DMXBreak === '1') ?? breaks[0];
        const target = child.attrs.Geometry ?? '';
        out.set(target, [...(out.get(target) ?? []), Number.parseInt(at?.attrs.DMXOffset ?? '1', 10) || 1]);
      } else walk(child);
    }
  };
  if (geometries !== undefined) walk(geometries);
  return out;
}

export function readGdtfDescription(source: string): RawLight {
  const type = childOf(parseXml(source), 'FixtureType');
  if (type === undefined) throw new Error('the file is damaged, or is not a GDTF');
  const references = referencesIn(childOf(type, 'Geometries'));
  const modes = childrenOf(childOf(type, 'DMXModes'), 'DMXMode').map((mode): RawMode => {
    const channels: Array<RawChannel | null> = [];
    const put = (at: number, raw: RawChannel | null): void => {
      if (at < 0 || at > 511) return;
      while (channels.length <= at) channels.push(null);
      channels[at] = raw;
    };
    for (const node of childrenOf(childOf(mode, 'DMXChannels'), 'DMXChannel')) {
      // Another break is another start address, which is another light here.
      if (/^[2-9]/.test(node.attrs.DMXBreak ?? '1')) continue;
      const offsets = (node.attrs.Offset ?? '').split(',').map((n) => Number.parseInt(n, 10)).filter((n) => n > 0);
      if (offsets.length === 0) continue;
      const raw = readChannel(node);
      for (const base of references.get(node.attrs.Geometry ?? '') ?? [1]) {
        offsets.forEach((offset, i) => put(base + offset - 2, raw === null || i > 1 ? null
          : i === 0 ? raw : { label: raw.label, role: raw.role, fine: true }));
      }
    }
    return { name: mode.attrs.Name ?? '', channels };
  });
  return {
    name: type.attrs.LongName || type.attrs.Name || 'Light',
    manufacturer: type.attrs.Manufacturer ?? '',
    modes,
  };
}

export async function readGdtf(file: Uint8Array): Promise<RawLight> {
  return readGdtfDescription(await fileInZip(file, 'description.xml'));
}
