/**
 * What the page may use of this computer.
 *
 * Electron says yes to everything a page asks for unless it is told otherwise,
 * and asks nobody. A scene can come from a stranger, and in a browser it would
 * have to ask for the microphone. So only what gobo itself uses is allowed.
 */

const ALLOWED: ReadonlySet<string> = new Set([
  'midi',                                        // midi() and pad()
  'midiSysex',                                   // the name Electron asks under for any MIDI
  'serial',                                      // usb()
  'clipboard-sanitized-write',                   // share, and copying a fixture's lines
  'fileSystem',                                  // saving a scene to a file
  'screen-wake-lock',                            // the screen stays on while a scene runs
  'fullscreen',
]);

export const isAllowed = (permission: string): boolean => ALLOWED.has(permission);
