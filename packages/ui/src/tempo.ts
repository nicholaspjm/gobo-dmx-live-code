/** Reading, showing and tapping a tempo. The clock itself is in core. */

/** The tempo typed into the BPM field, or null when it is not one to set. */
export function readBpm(text: string): number | null {
  const found = /^\s*(\d+(?:[.,]\d+)?)/.exec(text);
  if (!found) return null;
  const bpm = Number(found[1].replace(',', '.'));
  return bpm >= 1 && bpm <= 400 ? bpm : null;
}

/** At most two decimals: setcpm(133 / 4) is 133, setcps(0.51234) is 122.96. */
export function showBpm(bpm: number): string {
  return String(Math.round(bpm * 100) / 100);
}

/**
 * The tempo of a run of taps, from their times in ms, or null if there is none.
 *
 * First tap to last, divided by the beats between them, so one late finger
 * moves the answer very little. The typical gap is used only to count beats: a
 * gap twice as long is a tap that was missed and counts as two.
 *
 * To the nearest half. Eight taps by hand are good to about half a BPM, so
 * finer digits would be noise that puts a 128 track at 127.8.
 */
export function tappedBpm(times: readonly number[]): number | null {
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  if (gaps.length === 0) return null;
  const typical = [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)];
  if (typical <= 0) return null;
  const beats = gaps.reduce((sum, gap) => sum + Math.round(gap / typical), 0);
  const bpm = Math.round((beats * 60000 / (times[times.length - 1] - times[0])) * 2) / 2;
  return bpm >= 1 && bpm <= 400 ? bpm : null;
}
