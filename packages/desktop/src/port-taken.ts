/**
 * What to say when something else already has the bridge's port.
 *
 * It is nearly always gobo's own connector, which starts at login with no
 * window, so "quit it" is no help without saying how.
 */

/** Whether the answer from the port is gobo's, going by the page it sends. */
export function isGobo(body: string): boolean {
  return /^gobo bridge running/.test(body) || /<title>[^<]*gobo/i.test(body);
}

/** The command that stops a downloaded connector on this system. */
export function stopCommand(platform: string): string {
  return platform === 'win32'
    ? 'taskkill /F /IM gobo-connector-windows.exe'
    : 'pkill -f gobo-connector';
}

/** The failure page's paragraphs, as HTML. `retryUrl` checks the port again. */
export function portTakenPage(platform: string, gobo: boolean, retryUrl: string, hostedApp: string): string[] {
  const retry = `Then <a href="${retryUrl}">try again</a>.`;
  if (!gobo) {
    return [
      'Another program is using the port this app needs, so there is nothing to show yet.',
      `Close it. ${retry}`,
    ];
  }
  const where = platform === 'win32' ? 'Command Prompt' : 'a terminal';
  return [
    'The gobo connector is running. It does the same job as this app, uses the same port, and '
      + 'starts when you log in, with no window.',
    `To use this app instead, stop it with this in ${where}: <code>${stopCommand(platform)}</code>`,
    ...(platform === 'win32' ? [] : [
      'If Homebrew installed it, use this, or it comes straight back: <code>brew services stop gobo-connector</code>',
    ]),
    `If it is gobo running from <code>npm start</code>, press ctrl+C in that terminal. ${retry}`,
    `Or leave it running and use gobo in a browser: <a href="${hostedApp}">${hostedApp}</a>`,
  ];
}
