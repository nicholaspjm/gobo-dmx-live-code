#!/usr/bin/env node
/**
 * Start gobo in one process, and open a browser on it.
 *
 * A browser cannot open a UDP socket, so something native has to run for
 * Art-Net or sACN to reach a rig. This script is the only thing to start: it
 * serves the app and sends UDP from the same process, on one port, so the
 * page's WebSocket is same-origin and there is no second process to forget.
 *
 *   npm start                    build if needed, serve, open a browser
 *   npm start -- --no-open       same, without opening a browser
 *   npm start -- --rebuild       force a fresh UI build first
 *
 * For development use `npm run dev` instead, which runs Vite with hot reload
 * and the bridge alongside it.
 */

import { existsSync, statSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { NODE_NEEDED, nodeTooOld } from './node-version.mjs';

// Before anything else, because an older Node fails inside the build instead,
// with an error that does not mention Node.
if (nodeTooOld(process.versions.node)) {
  console.error(`[gobo] this needs Node ${NODE_NEEDED} or newer, and this is ${process.versions.node}. Get the current one from https://nodejs.org`);
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const uiDist = join(root, 'dist');
const bridgeEntry = join(root, 'packages', 'bridge', 'dist', 'index.js');

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log(`gobo

  npm start                  build if needed, serve the app, open a browser
  npm start -- --no-open     do not open a browser
  npm start -- --rebuild     rebuild the UI first
  npm start -- --lan         let phones and tablets on this network open it too
  npm start -- --allow-origin https://example.com
                             also accept a copy of gobo hosted there

Development with hot reload: npm run dev
`);
  process.exit(0);
}

/**
 * Run a build step by invoking its tool with node directly.
 *
 * Not via npm: npm is a .cmd shim on Windows, and Node refuses to spawn .cmd
 * without shell: true, which in turn prints a deprecation warning. Calling the
 * tool's own entry point avoids both, and skips an npm process per step.
 */
function run(label, toolPath, toolArgs, cwd = root) {
  console.log(`[gobo] ${label}`);
  const r = spawnSync(process.execPath, [toolPath, ...toolArgs], { cwd, stdio: 'inherit' });
  if (r.error) {
    console.error(`[gobo] ${label} could not start: ${r.error.message}`);
    process.exit(1);
  }
  if (r.status !== 0) {
    console.error(`[gobo] ${label} failed (exit ${r.status}).`);
    process.exit(1);
  }
}

const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');

/** Newest mtime under a directory, so a stale build can be noticed. */
function newestMtime(dir, skip = new Set(['node_modules', 'dist', '.git'])) {
  let newest = 0;
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else newest = Math.max(newest, statSync(p).mtimeMs);
    }
  };
  try { walk(dir); } catch { /* unreadable tree, fall through to building */ }
  return newest;
}

const uiBuilt = existsSync(join(uiDist, 'index.html'));
const uiStale = uiBuilt
  && newestMtime(join(root, 'packages', 'ui')) > statSync(join(uiDist, 'index.html')).mtimeMs;

if (args.includes('--rebuild') || !uiBuilt || uiStale) {
  run(uiBuilt ? 'UI changed since the last build, rebuilding' : 'building the app',
      viteBin, ['build'], join(root, 'packages', 'ui'));
}

const bridgeBuilt = existsSync(bridgeEntry);
const bridgeStale = bridgeBuilt
  && newestMtime(join(root, 'packages', 'bridge')) > statSync(bridgeEntry).mtimeMs;

if (args.includes('--rebuild') || !bridgeBuilt || bridgeStale) {
  run(bridgeBuilt ? 'bridge changed since the last build, rebuilding' : 'building the bridge',
      tscBin, ['-p', join(root, 'packages', 'bridge', 'tsconfig.json')]);
}

// Hand the bridge its flags, then run it in THIS process rather than spawning
// a child, so there is exactly one process to start and to stop.
// This list is rebuilt rather than forwarded whole, so only flags named here
// reach the bridge. --lan and --allow-origin are the bridge's and pass straight
// through; leaving one out would make `npm start -- --lan` start a
// loopback-only connector without a word.
const passThrough = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--lan') passThrough.push('--lan');
  if (args[i] === '--allow-origin' && args[i + 1] !== undefined) passThrough.push('--allow-origin', args[++i]);
}

process.argv = [
  process.argv[0],
  bridgeEntry,
  '--ui', uiDist,
  ...(args.includes('--no-open') ? [] : ['--open']),
  ...passThrough,
];

console.log('[gobo] starting');
await import(pathToFileURL(bridgeEntry).href);
