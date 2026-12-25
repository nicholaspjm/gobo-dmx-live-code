/**
 * When the editor's text is written to the browser.
 *
 * Every tab of gobo shares one saved scene, so a tab may only write when it
 * has something of its own to write: a tab opened this morning and never
 * touched must not put its old text over this afternoon's work just because
 * it was the last one closed. It also has to notice when a write fails, since
 * a scene that is quietly not being saved looks the same as one that is.
 *
 * No DOM and no storage in here, so the rules can be tested; main.ts supplies
 * both.
 */

/** How long after the last keystroke an edit is saved. Writes take
 *  microseconds; this avoids one per keystroke of a long paste. */
export const SAVE_DELAY_MS = 500;

export interface BufferSaverOptions {
  /** Store the text. False when the browser refused. */
  write: (code: string) => boolean;
  /** The editor's text now. */
  read: () => string;
  /** Saving has just started failing. Called once until a save works again. */
  onFailing: () => void;
}

export class BufferSaver {
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Whether this tab holds edits it has not stored. */
  private unsaved = false;
  private failing = false;
  /** Whether another tab's save has been reported since this tab's last one. */
  private overtaken = false;

  constructor(private readonly opts: BufferSaverOptions) {}

  /** An edit was made. `autosave` off leaves it for saveEdits(). */
  edited(autosave: boolean): void {
    this.unsaved = true;
    this.cancel();
    if (!autosave) return;
    this.timer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  /** Store the text now. */
  save(): void {
    this.cancel();
    if (this.opts.write(this.opts.read())) {
      this.unsaved = false;
      this.failing = false;
      this.overtaken = false;
      return;
    }
    if (this.failing) return;
    this.failing = true;
    this.opts.onFailing();
  }

  /**
   * Store this tab's edits if it has any waiting. For a run and for the page
   * going away, where a tab with none must leave another tab's work alone.
   */
  saveEdits(): void {
    if (this.unsaved) this.save();
  }

  /** Drop a save that is waiting, because the text it was for is being replaced. */
  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * Another tab stored a scene. True when that is worth saying: its text
   * differs from this tab's, and it has not been said since this tab last
   * saved. The other tab saves twice a second while somebody types in it.
   */
  otherTabSaved(code: string): boolean {
    if (code === this.opts.read() || this.overtaken) return false;
    this.overtaken = true;
    return true;
  }
}
