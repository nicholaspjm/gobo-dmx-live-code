#!/usr/bin/env node
/**
 * Builds fixtures/library/lights.json, the bundled library of real lights, from
 * the two open collections it comes from.
 *
 *   git clone --depth 1 https://github.com/OpenLightingProject/open-fixture-library ofl
 *   git clone --depth 1 https://github.com/mcallegari/qlcplus qlcplus
 *   npx tsx scripts/build-light-library.mjs ofl qlcplus
 *
 * Every mode goes through the readers that import a single file in the app, and
 * then through the validator. A light in both collections is taken from the one
 * that describes more of its modes.
 *
 * Scenes hold these ids, so an id that was in the library and would no longer
 * be there stops the build. --allow-lost writes it anyway.
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { nameLight, readOfl, readQxf, unpackLibrary, writeLibrary } from '../packages/core/src/import/index.ts';
import { validateFixture } from '../packages/core/src/fixture-validator.ts';

const OUT = fileURLToPath(new URL('../fixtures/library/lights.json', import.meta.url));

const args = process.argv.slice(2);
const [ofl, qlc] = args.filter((a) => !a.startsWith('--'));
if (!ofl || !qlc) {
  console.error('usage: npx tsx scripts/build-light-library.mjs <open-fixture-library> <qlcplus>');
  process.exit(2);
}

const folders = (dir) => readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const files = (dir, ending) => readdirSync(dir).filter((f) => f.endsWith(ending)).sort();

/** One maker under one name, however each collection spells it. */
const MAKERS = new Map(Object.entries({
  adj: 'American DJ', americandj: 'American DJ',
  chauvetdj: 'Chauvet', chauvetprofessional: 'Chauvet', chauvetpro: 'Chauvet',
  martinprofessional: 'Martin', highend: 'High End Systems', highendsystems: 'High End Systems',
  jbsystems: 'JB Systems', claypaky: 'Clay Paky', glp: 'GLP', germanlightproducts: 'GLP',
}));
const fold = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** Models named with a word scripts/check-names.mjs does not let through. Spelled
 *  backwards for the reason given there. */
const REFUSED = new RegExp(`\\b(?:${['supo', 'tennos', 'ukiah'].map((w) => [...w].reverse().join('')).join('|')})\\b`, 'i');

const lights = new Map();
let read = 0;
function take(source, light) {
  read++;
  const named = nameLight(light);
  if (REFUSED.test(named.name)) return;
  named.modes = named.modes.filter((m) => m.channels.length <= 128 && m.channelCount <= 512);
  if (named.modes.length === 0) return;
  // The same maker in two spellings would be two headings in the library.
  const maker = fold(named.manufacturer);
  named.manufacturer = MAKERS.get(maker) ?? spelling.get(maker) ?? named.manufacturer;
  spelling.set(maker, named.manufacturer);
  const model = fold(named.name).replace(fold(named.manufacturer), '');
  const key = `${fold(named.manufacturer)}/${model || fold(named.name)}`;
  const other = lights.get(key);
  if (other === undefined || named.modes.length > other.light.modes.length) lights.set(key, { source, light: named });
}
const spelling = new Map();

const oflDir = join(ofl, 'fixtures');
const makers = JSON.parse(readFileSync(join(oflDir, 'manufacturers.json'), 'utf8'));
for (const maker of folders(oflDir)) {
  for (const f of files(join(oflDir, maker), '.json')) {
    const file = JSON.parse(readFileSync(join(oflDir, maker, f), 'utf8'));
    // A file that only says the light goes by another name now.
    if (file.modes) take('ofl', readOfl(file, makers[maker]?.name ?? maker));
  }
}
const qlcDir = join(qlc, 'resources', 'fixtures');
for (const maker of folders(qlcDir)) {
  for (const f of files(join(qlcDir, maker), '.qxf')) take('qlc', readQxf(readFileSync(join(qlcDir, maker, f), 'utf8')));
}

const byMaker = new Map();
const kept = [...lights.values()].sort((a, b) =>
  a.light.manufacturer.localeCompare(b.light.manufacturer, 'en') || a.light.name.localeCompare(b.light.name, 'en', { numeric: true }));
for (const { light } of kept) byMaker.set(light.manufacturer, [...(byMaker.get(light.manufacturer) ?? []), light]);

const text = writeLibrary(byMaker);
const library = unpackLibrary(JSON.parse(text));
let bad = 0;
for (const { id, def } of library.values()) {
  const result = validateFixture(id, def);
  if (!result.ok) { bad++; console.error(`${id}: ${result.error}`); }
}
if (bad > 0) process.exit(1);

if (existsSync(OUT)) {
  const lost = [...unpackLibrary(JSON.parse(readFileSync(OUT, 'utf8'))).keys()].filter((id) => !library.has(id));
  if (lost.length > 0) {
    console.error(`${lost.length} ids would be lost, and scenes may hold them:\n  ${lost.slice(0, 40).join('\n  ')}`);
    if (!args.includes('--allow-lost')) process.exit(1);
  }
}
writeFileSync(OUT, text);
const from = (source) => kept.filter((k) => k.source === source).length;
console.log(`${kept.length} lights in ${library.size} modes from ${byMaker.size} makers `
  + `(${from('ofl')} from the Open Fixture Library, ${from('qlc')} from QLC+), out of ${read} files.`);
