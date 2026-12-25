/** Writing a moved slider into the code: which number, and how it is spelled. */
import { describe, it, expect } from 'vitest';

import { sliderNumberAt, sliderText } from './slider-write.js';

/** The number found for the first slider() in `code`. */
function found(code: string): string | null {
  const at = sliderNumberAt(code, code.indexOf('slider'));
  return at && code.slice(at.from, at.to);
}

describe('finding the number a slider holds its position in', () => {
  it('is the first one of an unnamed slider', () => {
    expect(found('wash.dim(slider(0.5))')).toBe('0.5');
    expect(found('wash.dim(slider( .25 , 0, 2))')).toBe('.25');
    expect(found('x.pan(slider(-3, -10, 10))')).toBe('-3');
  });

  it('is the start of a named one, wherever that is written', () => {
    expect(found("const a = slider('level', 0, 1, { start: 0.3 })")).toBe('0.3');
    expect(found("slider('level', 0, 16, {\n  step: 1,\n  start: 4,\n})")).toBe('4');
  });

  it('is nothing for a named one with no start, even with another below', () => {
    expect(found("slider('a')\nslider('b', 0, 1, { start: 0.3 })")).toBeNull();
  });

  it('does not take a start out of the name', () => {
    expect(found("slider('start: 5', 0, 1)")).toBeNull();
  });

  it('leaves an expression alone', () => {
    expect(found('slider(0.5 * 2)')).toBeNull();
    expect(found('slider(level)')).toBeNull();
    expect(found("slider('a', 0, 1, { start: 1 / 2 })")).toBeNull();
  });
});

describe('spelling a position', () => {
  const range = (min: number, max: number, step = 0): { min: number; max: number; step: number } => ({ min, max, step });

  it('is a thousandth of the range, with no zeros on the end', () => {
    expect(sliderText(0.73456, range(0, 1))).toBe('0.735');
    expect(sliderText(0.5, range(0, 1))).toBe('0.5');
    expect(sliderText(1, range(0, 1))).toBe('1');
    expect(sliderText(123.456, range(0, 540))).toBe('123.5');
  });

  it('is on the step when there is one', () => {
    expect(sliderText(0.30000000000000004, range(0, 1, 0.1))).toBe('0.3');
    expect(sliderText(4, range(1, 16, 1))).toBe('4');
    expect(sliderText(0.25, range(0, 1, 0.05))).toBe('0.25');
  });

  it('counts steps from where the range starts', () => {
    expect(sliderText(1.5, range(0.5, 4.5, 1))).toBe('1.5');
    expect(sliderText(0.75, range(0.25, 1.25, 0.5))).toBe('0.75');
  });

  it('never writes a minus zero', () => {
    expect(sliderText(-0.0001, range(-1, 1))).toBe('0');
  });
});
