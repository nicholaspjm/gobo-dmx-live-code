import { describe, it, expect } from 'vitest';

import { describeLinks, runningStatus, type Links } from './output-status.js';

const none: Links = {
  td: null, connector: null, networks: [], problems: [],
  usb: { connected: false, named: false, lost: false },
};
const artnet = { config: { mode: 'artnet', artnet: { host: '10.0.0.5', port: 6454 } }, delivered: true };
const line = (links: Partial<Links>, note: string | null = null) => runningStatus({ ...none, ...links }, note, 'HINT');

describe('the status line of a running scene', () => {
  it('names the output', () => {
    expect(line({})).toEqual({ kind: 'ok', msg: '✓ running' });
    expect(line({ connector: artnet }).msg).toBe('✓ running · art-net 10.0.0.5:6454');
    expect(line({ usb: { connected: true, named: true, lost: false } }).msg).toBe('✓ running · usb');
  });

  it('names every output a scene uses, and the one that is not reached', () => {
    const both = { td: { url: 'ws://localhost:9980', connected: true }, connector: artnet };
    expect(line(both).msg).toBe('✓ running · td() → ws://localhost:9980 + art-net 10.0.0.5:6454');
    const out = line({ ...both, connector: { ...artnet, delivered: false } });
    expect(out).toEqual({ kind: 'error', msg: 'running, but artnet() is not getting through. HINT' });
  });

  it('says when the output that is not reached came from an earlier run', () => {
    const left = { td: { url: 'ws://localhost:9980', connected: false }, named: false };
    expect(line(left).msg).toBe('running, but td(), kept from an earlier run, is not getting through. HINT Reload the page to drop it.');
    expect(line({ ...left, named: true }).msg).toBe('running, but td() is not getting through. HINT');
  });

  it('says so for as long as another scene is in the editor', () => {
    const swapped = (links: Partial<Links>) => runningStatus({ ...none, ...links }, null, 'HINT', 'ctrl+enter');
    expect(swapped({ connector: artnet })).toEqual({
      kind: '',
      msg: 'the last scene is still running · art-net 10.0.0.5:6454 · ctrl+enter swaps this one in',
    });
    // An output that is not reached is the more urgent of the two.
    const lost = swapped({ connector: { ...artnet, delivered: false } });
    expect(lost.kind).toBe('error');
    expect(lost.msg).toMatch(/^the last scene is running, but artnet\(\) is not getting through/);
  });

  it('says when another tab has the lights, and what takes them back', () => {
    const two = { connector: artnet, universes: [0, 1], runKeys: 'ctrl+enter' };
    expect(line({ ...two, held: [] }).kind).toBe('ok');
    expect(line({ ...two, held: [0, 1] })).toEqual({ kind: '', msg: 'running, but another gobo tab has the lights · ctrl+enter takes them back' });
    expect(line({ ...two, held: [1] }).msg).toBe('running, but another gobo tab has universe 1 · ctrl+enter takes it back');
    // Nothing to do with a scene that is not using the connector.
    expect(line({ ...two, connector: null, held: [0] }).kind).toBe('ok');
  });

  it('turns red when the usb interface is unplugged', () => {
    const lost = { connected: false, named: true, lost: true };
    expect(line({ usb: lost })).toMatchObject({ kind: 'error', msg: expect.stringMatching(/unplugged/) });
    // In use without the scene calling usb().
    expect(line({ usb: { ...lost, named: false } }).kind).toBe('error');
  });

  it('does not mind a usb interface the scene is not using', () => {
    expect(line({ connector: artnet, usb: { connected: false, named: false, lost: true } }).kind).toBe('ok');
    expect(describeLinks({ ...none, connector: artnet, usb: { connected: true, named: false, lost: false } })?.text)
      .toBe('art-net 10.0.0.5:6454');
  });

  it('says what the connector cannot do, while the scene uses it', () => {
    const problems = [
      { id: 'a', level: 'warning' as const, text: 'the base is odd' },
      { id: 'b', level: 'error' as const, text: 'Art-Net to 10.0.0.5 is not getting out' },
    ];
    expect(line({ connector: artnet, problems }))
      .toEqual({ kind: 'error', msg: 'running, but Art-Net to 10.0.0.5 is not getting out' });
    expect(line({ connector: artnet, problems: problems.slice(0, 1) }, 'dimmer raised.')).toEqual({
      kind: 'ok',
      msg: '✓ running · art-net 10.0.0.5:6454 · ⚠ see log',
      full: 'dimmer raised. the base is odd',
    });
    expect(line({ problems }).kind).toBe('ok');
  });
});
