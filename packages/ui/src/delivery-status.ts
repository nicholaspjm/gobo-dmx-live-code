/**
 * What a connection change may write on the status bar.
 *
 * The bar is one line and it is where a scene's errors are read. The
 * connector reports "still not there" on every failed retry, every few
 * seconds, so writing the bar on each report would wipe an error before
 * anyone had read it. A report is written only when delivery has changed
 * since the bar last said, and never over an error about something else. The
 * connection light shows the state either way.
 */

export interface Bar {
  kind: '' | 'ok' | 'error';
  msg: string;
}

export class DeliveryStatus {
  private said: string | null = null;

  /** The bar now says `message` about the output. */
  wrote(message: string): void {
    this.said = message;
  }

  /** Whether the bar's text is this module's, so it may be replaced. */
  owns(bar: Bar): boolean {
    return bar.msg === this.said;
  }

  /** Whether to write `message` over what the bar says now. */
  shouldWrite(message: string, bar: Bar): boolean {
    if (message === this.said) return false;
    return bar.kind !== 'error' || this.owns(bar);
  }
}
