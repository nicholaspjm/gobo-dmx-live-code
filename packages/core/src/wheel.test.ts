import { describe, expect, it } from 'vitest';
import { clearFixtureActivity, defineFixture, fixture, getSimFixtures, clearSimFixtures, type ChannelSlot } from './fixtures.js';
import { clearDefs, getUniverseBuffer, tick } from './dmx.js';
import { COLORS } from './colors.js';
import { slotColour, wheelColourAt, wheelSlotFor } from './wheel.js';

const { red, blue } = COLORS;

const WHEEL: ChannelSlot[] = [
  { name: 'open', from: 0, to: 9 }, { name: 'orange', from: 10, to: 19 }, { name: 'red', from: 20, to: 29 },
  { name: 'red/blue split', from: 30, to: 39 }, { name: 'light blue', from: 40, to: 49 }, { name: 'rainbow, fast to slow', from: 50, to: 255 },
];

describe('a colour wheel', () => {
  it('knows the colour a slot is named for', () => {
    expect(slotColour('Red')).toEqual([1, 0, 0]);
    expect(slotColour('open')).toEqual([1, 1, 1]);
    expect(slotColour('white 2')).toEqual([1, 1, 1]);
    expect(slotColour('light blue')).toEqual([0, 0, 1]);
    for (const name of ['red/blue split', 'rainbow', 'red to blue', 'colour cycling red', 'CTO', 'colour 3', 'constructor']) {
      expect(slotColour(name), name).toBeNull();
    }
  });

  it('finds the slot for a colour, and none when nothing is like it', () => {
    expect(wheelSlotFor(WHEEL, [1, 0, 0])).toBe('red');
    expect(wheelSlotFor(WHEEL, [1, 0.55, 0.1])).toBe('orange');
    expect(wheelSlotFor(WHEEL, [0, 1, 0])).toBeNull();
    expect(wheelSlotFor(WHEEL.filter((s) => s.name !== 'red'), [1, 0, 0])).toBeNull();
  });

  it('says what it shows at a level', () => {
    expect(wheelColourAt(WHEEL, 25)).toEqual([1, 0, 0]);
    expect(wheelColourAt(WHEEL, 35)).toBeNull();
    expect(wheelColourAt([{ name: 'red', value: 60 }, { name: 'blue', value: 90 }], 70)).toEqual([1, 0, 0]);
    expect(wheelColourAt([{ name: 'red', value: 60 }], 10)).toBeNull();
  });
});

describe('.color() on a light with a wheel and nothing to mix', () => {
  const head = (): { color(...v: unknown[]): void; dim(v: number): void } => {
    clearDefs(); clearSimFixtures(); clearFixtureActivity();
    defineFixture('wheel-spot', {
      name: 'Wheel spot', manufacturer: 'Test', type: 'moving-head', channelCount: 2,
      channels: [{ offset: 0, name: 'dim', type: 'intensity' }, { offset: 1, name: 'color', type: 'control', slots: WHEEL }],
    });
    return fixture(1, 'wheel-spot') as unknown as ReturnType<typeof head>;
  };
  const wheel = (): number => { tick(0); return getUniverseBuffer(0)[1]; };

  it('takes a slot by name, or a colour the wheel has', () => {
    head().color('red');
    expect(wheel()).toBe(25);
    head().color(red);
    expect(wheel()).toBe(25);
    head().color(1, 0, 0);
    expect(wheel()).toBe(25);
    head().color(blue);
    expect(wheel()).toBe(45);
  });

  it('lists the slots when it has no such colour', () => {
    expect(() => head().color(0, 1, 0)).toThrow(/colour wheel.*open, orange, red/s);
  });

  it('is drawn in the colour of its slot', () => {
    head();
    expect(getSimFixtures()[0].render).toMatchObject({ kind: 'globe-dim', dim: 0, wheel: { offset: 1 } });
  });
});
