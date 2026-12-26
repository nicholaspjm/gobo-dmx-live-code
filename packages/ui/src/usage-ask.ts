/**
 * The question about usage data: a strip above the editor, like the one about
 * the connector.
 *
 * It waits for a moment with no lights running and goes away when a scene
 * runs. Three times unanswered and it is not put again. The answer can be
 * changed in the settings.
 */

import type { Usage } from './usage.js';

const WEB = 'gobo counts what gets used, anonymously. Allow details too: when, which functions, and what goes wrong? '
  + 'Never your code, names or addresses.';
const APP = 'This app sends nothing about how you use it. Allow it to send what you use, when, and what goes wrong? '
  + 'Never your code, names or addresses.';

export function mountUsageAsk(usage: Usage, desktop: boolean): { look: (running: boolean) => void } {
  const strip = document.getElementById('usage-ask') as HTMLElement;
  const show = (on: boolean): void => {
    strip.classList.toggle('open', on);
    strip.setAttribute('aria-hidden', String(!on));
  };
  let put = false;

  document.getElementById('usage-ask-text')!.textContent = desktop ? APP : WEB;
  document.getElementById('usage-ask-yes')!.addEventListener('click', () => { usage.choose('details'); show(false); });
  // On the website the counts were never part of the question.
  document.getElementById('usage-ask-no')!.addEventListener('click', () => { usage.choose(desktop ? 'off' : 'counts'); show(false); });

  return {
    look(running) {
      if (running) { show(false); return; }
      if (put || !usage.shouldAsk()) return;
      put = true;
      usage.asked();
      show(true);
    },
  };
}
