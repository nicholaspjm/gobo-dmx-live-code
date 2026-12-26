/** The privacy page and the code have to say the same thing. */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { DOCS_PAGES } from '../docs-pages.js';
import contract from './usage-contract.json';

const read = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const page = read('docs/privacy.md');

describe('the privacy page', () => {
  it('has a line for every kind of thing that can be sent', () => {
    const line: Record<string, string> = {
      visit: '| A visit |', first: '| The first visit of a week or month |', page: '| A page |', stay: 'how long it was open',
      step: '| First steps |', panel: 'panels', use: '| Features |', output: '| Outputs |', example: 'bundled scenes',
      import: '| Imported fixtures |', search: '| Searches |', theme: 'themes',
      session: 'how long gobo was open', run: 'whether each run worked', function: "which of gobo's own functions", setting: 'changes to a few settings',
    };
    expect(Object.keys(line).sort()).toEqual([...Object.keys(contract.counts), ...Object.keys(contract.events)].sort());
    for (const words of Object.values(line)) expect(page).toContain(words);
    expect(page).toContain('| Problems |');
  });

  it('names the address things go to, and is one of the pages', () => {
    expect(page).toContain(new URL(contract.address).hostname);
    expect(DOCS_PAGES.some((p) => p.slug === 'privacy')).toBe(true);
  });

  it('is counted by a name in the contract, like every page', () => {
    for (const p of DOCS_PAGES) expect(contract.counts.page.names).toContain(p.slug === '' ? 'docs' : p.slug);
  });
});

it('nothing says that gobo collects nothing', () => {
  for (const file of ['README.md', 'SECURITY.md', 'docs/code-signing.md', 'docs/faq.md', 'docs/download.md', 'docs/README.md', 'packages/ui/src/docs.ts']) {
    expect(read(file), file).not.toMatch(/no analytics|collects nothing|no tracking|no telemetry|nothing is uploaded/i);
  }
});
