/**
 * The box on the fixtures tab where my rig is written.
 *
 * Code, like everything else here, and the same lines a scene has, so there is
 * nothing new to learn and either can be pasted into the other. It is kept as
 * it is typed and used from the next run. Nothing in it runs from here.
 */

import { rigProblem } from '@gobo/core';

import { findLights } from './declared-lights.js';
import { PANEL_OPEN_EVENT } from './panel.js';
import { getRig, lightsOf, setRig } from './rig.js';

const PLACEHOLDER = "const wash = fixture(1, 'dim-rgb')\nconst head = fixture(20, 'moving-head-basic')";
const SAVE_DELAY_MS = 400;

export interface RigBox {
  /** Show the rig again, after another tab changed it. */
  refresh(): void;
}

export function mountRigBox(opts: {
  /** The page it goes at the top of. */
  bodyEl: HTMLElement;
  /** The scene in the editor. */
  getScene: () => string;
}): RigBox {
  const box = document.createElement('section');
  box.className = 'rig-box';
  box.innerHTML = `
    <h3 class="lib-heading">my rig</h3>
    <p class="lib-note">Patch your lights here once and every scene can use them by name. It takes the same lines a scene does. A scene that patches its own lights still gets the address it asks for.</p>
    <textarea class="rig-code" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="my rig"></textarea>
    <p class="rig-state" role="status"></p>
    <button type="button" class="lib-action" data-rig-take>copy the lights from this scene</button>`;
  opts.bodyEl.prepend(box);
  const codeEl = box.querySelector('textarea')!;
  const stateEl = box.querySelector<HTMLElement>('.rig-state')!;
  codeEl.placeholder = PLACEHOLDER;

  function describe(note = ''): void {
    const text = codeEl.value;
    const problem = text.trim() === '' ? null : rigProblem(text);
    const lights = findLights(text).filter((l) => l.kind !== 'group').length;
    stateEl.classList.toggle('error', problem !== null);
    stateEl.textContent = problem
      ?? (note || (lights === 0 ? '' : `${lights} ${lights === 1 ? 'light' : 'lights'}, in every scene from its next run`));
    codeEl.rows = Math.min(16, Math.max(3, text.split('\n').length + 1));
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  function save(note = ''): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const kept = codeEl.value === getRig() || setRig(codeEl.value);
    describe(kept ? note : 'this browser will not store it, so it lasts until the page closes');
  }

  codeEl.addEventListener('input', () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY_MS);
  });
  codeEl.addEventListener('change', () => save());
  window.addEventListener('pagehide', () => { if (timer !== null) save(); });

  box.querySelector('[data-rig-take]')!.addEventListener('click', () => {
    const lines = lightsOf(opts.getScene(), codeEl.value);
    if (lines.length === 0) {
      describe('nothing new to copy: this scene patches no lights that are not here already');
      return;
    }
    const before = codeEl.value.trimEnd();
    codeEl.value = `${before === '' ? '' : `${before}\n`}${lines.join('\n')}\n`;
    save(`copied ${lines.length} ${lines.length === 1 ? 'line' : 'lines'} · the scene keeps its own`);
  });

  function refresh(): void {
    if (timer !== null) return;                   // being typed in
    codeEl.value = getRig();
    describe();
  }
  opts.bodyEl.addEventListener(PANEL_OPEN_EVENT, refresh);
  refresh();
  return { refresh };
}
