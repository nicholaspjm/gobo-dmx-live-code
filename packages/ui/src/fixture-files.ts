/**
 * Fixture files somebody brings: gobo's own, and the three other formats
 * lights are described in. What a file is comes from what is in it, since a
 * download may be called anything.
 */

import { parseImportString, validateFixture, type FixtureDef } from '@gobo/core';
import type { RawLight } from '@gobo/core/import';

export interface FixtureFile {
  /** What to call it in a message. */
  name: string;
  /** Every mode in the file that gobo can drive. */
  fixtures: Array<{ id: string; def: FixtureDef }>;
}

/** What the file picker offers. */
export const FIXTURE_FILE_TYPES = '.json,.qxf,.gdtf,application/json';

/** Whether a file dropped on the page is a fixture rather than a scene. */
export function isFixtureFileName(name: string): boolean {
  return /\.(?:qxf|gdtf|json)$/i.test(name);
}

/** The largest file worth reading. A GDTF carries 3D models and pictures. */
const MAX_BYTES = 64 * 1024 * 1024;

async function fromOther(read: (i: typeof import('@gobo/core/import')) => RawLight | Promise<RawLight>): Promise<FixtureFile> {
  // Fetched when it is needed: most people never import anything.
  const importer = await import('@gobo/core/import');
  const light = await read(importer);
  let refused = '';
  const fixtures = importer.buildLight(light).flatMap(({ id, def }) => {
    const result = validateFixture(id, def);
    if (result.ok) return [{ id: result.id, def: result.def }];
    refused = result.error;
    return [];
  });
  if (fixtures.length === 0) throw new Error(refused || 'the file has no modes gobo can use');
  return { name: light.name, fixtures };
}

/** What a file turned out to be, whether or not a light came out of it. */
export type FixtureFormat = 'gdtf' | 'qlcplus' | 'ofl' | 'gobo' | 'unknown';

/** Throws with the reason when a file is not a fixture. `is` hears its format first. */
export async function readFixtureFile(
  file: Pick<File, 'arrayBuffer' | 'size'>, is: (format: FixtureFormat) => void = () => {},
): Promise<FixtureFile> {
  if (file.size > MAX_BYTES) throw new Error('the file is too large to be a fixture');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) { is('gdtf'); return fromOther((i) => i.readGdtf(bytes)); }
  const text = new TextDecoder().decode(bytes).trimStart();
  if (text.startsWith('<')) { is('qlcplus'); return fromOther((i) => i.readQxf(text)); }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('not a fixture file. gobo reads its own .json, QLC+ .qxf, GDTF, and Open Fixture Library .json');
  }
  if (typeof json === 'object' && json !== null && 'modes' in json) {
    is('ofl');
    return fromOther((i) => i.readOfl(json as Record<string, unknown>));
  }
  is('gobo');
  const parsed = parseImportString(text);
  if (!parsed.ok || !parsed.id || !parsed.def) throw new Error(parsed.error ?? 'not a fixture file');
  return { name: parsed.id, fixtures: [{ id: parsed.id, def: parsed.def }] };
}
