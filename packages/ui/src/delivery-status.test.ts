import { describe, it, expect } from 'vitest';

import { DeliveryStatus, type Bar } from './delivery-status.js';

const reached: Bar = { kind: 'ok', msg: '✓ running · art-net 2.0.0.100:6454' };
const lost: Bar = { kind: 'error', msg: 'running, but artnet() is not getting through.' };
const evalError: Bar = { kind: 'error', msg: 'line 4: wsh is not defined' };

describe('DeliveryStatus', () => {
  it('leaves an unread error up through failed retries', () => {
    const d = new DeliveryStatus();
    d.wrote(lost.msg);
    for (let retry = 0; retry < 5; retry++) expect(d.shouldWrite(lost.msg, evalError)).toBe(false);
  });

  it('does not write over an error even when delivery changes', () => {
    const d = new DeliveryStatus();
    d.wrote(reached.msg);
    expect(d.shouldWrite(lost.msg, evalError)).toBe(false);
    // Once the error has gone, the change is still news.
    expect(d.shouldWrite(lost.msg, { kind: '', msg: 'formatted' })).toBe(true);
  });

  it('replaces its own warning when the output comes back', () => {
    const d = new DeliveryStatus();
    d.wrote(lost.msg);
    expect(d.owns(lost)).toBe(true);
    expect(d.shouldWrite(reached.msg, lost)).toBe(true);
  });

  it('says that a running show has lost its output', () => {
    const d = new DeliveryStatus();
    d.wrote(reached.msg);
    expect(d.shouldWrite(lost.msg, reached)).toBe(true);
  });

  it('does not repeat itself over an unrelated message', () => {
    const d = new DeliveryStatus();
    d.wrote(reached.msg);
    expect(d.shouldWrite(reached.msg, { kind: '', msg: 'added par1' })).toBe(false);
  });
});
