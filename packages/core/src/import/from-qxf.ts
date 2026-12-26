/**
 * QLC+ fixture files (.qxf).
 *
 * A file lists the light's channels once and then the modes as channel names
 * in DMX order. Most channels carry a preset that says what they do; the rest
 * have a group and a label.
 */

import type { RawChannel, RawLight, RawMode } from './light.js';
import { slotsOf } from './light.js';
import { colourIn, isFine, isUnused, openValue, roleIn } from './roles.js';
import { childOf, childrenOf, parseXml, type XmlNode } from './xml.js';

/** Presets whose name is not already the colour they stand for. */
const PRESETS: Readonly<Record<string, string>> = {
  IntensityMasterDimmer: 'dim', IntensityDimmer: 'dim', IntensityUV: 'uv',
  IntensityHue: 'hue', IntensitySaturation: 'saturation', IntensityLightness: 'value', IntensityValue: 'value',
  PositionPan: 'pan', PositionTilt: 'tilt', PositionXAxis: 'pan', PositionYAxis: 'tilt',
  SpeedPanTiltSlowFast: 'speed', SpeedPanTiltFastSlow: 'speed',
  SpeedPanSlowFast: 'panSpeed', SpeedPanFastSlow: 'panSpeed',
  SpeedTiltSlowFast: 'tiltSpeed', SpeedTiltFastSlow: 'tiltSpeed',
  ColorMacro: 'macro', ColorWheel: 'color', ColorRGBMixer: 'macro',
  ColorCTOMixer: 'cto', ColorCTCMixer: 'cto', ColorCTBMixer: 'ctb',
  GoboWheel: 'gobo', GoboIndex: 'goboRotation',
  ShutterStrobeSlowFast: 'strobe', ShutterStrobeFastSlow: 'strobe',
  ShutterIrisMinToMax: 'iris', ShutterIrisMaxToMin: 'iris', ShutterIris: 'iris',
  BeamFocusNearFar: 'focus', BeamFocusFarNear: 'focus', BeamFocus: 'focus',
  BeamZoomSmallBig: 'zoom', BeamZoomBigSmall: 'zoom', BeamZoom: 'zoom',
  PrismRotationSlowFast: 'prismRotation', PrismRotationFastSlow: 'prismRotation',
};

interface Range { name: string; from: number; to: number; preset: string }

function rangesOf(channel: XmlNode): Range[] {
  return childrenOf(channel, 'Capability').map((c) => ({
    name: c.text.trim(),
    from: Number(c.attrs.Min),
    to: Number(c.attrs.Max),
    preset: c.attrs.Preset ?? '',
  })).filter((r) => Number.isInteger(r.from) && Number.isInteger(r.to));
}

function readChannel(node: XmlNode): RawChannel | null {
  const label = (node.attrs.Name ?? '').trim();
  const preset = node.attrs.Preset ?? '';
  if (preset === 'NoFunction' || isUnused(label)) return null;

  const ranges = rangesOf(node);
  const group = childOf(node, 'Group');
  const where = group?.text.trim() ?? '';
  const fine = /Fine$/.test(preset) || group?.attrs.Byte === '1' || (preset === '' && isFine(label));
  const known = preset.replace(/Fine$/, '');

  if (known !== '') {
    const role = PRESETS[known] ?? /^Intensity(\w+)$/.exec(known)?.[1].toLowerCase();
    if (role !== undefined) {
      const raw: RawChannel = { label, role, fine };
      if (known === 'IntensityMasterDimmer') raw.master = true;
      const slots = slotsOf(ranges);
      if (slots !== undefined) raw.slots = slots;
      return raw;
    }
  }

  const slots = slotsOf(ranges);
  const wheel = ranges.filter((r) => /^Color/.test(r.preset)).length >= 3;
  let role = roleIn(label);
  switch (where) {
    case 'Intensity': {
      // `Colour` on an older file says which lamp this is.
      const colour = colourIn(`${label} ${childOf(node, 'Colour')?.text ?? ''}`.trim()) ?? colourIn(label);
      // "Intensity" is also where a file puts what has no group of its own, a
      // lamp switch or a program, and none of that may be taken for a dimmer.
      const level = /dim|intens|bright|master|^(?:light|led|pixel|lamp|ch|channel|output)\s*\d+$|^\d{4} ?k$/i.test(label);
      role = colour ?? (level ? 'dim' : role);
      if (role === 'dim' && !fine && /\bmaster\b/i.test(label)) return { label, role, master: true };
      break;
    }
    case 'Pan': role = role === 'speed' || /speed|spin|rot|contin/i.test(label) ? role : 'pan'; break;
    case 'Tilt': role = role === 'speed' || /speed|spin|rot|contin/i.test(label) ? role : 'tilt'; break;
    case 'Colour':
      if (role !== 'cto') role = (wheel || /colou?r.*wheel/i.test(label)) && !/macro|program|effect|auto/i.test(label) ? 'color' : /macro|preset/i.test(label) ? 'macro' : undefined;
      break;
    case 'Shutter': role ??= ranges.some((r) => /^(?:Shutter|Strobe)/.test(r.preset)) ? 'strobe' : undefined; break;
    default: break;
  }

  const raw: RawChannel = { label };
  if (role !== undefined) raw.role = role;
  if (fine) raw.fine = true;
  if (slots !== undefined) raw.slots = slots;
  if (role === 'strobe' || role === 'shutter') {
    const open = openValue(ranges.map((r) => ({
      ...r,
      ...(r.preset === 'ShutterOpen' ? { open: true } : r.preset === 'ShutterClose' ? { shut: true } : {}),
    })));
    if (open !== undefined) raw.open = open;
  }
  return raw;
}

export function readQxf(source: string): RawLight {
  const root = parseXml(source);
  if (root.name !== 'FixtureDefinition') throw new Error('not a QLC+ fixture file');
  const channels = new Map(childrenOf(root, 'Channel').map((c) => [c.attrs.Name ?? '', readChannel(c)]));
  const layoutOf = (node: XmlNode | undefined): number | undefined => {
    const layout = childOf(childOf(node, 'Physical'), 'Layout');
    return layout !== undefined && Number(layout.attrs.Height) > 1 ? Number(layout.attrs.Width) : undefined;
  };
  const modes = childrenOf(root, 'Mode').map((mode): RawMode => {
    const list: Array<RawChannel | null> = [];
    for (const c of childrenOf(mode, 'Channel')) {
      const at = Number(c.attrs.Number);
      if (!Number.isInteger(at) || at < 0 || at > 511) continue;
      while (list.length <= at) list.push(null);
      list[at] = channels.get(c.text.trim()) ?? channels.get(c.text) ?? null;
    }
    return { name: mode.attrs.Name ?? '', channels: list, columns: layoutOf(mode) ?? layoutOf(root) };
  });
  return {
    name: childOf(root, 'Model')?.text.trim() || 'Light',
    manufacturer: childOf(root, 'Manufacturer')?.text.trim() ?? '',
    strobe: childOf(root, 'Type')?.text.trim() === 'Strobe',
    modes,
  };
}
