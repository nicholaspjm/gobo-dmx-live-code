/**
 * What happens to the lights when another scene is put in the editor.
 *
 * In Strudel, opening another pattern never stops the one that is playing.
 * Either the new one starts at once, or the old one plays on while you read or
 * write the new one, and a setting says which. gobo has both, and stopping
 * first as a third for anyone who wants the rig quiet between scenes.
 *
 * Leaving the old scene running is the default. Nothing starts moving or
 * flashing that nobody asked for, and the stage does not go dark because
 * somebody opened a file.
 *
 * No DOM in here, so the rules can be tested; main.ts carries them out.
 */

/** The setting: `keep` the last scene running, `run` the new one, or `stop`. */
export type OnLoad = 'keep' | 'run' | 'stop';

/** Where the scene comes from: a bundled example picked in the docs, a file, a
 *  link of either kind, the recent scenes list, or blank. */
export type SceneSource = 'example' | 'file' | 'link' | 'recent' | 'new';

/** What the rig is doing while the scene lands. `holding` is stopped with a
 *  look still up, which "freeze last frame" leaves behind. */
export type RigNow = 'running' | 'holding' | 'dark';

export interface LoadPlan {
  /** Stop the rig as the scene lands. */
  stop: boolean;
  /** Run the new scene without waiting to be asked. */
  run: boolean;
}

/**
 * Only a bundled example picked here ever runs by itself. A link or a file can
 * hold anybody's code and code is not sandboxed (SECURITY.md), so it waits to
 * be read and run whatever the setting says. So does a link to a bundled
 * scene: whoever sent it does not get to choose when the lights change. A
 * recent scene may have come in through either.
 * Running a blank scene would only put them out.
 */
export function planLoad(opts: { onLoad: OnLoad; source: SceneSource; running: boolean }): LoadPlan {
  const { onLoad, source, running } = opts;
  return {
    stop: onLoad === 'stop' && running,
    run: onLoad === 'run' && source === 'example',
  };
}

/** What becomes of the running scene, for the question asked before replacing one. */
export function fateOfRunning(plan: LoadPlan): string {
  if (plan.run) return 'The new scene takes over the lights straight away.';
  if (plan.stop) return 'What is running now stops.';
  return 'What is running now carries on until you run the new scene.';
}

/**
 * The status line for a scene that has just landed and has not run.
 *
 * `what` says what landed. Whatever light is up belongs to the last scene,
 * which is not on screen to explain it, so the line does.
 */
export function landedLine(what: string, keys: string, rig: RigNow): string {
  if (rig === 'running') return `${what} · ${keys} swaps it in, the last scene runs until then`;
  if (rig === 'holding') return `${what} · ${keys} to run, the rig holds its last look until then`;
  return `${what} · ${keys} to run`;
}
