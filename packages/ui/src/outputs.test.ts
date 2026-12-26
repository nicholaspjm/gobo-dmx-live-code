/**
 * What the outputs panel says about the Art-Net nodes a search found.
 */

import { describe, expect, it } from 'vitest';

const g = globalThis as { window?: { location: { hostname: string } } };
g.window ??= { location: { hostname: 'localhost' } };
const { describeNode, nodeSearchLine } = await import('./outputs.js');

describe('a node that was found', () => {
  const node = (universes: number[]) => describeNode({ ip: '10.0.0.9', name: 'Node 4', universes });

  it('is named with its universes', () => {
    expect(node([0])).toBe('Node 4 · universe 0');
    expect(node([0, 1])).toBe('Node 4 · universes 0, 1');
    expect(node([0, 1, 2, 3])).toBe('Node 4 · universes 0 to 3');
    expect(node([0, 1, 4])).toBe('Node 4 · universes 0, 1, 4');
    expect(node([])).toBe('Node 4');
  });

  it('says where to patch when its outputs are not on universe 0', () => {
    expect(node([1])).toBe("Node 4 · universe 1. Patch its lights there: fixture(1, 'rgb', 1)");
  });
});

describe('the line under a search', () => {
  const found = [{ ip: '10.0.0.9', name: 'Node 4', universes: [0] }];

  it('speaks only when there is nothing to show', () => {
    expect(nodeSearchLine(null)).toBeNull();
    expect(nodeSearchLine({ nodes: [], searching: true })).toBeNull();
    expect(nodeSearchLine({ nodes: found, searching: false })).toBeNull();
    expect(nodeSearchLine({ nodes: [], searching: false })).toMatch(/^No node answered/);
    expect(nodeSearchLine({ nodes: [], searching: false, problem: 'no network' })).toBe('The search did not work: no network.');
  });
});
