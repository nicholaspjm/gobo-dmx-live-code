/**
 * Which file in the app answers an address the window asks for.
 *
 * Its own module, with no Electron in it, because the rule that nothing outside
 * the folder is served needs a test.
 */

import { join, normalize, sep } from 'node:path';

/**
 * The path of the file for `url`: undefined when the address is not the app's
 * own, and null when it is and there is no such file to give.
 */
export function pageFile(uiDir: string, url: string, appUrl: string): string | null | undefined {
  const asked = new URL(url);
  if (asked.origin !== new URL(appUrl).origin) return undefined;
  let path: string;
  try {
    path = decodeURIComponent(asked.pathname);
  } catch {
    return null;
  }
  if (path.includes('\0')) return null;
  const file = normalize(join(uiDir, path.endsWith('/') ? `${path}index.html` : path));
  return file.startsWith(normalize(uiDir) + sep) ? file : null;
}
