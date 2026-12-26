/**
 * The typefaces for the code.
 *
 * Each is in the app, so it looks the same on every computer and with the
 * internet off, and is fetched only once somebody picks it. All are under the
 * SIL Open Font License.
 */

import plex400 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url';
import plex700 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff2?url';
import jet400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url';
import jet700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2?url';
import fira400 from '@fontsource/fira-code/files/fira-code-latin-400-normal.woff2?url';
import fira700 from '@fontsource/fira-code/files/fira-code-latin-700-normal.woff2?url';
import atkinson400 from '@fontsource/atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-400-normal.woff2?url';
import atkinson700 from '@fontsource/atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-700-normal.woff2?url';

export type FontId = 'default' | 'jetbrains' | 'plex' | 'fira' | 'atkinson' | 'system';

interface Font {
  id: FontId;
  label: string;
  /** What CSS calls it. Not a name a computer might have a copy under. */
  family?: string;
  files?: [regular: string, bold: string];
}

export const FONTS: readonly Font[] = [
  { id: 'default', label: 'gobo (default)' },
  { id: 'jetbrains', label: 'JetBrains Mono', family: 'gobo-jetbrains', files: [jet400, jet700] },
  { id: 'plex', label: 'IBM Plex Mono', family: 'gobo-plex', files: [plex400, plex700] },
  { id: 'fira', label: 'Fira Code', family: 'gobo-fira', files: [fira400, fira700] },
  { id: 'atkinson', label: 'Atkinson Hyperlegible (easiest to read)', family: 'gobo-atkinson', files: [atkinson400, atkinson700] },
  { id: 'system', label: "this computer's own", family: 'ui-monospace' },
];

const _added = new Set<FontId>();

/** Draw the app in a typeface. An id nobody knows is the default. */
export function applyFont(id: FontId): void {
  const font = FONTS.find((f) => f.id === id);
  const root = document.documentElement.style;
  if (font?.family === undefined) {
    root.removeProperty('--font');
    root.removeProperty('--mono');
    return;
  }
  if (font.files && !_added.has(font.id)) {
    _added.add(font.id);
    font.files.forEach((url, i) => {
      document.fonts.add(new FontFace(font.family!, `url(${url}) format('woff2')`, { weight: i === 0 ? '400' : '700', display: 'swap' }));
    });
  }
  const stack = `${font.family}, ui-monospace, Menlo, Consolas, monospace`;
  root.setProperty('--font', stack);
  root.setProperty('--mono', stack);
}
