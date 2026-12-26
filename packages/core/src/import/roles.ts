/**
 * What a channel does, read from what its maker calls it.
 *
 * For the formats that leave it to the label. The order matters: "pan/tilt
 * speed" is a speed before it is a pan, and "gobo rotation" is not the wheel.
 */

const COLOUR_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/\bwarm(?:[ -]?white)?\b|\bww\b/, 'warmWhite'],
  [/\b(?:cold|cool)(?:[ -]?white)?\b|\bcw\b/, 'coldWhite'],
  [/\bred\b/, 'red'], [/\bgreen\b/, 'green'], [/\bblue\b/, 'blue'],
  [/\bwhite\b/, 'white'], [/\bamber\b/, 'amber'],
  [/\buv\b|\bultra[ -]?violet\b|\bblack ?light\b/, 'uv'],
  [/\blime\b/, 'lime'], [/\bcyan\b/, 'cyan'], [/\bmagenta\b/, 'magenta'],
  [/\byellow\b/, 'yellow'], [/\bindigo\b/, 'indigo'], [/\bmint\b/, 'mint'],
];

/** The colour a level channel is named after, when it is named after one. */
export function colourIn(label: string): string | undefined {
  const s = label.toLowerCase();
  const hits = COLOUR_WORDS.filter(([re]) => re.test(s)).map(([, name]) => name);
  // Warm white and cold white both say white as well.
  const [first, second] = hits;
  if (second === undefined || first === 'warmWhite' || first === 'coldWhite') return first;
  return undefined;
}

/** What a label says on its own, for a channel that is not a plain level. */
export function roleIn(label: string): string | undefined {
  const s = label.toLowerCase().replace(/[_-]+/g, ' ');
  const moves = /\b(?:rot\w*|spin\w*|index\w*|speed|shake\w*|time|macros?|programs?|auto\w*|fade|curve|mode|reset|function\w*)\b/;
  if (/strobe|shutter/.test(s) && !/\b(?:macros?|programs?|auto\w*|duration|curve|mode|colou?rs?)\b/.test(s)) {
    return /strobe/.test(s) ? 'strobe' : 'shutter';
  }
  if (/\b(?:pan|tilt|p ?\/ ?t|movement|motor|vector|head)\b/.test(s) && /speed|time|velocity/.test(s)
    && !/macros?|program|effect|pattern|shape|auto|rot/.test(s)) return 'speed';
  if (moves.test(s)) return undefined;
  if (/\bpan\b/.test(s) && !/tilt/.test(s)) return 'pan';
  if (/\btilt\b/.test(s) && !/\bpan\b/.test(s)) return 'tilt';
  if (/\bzoom\b/.test(s)) return 'zoom';
  if (/\bfocus\b/.test(s)) return 'focus';
  if (/\biris\b/.test(s)) return 'iris';
  if (/\bfrost\b|\bdiffus/.test(s)) return 'frost';
  if (/\bprism\b/.test(s)) return 'prism';
  if (/\bgobos?\b/.test(s)) return 'gobo';
  if (/\bcto\b|\bctc\b|\bctb\b|colou?r temp/.test(s)) return 'cto';
  if (/\b(?:fog|smoke|haze|hazer)\b/.test(s)) return 'fog';
  if (/\bfan\b/.test(s)) return 'fan';
  return undefined;
}

/** Whether a label is the low byte of another channel. */
export function isFine(label: string): boolean {
  return /\bfine\b|\blsb\b|\b16[ -]?bits?\b/i.test(label);
}

/** Whether a channel does nothing at all. */
export function isUnused(label: string): boolean {
  return /^(?:no function|not? used|unused|reserved|empty|none|nothing|n\/?a|dummy|blank|-+)\s*\d*$/i.test(label.trim());
}

const SHUT = /\b(?:clos\w*|black ?out|dark|light off|leds? off|shutter off)\b/i;
/** Off on a shutter could mean the light or only its strobe, so it counts as
 *  shut where the file has an open range as well. Opening it is right for both. */
const OFF = /^\s*off\s*$/i;
/** The whole name, because "special, full on" is a program. */
const FULL = /^\s*(?:full|on|fully? (?:on|open|brightness)|max(?:imum)? (?:brightness|intensity))\s*$/i;
const CLEAR = /\bopen\b|\bshutter on\b|\bleds? on\b|\blight on\b|\bno strobe\b|\balways on\b/i;

/**
 * The value that opens a shutter that 0 shuts. Only when the file says both:
 * that 0 is shut, and where it is open.
 */
export function openValue(ranges: ReadonlyArray<{ name: string; from: number; to: number; shut?: boolean; open?: boolean }>): number | undefined {
  const first = ranges.find((r) => r.from <= 0 && r.to >= 0);
  if (first === undefined) return undefined;
  const shut = first.shut === true
    || (first.open !== true && (OFF.test(first.name) || SHUT.test(first.name)) && !CLEAR.test(first.name));
  if (!shut) return undefined;
  const others = ranges.filter((r) => r !== first && r.shut !== true);
  const clear = others.find((r) => r.open === true)
    ?? others.find((r) => CLEAR.test(r.name) && !SHUT.test(r.name))
    ?? others.find((r) => FULL.test(r.name));
  return clear === undefined ? undefined : Math.round((clear.from + clear.to) / 2);
}
