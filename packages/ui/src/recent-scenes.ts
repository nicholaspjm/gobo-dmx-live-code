/**
 * The last scenes that were in the editor, kept in this browser.
 *
 * The editor holds one scene and saves one scene, so opening another used to
 * mean losing it or stopping to save a file first. Now the one that was there
 * is put here on its way out, and when it runs.
 *
 * Nobody names or files anything. An entry is one scene however often it is
 * changed, and the oldest go when there are too many. A file is still the copy
 * to keep: a cleared browser loses these.
 *
 * No DOM in here, and the storage is handed in, so the rules can be tested.
 */

import { sceneTitle } from './scene-file.js';

export const RECENT_KEY = 'gobo-recent-v1';

/** How many are kept, and how much text in all. The browser gives a site about
 *  five million characters, and the scene in the editor needs its share. */
const MOST = 40;
const MOST_TEXT = 1_500_000;

/** Running the same scene again is news only this often. */
const TOUCH_MS = 60_000;

export interface RecentScene {
  id: string;
  code: string;
  /** When it was last run or changed. */
  at: number;
}

export interface RecentStore {
  read(): string | null;
  /** False when the browser refused. */
  write(value: string): boolean;
}

export class RecentScenes {
  /** The entry for the scene in this tab's editor, as this tab last saw it. */
  private here: { id: string; code: string } | null = null;

  constructor(
    private readonly store: RecentStore,
    /** Whether a scene is one gobo ships, which there is no need to keep. */
    private readonly bundled: (code: string) => boolean,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Keep the scene in the editor. False when the browser refused, which leaves
   * its text nowhere but on screen.
   */
  keep(code: string, ran = false): boolean {
    if (code.trim() === '' || this.bundled(code)) return true;
    const scenes = this.load();
    // The same scene as last time, unless another tab has written to it since:
    // then this one's text goes beside it rather than over it.
    let mine = scenes.find((s) => s.id === this.here?.id && s.code === this.here.code)
      ?? scenes.find((s) => s.code === code);
    if (mine?.code === code && !(ran && this.now() - mine.at > TOUCH_MS)) {
      this.here = { id: mine.id, code };
      return true;
    }
    if (mine === undefined) {
      mine = { id: newId(this.now()), code, at: 0 };
      scenes.push(mine);
    }
    mine.code = code;
    mine.at = this.now();
    if (!this.save(scenes)) return false;
    this.here = { id: mine.id, code };
    return true;
  }

  /** Another scene is in the editor: an entry of its own, if it has one. */
  landed(code: string): void {
    const own = this.load().find((s) => s.code === code);
    this.here = own ? { id: own.id, code } : null;
  }

  /** Newest first, without the one in the editor. */
  list(): RecentScene[] {
    return this.load().filter((s) => s.id !== this.here?.id).sort((a, b) => b.at - a.at);
  }

  get(id: string): RecentScene | undefined {
    return this.load().find((s) => s.id === id);
  }

  /** Take one out, and hand it back so that it can be put back. */
  remove(id: string): RecentScene | undefined {
    const gone = this.get(id);
    this.save(this.load().filter((s) => s.id !== id));
    return gone;
  }

  restore(scene: RecentScene): void {
    this.save([...this.load().filter((s) => s.id !== scene.id), scene]);
  }

  /** Write the newest that fit, giving up more of the old ones if the browser
   *  has no room. The newest must go in, or nothing was kept. */
  private save(scenes: RecentScene[]): boolean {
    const newest = [...scenes].sort((a, b) => b.at - a.at).slice(0, MOST);
    let text = newest.reduce((sum, s) => sum + s.code.length, 0);
    while (newest.length > 1 && text > MOST_TEXT) text -= newest.pop()!.code.length;
    for (;;) {
      if (this.store.write(JSON.stringify(newest))) return true;
      if (newest.length <= 1) return false;
      newest.length = Math.ceil(newest.length / 2);
    }
  }

  /** What is stored, leaving out anything that does not read as a scene. */
  private load(): RecentScene[] {
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.store.read() ?? '[]');
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    return (parsed as Array<Partial<RecentScene> | null>).filter((s): s is RecentScene =>
      typeof s?.id === 'string' && typeof s.code === 'string' && typeof s.at === 'number');
  }
}

function newId(now: number): string {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** What a scene is listed as: its title, or the first thing written in it. */
export function recentName(code: string): string {
  const title = sceneTitle(code);
  if (title !== '') return title;
  for (const line of code.split('\n')) {
    const text = line.replace(/^[\s/*]+|[\s/*]+$/g, '');
    if (/[\p{L}\p{N}]/u.test(text)) return text.length > 60 ? `${text.slice(0, 59).trimEnd()}…` : text;
  }
  return 'untitled';
}

/** How long ago, in as few words as say it. */
export function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days < 14) return days === 1 ? 'yesterday' : `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
