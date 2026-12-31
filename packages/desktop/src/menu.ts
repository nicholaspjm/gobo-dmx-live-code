/**
 * The application menu.
 *
 * Electron's own has Reload on ctrl+R and Close on ctrl+W, and hiding the menu
 * bar does not switch its shortcuts off. Either one drops the page's connection,
 * which darkens the rig, so a released build has neither.
 */

import type { MenuItemConstructorOptions } from 'electron';

export function menuTemplate(platform: string, packaged: boolean, redo: () => void = () => {}): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin';
  // Written out for Redo: the ready-made one asks the browser's own history,
  // which has nothing to redo, because the editor keeps a history of its own.
  // It also offers smart quotes, which do not work in a scene.
  const edit: MenuItemConstructorOptions[] = [
    { role: 'undo' },
    { label: 'Redo', accelerator: mac ? 'Shift+Command+Z' : 'Control+Y', click: redo },
    { type: 'separator' },
    { role: 'cut' },
    { role: 'copy' },
    { role: 'paste' },
    { role: 'pasteAndMatchStyle' },
    { role: 'delete' },
    { role: 'selectAll' },
  ];
  if (mac) {
    edit.push({ type: 'separator' }, { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] });
  }
  const view: MenuItemConstructorOptions[] = [
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ];
  if (!packaged) {
    view.push({ type: 'separator' }, { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' });
  }
  return [
    // On macOS the first menu is the app's own, and holds Quit. Written out,
    // because the ready-made one calls the app gobo-desktop. That is the name
    // Electron keeps people's scenes under, so the name itself has to stay.
    mac ? {
      label: 'gobo',
      submenu: [
        { role: 'about', label: 'About gobo' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide', label: 'Hide gobo' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit gobo' },
      ],
    } : { label: 'File', submenu: [{ role: 'quit' }] },
    { label: 'Edit', submenu: edit },
    { label: 'View', submenu: view },
    ...(mac ? [{ label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }] } as MenuItemConstructorOptions] : []),
  ];
}
