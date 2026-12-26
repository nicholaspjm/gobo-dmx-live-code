/**
 * Fixture files somebody brings, told apart by what is in them.
 */

import { describe, expect, it } from 'vitest';

const g = globalThis as { window?: { location: { hostname: string } } };
g.window ??= { location: { hostname: 'localhost' } };
const { isFixtureFileName, readFixtureFile } = await import('./fixture-files.js');

const file = (content: string | Uint8Array<ArrayBuffer>) => new Blob([content]);

describe('a fixture file', () => {
  it('is gobo\'s own', async () => {
    const def = { name: 'Par', manufacturer: 'Me', type: 'dimmer', channelCount: 1, channels: [{ offset: 0, name: 'dim', type: 'intensity' }] };
    const read = await readFixtureFile(file(JSON.stringify({ goboFixture: 1, id: 'my-par', def })));
    expect(read).toEqual({ name: 'my-par', fixtures: [{ id: 'my-par', def }] });
  });

  it('is from QLC+, with every mode', async () => {
    const mode = (n: number) => `<Mode Name="${n} Channel">${Array.from({ length: n }, (_, i) => `<Channel Number="${i}">${['Red', 'Green', 'Blue', 'Dimmer'][i]}</Channel>`).join('')}</Mode>`;
    const read = await readFixtureFile(file(`\n<?xml version="1.0"?><!DOCTYPE FixtureDefinition><FixtureDefinition>
      <Manufacturer>Maker</Manufacturer><Model>Par</Model><Type>Color Changer</Type>
      <Channel Name="Red" Preset="IntensityRed"/><Channel Name="Green" Preset="IntensityGreen"/><Channel Name="Blue" Preset="IntensityBlue"/>
      <Channel Name="Dimmer" Preset="IntensityMasterDimmer"/>${mode(3)}${mode(4)}</FixtureDefinition>`));
    expect(read.name).toBe('Par');
    expect(read.fixtures.map((f) => f.id)).toEqual(['maker-par-3ch', 'maker-par-4ch']);
  });

  it('is from the Open Fixture Library, which leaves out the maker', async () => {
    const read = await readFixtureFile(file(JSON.stringify({
      name: 'Dimmer', categories: ['Dimmer'], availableChannels: { Dimmer: { capability: { type: 'Intensity' } } }, modes: [{ name: '1ch', channels: ['Dimmer'] }],
    })));
    expect(read.fixtures).toHaveLength(1);
    expect(read.fixtures[0]).toMatchObject({ id: 'dimmer-1ch', def: { manufacturer: 'Unknown' } });
  });

  it('says why when it is something else', async () => {
    await expect(readFixtureFile(file('const par = 1'))).rejects.toThrow('QLC+ .qxf, GDTF');
    await expect(readFixtureFile(file('{"a":1}'))).rejects.toThrow('goboFixture');
    await expect(readFixtureFile(file('<html></html>'))).rejects.toThrow('not a QLC+');
    await expect(readFixtureFile(file(new Uint8Array([0x50, 0x4b, 3, 4])))).rejects.toThrow('not a GDTF');
    await expect(readFixtureFile({ size: 1e9, arrayBuffer: () => Promise.reject(new Error('read')) })).rejects.toThrow('too large');
  });

  it('is known by its name when it is dropped on the page', () => {
    expect(['a.qxf', 'A.GDTF', 'x.gobo-fixture.json'].every(isFixtureFileName)).toBe(true);
    expect(['scene.js', 'scene.txt'].some(isFixtureFileName)).toBe(false);
  });
});
