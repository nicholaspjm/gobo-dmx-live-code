import { describe, it, expect } from 'vitest';
import {
  applyConfig, mayShareReceiver, readConfigFile, sacnBaseProblem, targetOf, type BridgeConfig, type Target,
} from './config.js';

const working: BridgeConfig = { mode: 'artnet', artnet: { host: '2.0.0.1', port: 6454 } };

describe('config messages', () => {
  it('takes what the page sends', () => {
    const sent = applyConfig(working, { type: 'config', mode: 'osc', osc: { host: '127.0.0.1', port: 9001 } });
    expect(sent.refused).toBeNull();
    expect(targetOf(sent.config)).toEqual({ mode: 'osc', host: '127.0.0.1', port: 9001 });
  });

  it.each([70000, 0, 1.5, -1, 'dmx'])('keeps the output that works when the port is %s', (port) => {
    const sent = applyConfig(working, { mode: 'artnet', artnet: { host: '2.0.0.2', port } });
    expect(sent.config).toBe(working);
    expect(sent.refused).toBe(
      `artnet() port ${JSON.stringify(port)} is not a whole number from 1 to 65535: leave it out to use 6454`,
    );
  });

  it.each(['', '  ', 7, {}])('keeps the output that works when the host is %j', (host) => {
    const sent = applyConfig(working, { mode: 'osc', osc: { host, port: 9000 } });
    expect(sent.config).toBe(working);
    expect(sent.refused).toContain('osc() needs an address');
  });

  it('names the modes for one it does not know', () => {
    const sent = applyConfig(working, { mode: 'artnett' });
    expect(sent.config).toBe(working);
    expect(sent.refused).toContain('artnet, sacn, osc, mock');
  });

  it('reads a port written as text, and a missing one as the usual', () => {
    const port = (value: unknown): unknown =>
      applyConfig({ mode: 'mock' }, { mode: 'artnet', artnet: { host: '2.0.0.1', port: value } }).config.artnet?.port;
    expect(port('6455')).toBe(6455);
    expect(port(undefined)).toBe(6454);
    expect(port(null)).toBe(6454);
  });

  it.each([300, 250, -1, 99.5])('still switches to sACN when the priority is %s, at the usual one', (priority) => {
    const sent = applyConfig(working, { mode: 'sacn', sacn: { universe: 1, priority } });
    expect(sent.refused).toBeNull();
    expect(sent.warning).toContain('from 0 to 200: using 100 instead');
    expect(targetOf(sent.config)).toEqual({ mode: 'sacn', base: 1, priority: 100 });
  });

  it('allows the whole legal range of priorities', () => {
    for (const priority of [0, 1, 200]) {
      const sent = applyConfig(working, { mode: 'sacn', sacn: { priority } });
      expect(sent.warning).toBeNull();
      expect(targetOf(sent.config)).toMatchObject({ priority });
    }
  });

  it('falls back to base 1 for a universe E1.31 reserves, and says so', () => {
    const { config } = applyConfig(working, { mode: 'sacn', sacn: { universe: 0 } });
    expect(targetOf(config)).toMatchObject({ base: 1 });
    expect(sacnBaseProblem(config)).toContain('base universe 0');
    expect(sacnBaseProblem(working)).toBeNull();
  });
});

describe('the config file', () => {
  it('broadcasts Art-Net when it names no host', () => {
    expect(targetOf(readConfigFile({ mode: 'artnet', artnet: { port: 6454 } }).config))
      .toEqual({ mode: 'artnet', host: '255.255.255.255', port: 6454 });
    expect(targetOf(readConfigFile({ mode: 'artnet' }).config)).toMatchObject({ host: '255.255.255.255' });
  });

  it('stays in mock when a value cannot be used', () => {
    const file = readConfigFile({ mode: 'artnet', artnet: { host: '2.0.0.1', port: 70000 } });
    expect(file.config.mode).toBe('mock');
    expect(file.refused).toContain('70000');
  });

  it('keeps the mock settings', () => {
    expect(readConfigFile({ mode: 'mock', mock: { logIntervalFrames: 60 } }).config.mock?.logIntervalFrames).toBe(60);
  });
});

describe('which network sACN goes out on', () => {
  const working: BridgeConfig = { mode: 'mock' };
  const send = (sacn: Record<string, unknown>, from = working) => applyConfig(from, { mode: 'sacn', sacn });

  it('is the one the line names, and only while it does', () => {
    const named = send({ universe: 1, network: ' 2.0.0.10 ' });
    expect(targetOf(named.config)).toEqual({ mode: 'sacn', base: 1, priority: 100, network: '2.0.0.10' });
    expect(targetOf(send({ universe: 1 }, named.config).config)).toEqual({ mode: 'sacn', base: 1, priority: 100 });
  });

  it('has to be an address', () => {
    const sent = send({ universe: 1, network: 'en0' });
    expect(sent.refused).toContain("sacn(1, 100, '2.0.0.10')");
    expect(sent.config).toEqual(working);
  });
});

describe('whether one box may hear two targets', () => {
  const art = (host: string, port = 6454): Target => ({ mode: 'artnet', host, port });
  const sacn: Target = { mode: 'sacn', base: 1, priority: 100 };
  const osc: Target = { mode: 'osc', host: '127.0.0.1', port: 9000 };

  it.each<[string, Target, Target, boolean]>([
    ['two nodes', art('2.0.0.1'), art('2.0.0.2'), false],
    ['a broadcast and one node on it', art('2.255.255.255'), art('2.0.0.2'), true],
    ['one node and a broadcast', art('2.0.0.2'), art('255.255.255.255'), true],
    ['a name, which could be anything', art('node.local'), art('2.0.0.2'), true],
    ['Art-Net and sACN', art('2.0.0.1'), sacn, true],
    ['sACN on another base', sacn, { ...sacn, base: 5 }, false],
    ['sACN on another network', sacn, { ...sacn, network: '2.0.0.10' }, true],
    ['Art-Net and OSC', art('2.255.255.255'), osc, false],
    ['anything and mock', art('2.255.255.255'), { mode: 'mock' }, false],
  ])('%s', (_name, a, b, expected) => {
    expect(mayShareReceiver(a, b)).toBe(expected);
  });

  it('knows a broadcast address that does not end in .255', () => {
    expect(mayShareReceiver(art('10.0.0.127'), art('10.0.0.5'), ['10.0.0.127'])).toBe(true);
  });
});
