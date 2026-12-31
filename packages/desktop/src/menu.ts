/**
 * The application menu.
 *
 * Electron's own has Reload on ctrl+R and Close on ctrl+W, and hiding the menu
 * bar does not switch its shortcuts off. Either one drops the page's connection,
 * which darkens the rig, so a released build has neither.
 */

import type { MenuItemConstructorOptions } from 'electron';

export function menuTemplate(platform: string, packaged: boolean): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin';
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
    { role: 'editMenu' },
    { label: 'View', submenu: view },
    ...(mac ? [{ label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }] } as MenuItemConstructorOptions] : []),
  ];
}
