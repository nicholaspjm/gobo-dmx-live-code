/**
 * The licence files the site serves beside the app.
 *
 * The bundle strips every comment, notices included, and the licences of what
 * is in it ask for those to be kept. So a build writes them out as text:
 * gobo's own licence, and one file with every package the app ships. The about
 * section in the docs links to both.
 *
 * Read from node_modules each time, so a dependency added later is in the file
 * without anyone remembering to add it.
 */

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const HERE = dirname(fileURLToPath(import.meta.url));

export interface ShippedPackage {
  name: string;
  version: string;
  license: string;
  /** Where its source is, as its package.json gives it. */
  source: string;
  /** The text of its licence and notice files. */
  notices: string[];
}

interface Manifest {
  name: string;
  version: string;
  license?: string;
  repository?: string | { url?: string };
  dependencies?: Record<string, string>;
}

function manifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;
}

/** Find an installed package the way Node does, from the folder that asks. */
function resolvePackage(name: string, from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, 'node_modules', name);
    if (existsSync(join(at, 'package.json'))) return realpathSync(at);
    if (dirname(dir) === dir) throw new Error(`${name} is not installed, so its licence cannot be listed`);
  }
}

function sourceOf(m: Manifest): string {
  const url = typeof m.repository === 'string' ? m.repository : m.repository?.url;
  if (url === undefined) return `https://www.npmjs.com/package/${m.name}`;
  const plain = url.replace(/^git\+/, '').replace(/^ssh:\/\/git@/, 'https://').replace(/\.git$/, '');
  // The short form, owner/name, means GitHub.
  return /^[\w-]+\/[\w.-]+$/.test(plain) ? `https://github.com/${plain}` : plain;
}

/** Every package the app ships, except gobo's own, sorted by name. */
export function shippedPackages(from = HERE): ShippedPackage[] {
  const found = new Map<string, ShippedPackage>();
  const visited = new Set<string>();
  const walk = (dir: string): void => {
    for (const name of Object.keys(manifest(dir).dependencies ?? {})) {
      const at = resolvePackage(name, dir);
      if (visited.has(at)) continue;
      visited.add(at);
      walk(at);
      if (name.startsWith('@gobo/')) continue;
      const m = manifest(at);
      found.set(`${m.name}@${m.version}`, {
        name: m.name,
        version: m.version,
        license: m.license ?? 'see below',
        source: sourceOf(m),
        notices: readdirSync(at)
          .filter((f) => /^(licen[cs]e|copying|notice|third[-_]party)/i.test(f))
          .sort()
          .map((f) => readFileSync(join(at, f), 'utf8').trim()),
      });
    }
  };
  walk(from);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The collections the light library comes from. See fixtures/library/README.md. */
export function librarySources(): ShippedPackage[] {
  const licence = (file: string): string => readFileSync(join(HERE, '../../fixtures/library', file), 'utf8').trim();
  return [
    { name: 'Open Fixture Library', version: '(fixture definitions)', license: 'MIT', source: 'https://github.com/OpenLightingProject/open-fixture-library', notices: [licence('LICENSE-open-fixture-library.txt')] },
    { name: 'Q Light Controller Plus', version: '(fixture definitions, converted)', license: 'Apache-2.0', source: 'https://github.com/mcallegari/qlcplus', notices: [licence('LICENSE-qlcplus.txt')] },
  ];
}

/** The notices as one text file. A licence several packages share is printed once. */
export function thirdPartyNotices(packages = shippedPackages()): string {
  const byText = new Map<string, ShippedPackage[]>();
  for (const p of packages) {
    // A package that ships no licence file is still named, with its licence.
    for (const text of p.notices.length > 0 ? p.notices : ['']) {
      byText.set(text, [...(byText.get(text) ?? []), p]);
    }
  }
  const rule = '-'.repeat(78);
  const parts = [...byText].map(([text, users]) => [
    rule,
    ...users.map((p) => `${p.name} ${p.version} · ${p.license} · ${p.source}`),
    rule,
    '',
    text === '' ? 'This package comes with no licence file of its own.' : text,
    '',
  ].join('\n'));
  return [
    'gobo includes the software below. Each part keeps its own licence.',
    '',
    'gobo itself is licensed under the GNU Affero General Public License, version 3',
    'or later. Its source: https://github.com/nicholaspjm/gobo-dmx-live-code',
    '',
    ...parts,
  ].join('\n');
}

/** Serves both files in development and writes them out in a build. */
export function licenceFiles(): Plugin {
  const files: Record<string, () => string> = {
    'LICENSE.txt': () => readFileSync(join(HERE, '../../LICENSE'), 'utf8'),
    'THIRD_PARTY_NOTICES.txt': () => thirdPartyNotices([...shippedPackages(), ...librarySources()]),
  };
  return {
    name: 'gobo-licence-files',
    generateBundle() {
      for (const [fileName, source] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName, source: source() });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const make = files[(req.url ?? '').split('?')[0].slice(1)];
        if (make === undefined) { next(); return; }
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(make());
      });
    },
  };
}
