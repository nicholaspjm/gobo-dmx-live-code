/**
 * Writes /sw.js once a build is on disk: the worker in service-worker.js, with
 * the list of files to keep and a version that changes when any of them does.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Files nobody needs with the internet off. */
const SKIP = /^(?:sw\.js|og\.png|robots\.txt|sitemap\.xml|LICENSE\.txt|THIRD_PARTY_NOTICES\.txt|CNAME|.*\.map)$/;

/** The address each file in a build is asked for by, in a fixed order. */
export function offlinePaths(files: readonly string[]): string[] {
  return files
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => !SKIP.test(f) && !/(?:^|\/)\./.test(f))
    .map((f) => `/${f.replace(/(^|\/)index\.html$/, '$1')}`)
    .sort();
}

/** The worker for a build. `read` gives the contents of one of its files. */
export function serviceWorker(files: readonly string[], read: (file: string) => Buffer): string {
  const hash = createHash('sha256');
  const source = readFileSync(join(HERE, 'service-worker.js'), 'utf8');
  hash.update(source);
  const kept = files.filter((f) => offlinePaths([f]).length > 0).sort();
  for (const f of kept) hash.update(f).update(read(f));
  return source
    .replace("'__VERSION__'", () => JSON.stringify(hash.digest('hex').slice(0, 12)))
    .replace('__FILES__', () => JSON.stringify(offlinePaths(kept)));
}

export function offlineFiles(): Plugin {
  let out = '';
  return {
    name: 'gobo-offline-files',
    apply: 'build',
    configResolved(config) {
      out = join(config.root, config.build.outDir);
    },
    // After everything is written, the files copied from public/ included.
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name).slice(out.length + 1));
      writeFileSync(join(out, 'sw.js'), serviceWorker(files, (f) => readFileSync(join(out, f))));
    },
  };
}
