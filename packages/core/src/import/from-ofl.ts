/**
 * Open Fixture Library files (.json).
 *
 * Every channel lists what it can do as capabilities with a type, so little is
 * left to its label. A light with pixels describes one pixel's channels as
 * templates, and each mode says for which pixels, in what order.
 */

import type { RawChannel, RawLight, RawMode } from './light.js';
import { slotsOf } from './light.js';
import { colourIn, isUnused, openValue, roleIn } from './roles.js';

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown): string => (typeof x === 'string' ? x : '');

interface Range { name: string; from: number; to: number; shut?: boolean; open?: boolean }

/** Capability types that say what their channel is for. */
const ROLES: Readonly<Record<string, string>> = {
  Intensity: 'dim', Pan: 'pan', Tilt: 'tilt', PanTiltSpeed: 'speed',
  PanContinuous: 'panSpin', TiltContinuous: 'tiltSpin',
  ShutterStrobe: 'strobe', StrobeSpeed: 'strobe', ColorPreset: 'macro', ColorTemperature: 'cto',
  Zoom: 'zoom', Focus: 'focus', Iris: 'iris', Frost: 'frost',
  Prism: 'prism', PrismRotation: 'prismRotation', Fog: 'fog', FogOutput: 'fog',
};

function capabilitiesOf(channel: Json): Json[] {
  return (Array.isArray(channel.capabilities) ? channel.capabilities : [channel.capability]).filter(isObject);
}

/** The wheel a capability turns. Named by the capability or by its channel. */
function wheelOf(cap: Json, key: string, wheels: Json): { name: string; slots: Json[] } {
  const name = text(Array.isArray(cap.wheel) ? cap.wheel[0] : cap.wheel) || key;
  const wheel = wheels[name];
  return { name, slots: isObject(wheel) ? list(wheel.slots).filter(isObject) : [] };
}

function rangeName(cap: Json, key: string, wheels: Json): string {
  const comment = text(cap.comment);
  switch (cap.type) {
    case 'WheelSlot': {
      const n = Number(cap.slotNumber);
      // Between two slots shows half of each, which nobody asks for by name.
      if (!Number.isInteger(n)) return Number.isNaN(n) ? comment : '';
      const slot = wheelOf(cap, key, wheels).slots[n - 1];
      const kind = text(slot?.type).toLowerCase();
      return text(slot?.name) || comment || (kind === 'open' || kind === 'closed' ? kind : `${kind || 'slot'} ${n - 1 || 1}`);
    }
    case 'WheelShake': return comment || `shake ${text(cap.slotNumber) || (typeof cap.slotNumber === 'number' ? cap.slotNumber - 1 : '')}`;
    case 'WheelRotation': return comment || 'rotate';
    case 'ShutterStrobe': return comment || text(cap.shutterEffect).replace(/([a-z])([A-Z])/g, '$1 $2');
    case 'Effect': return text(cap.effectName) || comment || text(cap.effectPreset).replace(/([a-z])([A-Z])/g, '$1 $2');
    case 'NoFunction': return comment || 'off';
    default: return comment || text(cap.type).replace(/([a-z])([A-Z])/g, '$1 $2');
  }
}

function readChannel(key: string, channel: Json, wheels: Json): RawChannel | null {
  const label = text(channel.name) || key;
  const caps = capabilitiesOf(channel);
  const working = caps.filter((c) => c.type !== 'NoFunction');
  if (working.length === 0 || isUnused(label)) return null;

  // What most of the range does is what the channel is for.
  const span = new Map<string, number>();
  for (const cap of working) {
    const range = list(cap.dmxRange).map(Number);
    const type = text(cap.type);
    span.set(type, (span.get(type) ?? 0) + (range.length === 2 ? range[1] - range[0] + 1 : 256));
  }
  const main = [...span].sort((a, b) => b[1] - a[1])[0][0];
  const colours = new Set(working.filter((c) => c.type === 'ColorIntensity').map((c) => text(c.color)));

  let role: string | undefined;
  if (main === 'ColorIntensity' && colours.size === 1) role = colourIn([...colours][0]);
  else if (main.startsWith('Wheel') || (span.has('WheelSlot') && main !== 'Effect')) {
    const wheel = wheelOf(working.find((c) => text(c.type).startsWith('Wheel')) ?? {}, key, wheels);
    const colour = /colou?r/i.test(wheel.name) || wheel.slots.some((s) => s.type === 'Color');
    role = main === 'WheelSlotRotation' || (main === 'WheelRotation' && !span.has('WheelSlot'))
      ? undefined
      : colour ? 'color' : /anim/i.test(wheel.name) ? undefined : 'gobo';
  } else role = ROLES[main] ?? roleIn(label);
  if (role === 'strobe' && /shutter/i.test(label) && !/strob/i.test(label)) role = 'shutter';

  const raw: RawChannel = { label };
  if (role !== undefined) raw.role = role;
  if (role === 'dim' && /\bmaster\b/i.test(label)) raw.master = true;
  const top = 256 ** (/^16bit$/.test(text(channel.dmxValueResolution)) ? 2 : /^24bit$/.test(text(channel.dmxValueResolution)) ? 3 : 1) - 1;
  const ranges: Range[] = [];
  for (const cap of caps) {
    const [from, to] = list(cap.dmxRange).map(Number);
    if (from === undefined || to === undefined) continue;
    const scale = (v: number): number => (top === 255 ? v : Math.floor((v / top) * 255));
    const range: Range = { name: rangeName(cap, key, wheels), from: scale(from), to: scale(to) };
    if (cap.type === 'ShutterStrobe') {
      range.open = cap.shutterEffect === 'Open';
      range.shut = cap.shutterEffect === 'Closed';
    }
    ranges.push(range);
  }
  const slots = slotsOf(ranges);
  if (slots !== undefined) raw.slots = slots;
  if (role === 'strobe' || role === 'shutter') {
    const open = openValue(ranges);
    if (open !== undefined) raw.open = open;
  }
  return raw;
}

// ─── Pixels ──────────────────────────────────────────────────────────────────

interface Pixel { key: string; x: number; y: number; z: number }

function pixelsOf(matrix: Json): Pixel[] {
  const out: Pixel[] = [];
  if (Array.isArray(matrix.pixelKeys)) {
    matrix.pixelKeys.forEach((plane, z) => list(plane).forEach((row, y) => list(row).forEach((key, x) => {
      if (typeof key === 'string') out.push({ key, x, y, z });
    })));
  } else {
    const [nx = 1, ny = 1, nz = 1] = list(matrix.pixelCount).map(Number);
    if (nx * ny * nz > 512) throw new Error('more pixels than one universe holds');
    const axes = [nx > 1, ny > 1, nz > 1];
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const at = [x + 1, y + 1, z + 1].filter((_, i) => axes[i]);
      out.push({ key: at.length === 1 ? String(at[0]) : `(${at.join(', ')})`, x, y, z });
    }
  }
  return out;
}

function pixelOrder(repeatFor: unknown, pixels: readonly Pixel[], matrix: Json): string[] {
  if (Array.isArray(repeatFor)) return repeatFor.filter((k): k is string => typeof k === 'string');
  if (repeatFor === 'eachPixelGroup') return Object.keys(isObject(matrix.pixelGroups) ? matrix.pixelGroups : {});
  if (repeatFor === 'eachPixelABC') {
    return pixels.map((p) => p.key).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  }
  // The first letter changes fastest.
  const axes = [...text(repeatFor).replace('eachPixel', '')].map((a) => a.toLowerCase() as 'x' | 'y' | 'z').reverse();
  return [...pixels].sort((a, b) => {
    for (const axis of axes) if (a[axis] !== b[axis]) return a[axis] - b[axis];
    return 0;
  }).map((p) => p.key);
}

// ─── The file ────────────────────────────────────────────────────────────────

export function readOfl(file: Json, manufacturer?: string): RawLight {
  if (!isObject(file.availableChannels) && !isObject(file.templateChannels)) throw new Error('not an Open Fixture Library file');
  const wheels = isObject(file.wheels) ? file.wheels : {};
  const matrix = isObject(file.matrix) ? file.matrix : {};
  const pixels = pixelsOf(matrix);

  const known = new Map<string, RawChannel | null>();
  const switched = new Map<string, string>();
  const add = (key: string, channel: Json, name: (s: string) => string): void => {
    const raw = readChannel(name(key), channel, wheels);
    known.set(name(key), raw);
    list(channel.fineChannelAliases).forEach((alias, i) => {
      // Only the second byte is one gobo sends. A third does nothing.
      if (typeof alias === 'string') known.set(name(alias), raw === null || i > 0 ? null : { label: raw.label, role: raw.role, fine: true, master: raw.master });
    });
    for (const cap of capabilitiesOf(channel)) {
      if (!isObject(cap.switchChannels)) continue;
      for (const [alias, to] of Object.entries(cap.switchChannels)) {
        if (typeof to === 'string' && !switched.has(name(alias))) switched.set(name(alias), name(to));
      }
    }
  };
  for (const [key, channel] of Object.entries(isObject(file.availableChannels) ? file.availableChannels : {})) {
    if (isObject(channel)) add(key, channel, (s) => s);
  }
  const groups = Object.keys(isObject(matrix.pixelGroups) ? matrix.pixelGroups : {});
  for (const [key, channel] of Object.entries(isObject(file.templateChannels) ? file.templateChannels : {})) {
    if (!isObject(channel)) continue;
    for (const pixel of [...pixels.map((p) => p.key), ...groups]) add(key, channel, (s) => s.replace(/\$pixelKey/g, pixel));
  }
  const find = (key: unknown): RawChannel | null =>
    (typeof key === 'string' ? known.get(key) ?? known.get(switched.get(key) ?? '') ?? null : null);

  const modes = list(file.modes).filter(isObject).map((mode): RawMode => {
    const channels: Array<RawChannel | null> = [];
    let columns: number | undefined;
    for (const entry of list(mode.channels)) {
      if (!isObject(entry)) { channels.push(find(entry)); continue; }
      const order = pixelOrder(entry.repeatFor, pixels, matrix);
      const templates = list(entry.templateChannels);
      const at = (template: unknown, pixel: string): RawChannel | null =>
        find(typeof template === 'string' ? template.replace(/\$pixelKey/g, pixel) : null);
      if (entry.channelOrder === 'perChannel') for (const t of templates) for (const p of order) channels.push(at(t, p));
      else for (const p of order) for (const t of templates) channels.push(at(t, p));
      const wide = Math.max(0, ...pixels.map((p) => p.x)) + 1;
      if (entry.repeatFor === 'eachPixelXYZ' && wide < pixels.length && pixels.every((p) => p.z === 0)) columns = wide;
    }
    return { name: text(mode.shortName) || text(mode.name), channels, columns };
  });
  return {
    name: text(file.name) || 'Light',
    // The maker is the folder a file is in, and a file on its own has none.
    manufacturer: manufacturer ?? text(file.manufacturerKey).replace(/-/g, ' '),
    strobe: list(file.categories)[0] === 'Strobe',
    modes,
  };
}
