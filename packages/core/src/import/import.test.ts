/**
 * Fixture files from other programs: QLC+, the Open Fixture Library and GDTF.
 */

import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import type { FixtureDef } from '../fixtures.js';
import { validateFixture } from '../fixture-validator.js';
import { buildLight, nameLight, readGdtf, readGdtfDescription, readOfl, readQxf, unpackLibrary, writeLibrary, type RawLight } from './index.js';
import { openValue } from './roles.js';
import { parseXml } from './xml.js';

const names = (def: FixtureDef): string[] => def.channels.map((c) => `${c.offset} ${c.name}`);

/** The only mode of a light, checked the way the app checks an import. */
function only(light: RawLight): FixtureDef {
  const modes = buildLight(light);
  expect(modes).toHaveLength(1);
  const result = validateFixture(modes[0].id, modes[0].def);
  expect(result.ok ? '' : result.error).toBe('');
  return modes[0].def;
}

const QXF = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE FixtureDefinition>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Creator><Name>Q Light Controller Plus</Name></Creator>
 <Manufacturer>Maker &amp; Co</Manufacturer>
 <Model>Spot 100</Model>
 <Type>Moving Head</Type>
 <Channel Name="Pan" Preset="PositionPan"/>
 <Channel Name="Pan Fine" Preset="PositionPanFine"/>
 <Channel Name="Tilt" Preset="PositionTilt"/>
 <Channel Name="Colour wheel">
  <Group Byte="0">Colour</Group>
  <Capability Min="0" Max="9" Preset="ColorMacro" Res1="#ffffff">Open</Capability>
  <Capability Min="10" Max="19" Preset="ColorMacro" Res1="#ff0000">Red</Capability>
  <Capability Min="20" Max="29" Preset="ColorMacro" Res1="#0000ff">Blue</Capability>
  <Capability Min="30" Max="255" Preset="RotationClockwiseSlowToFast">Rainbow &gt;&gt;&gt;</Capability>
 </Channel>
 <Channel Name="Shutter">
  <Group Byte="0">Shutter</Group>
  <Capability Min="0" Max="31" Preset="ShutterClose">Closed</Capability>
  <Capability Min="32" Max="63" Preset="ShutterOpen">Open</Capability>
  <Capability Min="64" Max="255" Preset="StrobeSlowToFast">Strobe</Capability>
 </Channel>
 <Channel Name="Dimmer" Preset="IntensityMasterDimmer"/>
 <Channel Name="Lamp Control">
  <Group Byte="0">Intensity</Group>
  <Capability Min="0" Max="100">Lamp off</Capability>
  <Capability Min="101" Max="255">Lamp on</Capability>
 </Channel>
 <Channel Name="Nothing" Preset="NoFunction"/>
 <Mode Name="8 Channel">
  <Channel Number="0">Pan</Channel>
  <Channel Number="1">Pan Fine</Channel>
  <Channel Number="2">Tilt</Channel>
  <Channel Number="3">Colour wheel</Channel>
  <Channel Number="4">Nothing</Channel>
  <Channel Number="5">Shutter</Channel>
  <Channel Number="6">Dimmer</Channel>
  <Channel Number="7">Lamp Control</Channel>
 </Mode>
</FixtureDefinition>`;

describe('a QLC+ file', () => {
  const def = only(readQxf(QXF));

  it('gets gobo names for its channels', () => {
    expect(names(def)).toEqual(['0 pan', '1 panFine', '2 tilt', '3 color', '5 strobe', '6 dim', '7 lampControl']);
    expect(def).toMatchObject({ manufacturer: 'Maker & Co', type: 'moving-head', channelCount: 8, name: 'Spot 100 (8ch)' });
  });

  it('keeps the wheel positions and where the shutter is open', () => {
    expect(def.channels[3].slots?.map((s) => s.name)).toEqual(['open', 'red', 'blue', 'rainbow']);
    expect(def.channels[4].open).toBe(48);
  });

  it('never takes a lamp switch for a dimmer', () => {
    expect(def.channels.at(-1)?.type).toBe('control');
  });

  it('is refused when it is something else', () => {
    expect(() => readQxf('<Workspace/>')).toThrow('not a QLC+');
    expect(() => readQxf('hello')).toThrow('not a valid XML');
    expect(() => readQxf('<FixtureDefinition><Channel></FixtureDefinition>')).toThrow('not a valid XML');
  });
});

describe('an Open Fixture Library file', () => {
  const colour = (color: string) => ({ capability: { type: 'ColorIntensity', color } });
  const bar = (modes: object[]) => readOfl({
    name: 'Bar', categories: ['Pixel Bar'],
    matrix: { pixelCount: [8, 1, 1] },
    availableChannels: { Dimmer: { fineChannelAliases: ['Dimmer fine'], capability: { type: 'Intensity' } } },
    templateChannels: { 'Red $pixelKey': colour('Red'), 'Green $pixelKey': colour('Green'), 'Blue $pixelKey': colour('Blue') },
    modes,
  }, 'Maker');
  const templates = ['Red $pixelKey', 'Green $pixelKey', 'Blue $pixelKey'];

  it('turns its pixels into a strip', () => {
    const def = only(bar([{ name: 'all', channels: ['Dimmer', 'Dimmer fine', { insert: 'matrixChannels', repeatFor: 'eachPixelABC', channelOrder: 'perPixel', templateChannels: templates }] }]));
    expect(def.channelCount).toBe(26);
    expect(def.channels).toEqual([
      { offset: 0, name: 'dim', type: 'intensity' },
      { offset: 1, name: 'dimFine', type: 'control' },
      { offset: 2, name: 'pixels', type: 'strip', pixelCount: 8, pixelLayout: 'rgb' },
    ]);
  });

  it('numbers the parts of a light with a few', () => {
    const def = only(bar([{ name: 'two', channels: [{ insert: 'matrixChannels', repeatFor: ['1', '2'], channelOrder: 'perPixel', templateChannels: templates }, null] }]));
    expect(names(def)).toEqual(['0 red1', '1 green1', '2 blue1', '3 red2', '4 green2', '5 blue2']);
    expect(def.channelCount).toBe(7);
  });

  it('names wheel slots from the wheel', () => {
    const def = only(readOfl({
      name: 'Spot', categories: ['Moving Head'],
      wheels: { 'Color Wheel': { slots: [{ type: 'Open' }, { type: 'Color', name: 'Red' }] } },
      availableChannels: { 'Color Wheel': { capabilities: [
        { dmxRange: [0, 9], type: 'WheelSlot', slotNumber: 1 },
        { dmxRange: [10, 14], type: 'WheelSlot', slotNumber: 1.5 },
        { dmxRange: [15, 255], type: 'WheelSlot', slotNumber: 2 },
      ] } },
      modes: [{ name: '1ch', channels: ['Color Wheel'] }],
    }, 'Maker'));
    expect(def.channels[0]).toMatchObject({ name: 'color', slots: [{ name: 'open', from: 0, to: 9 }, { name: 'red', from: 15, to: 255 }] });
  });

  it('is refused when it is something else', () => {
    expect(() => readOfl({ name: 'x', modes: [] })).toThrow('not an Open Fixture Library');
  });
});

/** A zip with one packed file in it, made the way a GDTF is. */
function zipOf(name: string, content: string): Uint8Array {
  const data = deflateRawSync(Buffer.from(content));
  const file = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(content.length, 24);
  central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + file.length, 12);
  end.writeUInt32LE(local.length + file.length + data.length, 16);
  return new Uint8Array(Buffer.concat([local, file, data, central, file, end]));
}

const channel = (offset: string, geometry: string, attribute: string, inside = ''): string =>
  `<DMXChannel DMXBreak="1" Offset="${offset}" Geometry="${geometry}"><LogicalChannel Attribute="${attribute}">${inside}</LogicalChannel></DMXChannel>`;
const GDTF = `<?xml version="1.0"?><GDTF DataVersion="1.2"><FixtureType Name="Wash" LongName="Wash 4" Manufacturer="Maker">
<Geometries><Geometry Name="Base"><GeometryReference Name="P1" Geometry="Pixel"><Break DMXBreak="1" DMXOffset="6"/></GeometryReference>
<GeometryReference Name="P2" Geometry="Pixel"><Break DMXBreak="1" DMXOffset="9"/></GeometryReference></Geometry><Beam Name="Pixel"/></Geometries>
<DMXModes><DMXMode Name="Extended" Geometry="Base"><DMXChannels>
${channel('1,2', 'Base', 'Pan')}${channel('3', 'Base', 'Shutter1', `
<ChannelFunction Name="Shutter" DMXFrom="0/1"><ChannelSet Name="Closed" DMXFrom="0/1"/><ChannelSet Name="Open" DMXFrom="20/1"/></ChannelFunction>
<ChannelFunction Name="Strobe" DMXFrom="40/1"/>`)}${channel('4', 'Base', 'Dimmer')}${channel('5', 'Base', 'NoFeature')}${channel('', 'Base', 'Tilt')}
${channel('1', 'Pixel', 'ColorAdd_R')}${channel('2', 'Pixel', 'ColorAdd_G')}${channel('3', 'Pixel', 'ColorAdd_B')}
</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`;

describe('a GDTF file', () => {
  it('is unpacked and read, pixels included', async () => {
    const def = only(await readGdtf(zipOf('description.xml', GDTF)));
    expect(names(def)).toEqual(['0 pan', '1 panFine', '2 strobe', '3 dim', '5 red1', '6 green1', '7 blue1', '8 red2', '9 green2', '10 blue2']);
    expect(def.channels[2]).toMatchObject({ open: 30, slots: [{ name: 'closed', from: 0, to: 19 }, { name: 'open', from: 20, to: 39 }, { name: 'strobe', from: 40, to: 255 }] });
    expect(def.name).toBe('Wash 4 (11ch, Extended)');
  });

  it('is refused when it is damaged or something else', async () => {
    await expect(readGdtf(zipOf('other.xml', GDTF))).rejects.toThrow('not a GDTF');
    await expect(readGdtf(new Uint8Array(10))).rejects.toThrow('not a GDTF');
    await expect(readGdtf(zipOf('description.xml', GDTF).slice(40))).rejects.toThrow('not a GDTF');
    expect(() => readGdtfDescription('<GDTF/>')).toThrow('not a GDTF');
  });
});

describe('the names a light ends up with', () => {
  const light = (...channels: RawLight['modes'][0]['channels']): FixtureDef =>
    only({ name: 'X', manufacturer: 'Y', modes: [{ name: '', channels }] });

  it('keeps the methods every light has', () => {
    expect(names(light({ label: 'Set' }, { label: 'Off' }, { label: 'Channels' }))).toEqual(['0 setChannel', '1 offChannel', '2 channelsChannel']);
  });

  it('calls a colour wheel color only on a light that mixes none', () => {
    const wheel = { label: 'Colour', role: 'color', slots: [{ name: 'a', value: 0 }, { name: 'b', value: 1 }] };
    expect(names(light(wheel))).toEqual(['0 color']);
    expect(names(light(wheel, { label: 'R', role: 'red' }, { label: 'G', role: 'green' }, { label: 'B', role: 'blue' }))[0]).toBe('0 colorWheel');
  });

  it('tells the master from the dimmers of the parts, which open themselves', () => {
    const def = light({ label: 'Master', role: 'dim', master: true }, { label: 'Dimmer 1', role: 'dim' }, { label: 'Dimmer 2', role: 'dim' });
    expect(names(def)).toEqual(['0 dim', '1 cellDim1', '2 cellDim2']);
    expect(def.channels.map((c) => c.open)).toEqual([undefined, 255, 255]);
  });

  it('gives two of one light different ids', () => {
    const modes = buildLight({ name: 'Y Par', manufacturer: 'Y', modes: ['a', 'b'].map((name) => ({ name, channels: [{ label: 'Red', role: 'red' }] })) });
    expect(modes.map((m) => m.id)).toEqual(['y-par-1ch', 'y-par-1ch-2']);
  });
});

describe('the packed library', () => {
  it('gives back what went in', () => {
    const lights = [readQxf(QXF), readGdtfDescription(GDTF)].map(nameLight);
    lights[0].modes[0].channels[3].slots = [{ name: 'a; b', from: 0, to: 4 }, { name: 'c', value: 9 }, { name: 'd', from: 10, to: 200 }];
    const back = unpackLibrary(JSON.parse(writeLibrary(new Map([['Maker & Co', [lights[0]]], ['Maker', [lights[1]]]]))));
    expect([...back.values()].map((m) => m.def.channels)).toEqual(lights.map((l) => l.modes[0].channels));
    expect([...back.keys()]).toEqual(['maker-and-co-spot-100-8ch', 'maker-wash-4-11ch']);
  });

  it('is refused when it is damaged', () => {
    expect(() => unpackLibrary({} as never)).toThrow('damaged');
  });
});

describe('the XML reader', () => {
  it('reads entities, comments, CDATA and quotes of both kinds', () => {
    const root = parseXml('\ufeff<!-- a > b --><r a="1 &lt; 2" b=\'"\'><![CDATA[<x>]]>&#65;&#x42;<c/></r>\n');
    expect(root).toMatchObject({ name: 'r', attrs: { a: '1 < 2', b: '"' }, text: '<x>AB' });
    expect(root.children[0].name).toBe('c');
  });
});

describe('where a shutter opens', () => {
  const at = (...slots: Array<[number, number, string]>): number | undefined =>
    openValue(slots.map(([from, to, name]) => ({ from, to, name })));

  it('is taken from an open range when 0 is shut, or only says off', () => {
    expect(at([0, 7, 'closed'], [8, 15, 'open'], [16, 255, 'strobe'])).toBe(12);
    expect(at([0, 7, 'off'], [8, 134, 'master dimmer'], [135, 239, 'strobe'], [240, 255, 'open'])).toBe(248);
    expect(at([0, 7, 'blackout'], [8, 199, 'dimmer'], [200, 247, 'strobe'], [248, 255, 'full on'])).toBe(252);
  });

  it('is left alone where 0 lets light out, or the file does not say', () => {
    expect(at([0, 7, 'open'], [8, 255, 'strobe'])).toBeUndefined();
    expect(at([0, 7, 'off'], [8, 255, 'strobe'])).toBeUndefined();
    expect(at([0, 5, 'off'], [6, 250, 'strobe'], [251, 254, 'rgbw'], [255, 255, 'special, rgbw full on'])).toBeUndefined();
  });
});
