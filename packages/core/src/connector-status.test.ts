import { describe, it, expect } from 'vitest';

import { parseConnectorStatus } from './connector-status.js';

const status = (problems: unknown): string =>
  JSON.stringify({ type: 'status', output: { mode: 'artnet', target: '10.0.0.5:6454' }, problems });

describe('parseConnectorStatus', () => {
  it('reads the problems, and none when all is well', () => {
    const problem = { id: 'send:10.0.0.5', level: 'error', text: 'Art-Net to 10.0.0.5 is not getting out' };
    expect(parseConnectorStatus(status([problem]))).toEqual([problem]);
    expect(parseConnectorStatus(status([]))).toEqual([]);
  });

  it('leaves every other message alone', () => {
    for (const raw of ['{"type":"hello","version":"0.8.0"}', '{"type":"later"}', '{"type":"status"}', 'x', 'null', '3', 7]) {
      expect(parseConnectorStatus(raw)).toBeNull();
    }
  });

  it('keeps what it can read of a list from a newer connector', () => {
    expect(parseConnectorStatus(status([null, 4, { level: 'error' }, { id: 'a', level: 'info', text: ' two\nlines ' }])))
      .toEqual([{ id: 'a', level: 'warning', text: 'two lines' }]);
    const many = Array.from({ length: 50 }, (_, i) => ({ id: String(i), level: 'error', text: 'x'.repeat(5000) }));
    const read = parseConnectorStatus(status(many))!;
    expect(read).toHaveLength(8);
    expect(read[0].text).toHaveLength(400);
  });
});
