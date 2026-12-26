/**
 * The licence notices the site has to serve. Run over the real node_modules,
 * because the list is only right if it follows what is installed.
 */

import { describe, it, expect } from 'vitest';

import { librarySources, shippedPackages, thirdPartyNotices } from '../third-party.js';

describe('third-party notices', () => {
  const packages = shippedPackages();

  it('covers the pattern engine, the editor and the formatter', () => {
    const names = packages.map((p) => p.name);
    for (const name of ['@strudel/core', '@strudel/mini', '@codemirror/view', 'fraction.js', 'prettier']) {
      expect(names).toContain(name);
    }
    expect(names.some((n) => n.startsWith('@gobo/'))).toBe(false);
  });

  it('credits the collections the light library comes from', () => {
    const text = thirdPartyNotices(librarySources());
    expect(text).toContain('Copyright (c) 2017 Florian & Felix Edelmann');
    expect(text).toMatch(/Q Light Controller Plus .*Apache-2\.0/);
    expect(text).toContain('Apache License');
  });

  it('has a licence text for every package', () => {
    expect(packages.filter((p) => p.notices.length === 0).map((p) => p.name)).toEqual([]);
  });

  it('names each package with its licence and source, and prints a shared licence once', () => {
    const text = thirdPartyNotices();
    expect(text).toMatch(/^@strudel\/core \S+ · AGPL-3\.0-or-later · https:\/\/codeberg\.org\/uzu\/strudel$/m);
    const same = { name: 'a', version: '1', license: 'MIT', source: 'x', notices: ['the same words'] };
    expect(thirdPartyNotices([same, { ...same, name: 'b' }]).match(/the same words/g)).toHaveLength(1);
  });

  it('still names a package with no licence file', () => {
    const text = thirdPartyNotices([{ name: 'bare', version: '2.0.0', license: 'MIT', source: 'x', notices: [] }]);
    expect(text).toContain('bare 2.0.0 · MIT');
  });
});
