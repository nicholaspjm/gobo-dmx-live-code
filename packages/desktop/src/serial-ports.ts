/**
 * Choosing a serial port for usb().
 *
 * A browser shows its own list when a page asks for a port. Electron has none
 * and refuses the request unless the app picks, so the app does: main.ts asks
 * the question, and this decides what is worth asking about.
 */

import type { SerialPort } from 'electron';

/** More buttons than this do not fit a message box. */
const MAX_CHOICES = 8;

/**
 * The ports that could be a USB DMX interface. A USB device says who made it;
 * built-in and Bluetooth ports do not, and are only offered when there is
 * nothing else, for a driver that leaves it out.
 */
export function usbPorts(ports: readonly SerialPort[]): SerialPort[] {
  const usb = ports.filter((p) => p.vendorId !== undefined && p.vendorId !== '');
  return (usb.length > 0 ? usb : [...ports]).slice(0, MAX_CHOICES);
}

/** What to call a port on a button. */
export function portLabel(port: SerialPort): string {
  const name = port.displayName || port.portName;
  const which = port.serialNumber || (port.displayName ? port.portName : '');
  return which ? `${name} (${which})` : name;
}

/**
 * The id of the port to open, or '' for none, which the page sees as a
 * cancelled request. Asks only when there is a choice to make.
 */
export async function choosePort(
  ports: readonly SerialPort[],
  ask: (labels: string[]) => Promise<number>,
): Promise<string> {
  const choices = usbPorts(ports);
  if (choices.length === 0) return '';
  if (choices.length === 1 && choices[0].vendorId) return choices[0].portId;
  const picked = await ask(choices.map(portLabel));
  return choices[picked]?.portId ?? '';
}
