/**
 * The lights a scene declares, read out of the buffer.
 *
 * `const wash = fixture(1, 'rgb')` binds a name to a thing with its own
 * channels and its own verbs, and the editor is told none of it: eval runs in
 * a sandbox and hands back no metadata. So the declaration is read directly,
 * which is enough to say what a name is, what it answers to, and, once the id
 * resolves to a definition, which address each of its channels lands on.
 *
 * Three surfaces share this one scan, so they agree on which constructors
 * declare a light: syntax colouring (which names to paint as fixtures),
 * autocomplete (which names to offer) and hover (what to say about one).
 *
 * Custom ids only resolve once the scene has run, because `defineFixture`
 * registers them at run time. Hovering one before then says to run the scene
 * first.
 */

// Imported from the fixtures module rather than the package index: this file
// wants the fixture metadata and nothing else, and the index also carries the
// DMX engine and the bridge client, which read `window` at import time.
import {
  findFixtureDef,
  fixtureCommands,
  groupCommands,
  stripCommands,
  type ChannelDef,
  type FixtureDef,
} from '@gobo/core/fixtures';

export type LightKind =
  | 'fixture' | 'rgbStrip' | 'rgbwStrip' | 'monoStrip' | 'group' | 'screen';

/** One `const name = constructor(args)` binding found in the document. */
export interface LightDecl {
  name: string;
  kind: LightKind;
  /** Arguments as written, split at top-level commas and trimmed. */
  args: string[];
  /** Document offset of the bound name, so a declaration can be told from a
   *  reference to it. */
  nameFrom: number;
}

/** Constructors that produce something addressable. Order is irrelevant; the
 *  alternation is anchored by the `=` before it either way. */
const CONSTRUCTORS = ['fixture', 'rgbwStrip', 'rgbStrip', 'monoStrip', 'group', 'screen'] as const;

/**
 * Group 1 is the keyword and its spacing, present only so the bound name's
 * offset comes out as `m.index + m[1].length` without a lookbehind. `let` and
 * `var` are allowed in case the user switches style.
 *
 * `rgbwStrip` precedes `rgbStrip` in the alternation because JavaScript
 * alternation is first-match, not longest-match, and the shorter name is a
 * prefix of the longer one only in the other order.
 */
const DECL_RE = new RegExp(
  String.raw`\b((?:const|let|var)\s+)([A-Za-z_$][\w$]*)\s*=\s*(${CONSTRUCTORS.join('|')})\s*\(`,
  'g',
);

/**
 * Read the argument list starting just inside an open paren.
 *
 * Returns null when the parens never balance, which is the normal state of a
 * call that is still being typed. Quotes and nesting are tracked so a comma
 * inside `{ columns: 12 }` or `'a,b'` does not split an argument.
 */
function readArgs(doc: string, open: number): string[] | null {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = open;
  for (let i = open; i < doc.length; i++) {
    const c = doc[i];
    if (quote !== '') {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '(' || c === '[' || c === '{') { depth++; continue; }
    if (c === ')' && depth === 0) {
      out.push(doc.slice(start, i).trim());
      // `screen()` reads as one empty argument; it has none.
      return out.length === 1 && out[0] === '' ? [] : out;
    }
    if (c === ')' || c === ']' || c === '}') { depth--; continue; }
    if (c === ',' && depth === 0) { out.push(doc.slice(start, i).trim()); start = i + 1; }
  }
  return null;
}

/** Every light declared in the document, in source order. */
export function findLights(doc: string): LightDecl[] {
  const out: LightDecl[] = [];
  DECL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DECL_RE.exec(doc)) !== null) {
    const args = readArgs(doc, m.index + m[0].length);
    if (args === null) continue;
    out.push({
      name: m[2],
      kind: m[3] as LightKind,
      args,
      nameFrom: m.index + m[1].length,
    });
  }
  return out;
}

/** The lights in my rig, which every scene has. See rig.ts. */
let _rigLights: LightDecl[] = [];

export function setRigLights(rig: string): void {
  // Nowhere in the document, so no offset in it is theirs.
  _rigLights = findLights(rig).map((l) => ({ ...l, nameFrom: -1 }));
}

/** Every light a scene can use: my rig's, then its own, which win. */
export function lightsInReach(doc: string): LightDecl[] {
  return [..._rigLights, ...findLights(doc)];
}

/** Just the bound names, for callers that only need to know which identifiers
 *  in the document are lights. */
export function lightNames(doc: string): Set<string> {
  return new Set(lightsInReach(doc).map((d) => d.name));
}

/**
 * The light at the front of a chain of settings: `wash` for
 * `wash.color('red').dim('1 0')`, which hands wash back.
 *
 * Anything that is not such a chain comes back unchanged, and so does one that
 * starts from a name outside `lights`, where a caller gives them. A chase and a
 * pixel grid answer with a handle of their own, so a chain stops there.
 */
export function chainedLight(before: string, lights?: ReadonlySet<string>): string {
  let at = before.length;
  for (;;) {
    const text = before.slice(0, at).trimEnd();
    const open = text.endsWith(')') ? openingParen(text) : -1;
    const call = open === -1 ? null : /\??\.\s*([A-Za-z_$][\w$]*)\s*$/.exec(text.slice(0, open));
    if (call === null || /^(chase|pixelGrid|slots|channels)$/.test(call[1])) break;
    at = call.index;
  }
  if (at === before.length) return before;
  const front = before.slice(0, at).trimEnd();
  const name = /(?:^|[^\w$.])([A-Za-z_$][\w$]*)(?:\.pixels)?$/.exec(front)?.[1];
  if (name !== undefined && (lights === undefined || lights.has(name))) return front;
  return CALL_RE.test(front) ? front : before;
}

/** A light made on the spot, at the end of the text: fixture(1, 'rgb'). */
const CALL_RE = new RegExp(String.raw`(?:^|[^\w$.])(?:${CONSTRUCTORS.join('|')})\s*\([^()]*\)$`);

/**
 * Where the bracket that closes `text` was opened, or -1. A bracket inside
 * quotes is text, and quotes are met here from their far end.
 */
function openingParen(text: string): number {
  let depth = 0;
  let quote = '';
  for (let i = text.length - 1; i >= 0; i--) {
    const c = text[i];
    if (quote !== '') {
      if (c === quote && text[i - 1] !== '\\') quote = '';
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === ')') depth++;
    else if (c === '(' && --depth === 0) return i;
  }
  return -1;
}

/** Find the declaration that bound a name, or undefined. A name bound twice
 *  resolves to the last one, matching what the running scene would hold. */
export function findLight(doc: string, name: string): LightDecl | undefined {
  let found: LightDecl | undefined;
  for (const d of lightsInReach(doc)) if (d.name === name) found = d;
  return found;
}

/** The pixels behind one strip channel, for the row that stands for it. */
export interface StripRow {
  pixels: number;
  layout: 'rgb' | 'rgbw' | 'mono';
  /** Pixels per row, when the definition declares a grid. */
  columns?: number;
}

/**
 * One line of a fixture's channel map.
 *
 * A scalar channel covers one channel. A strip covers the whole span it claims:
 * the 48-pixel wash in the library is 144 of them, and a line each would bury
 * the two channels either side. One row is also how a person thinks about a
 * strip, as a block of addresses with a shape.
 */
export interface ChannelRow {
  name: string;
  type: ChannelDef['type'];
  /** 0-based offset from the fixture's start channel, as the definition gives it. */
  offset: number;
  /** Channels covered: 1 for a scalar, pixelCount * channelsPerPixel for a strip. */
  span: number;
  /** Absolute 1-based address of the first channel covered, or null when the
   *  patch address is an expression and cannot be read from the text. */
  address: number | null;
  /** Set only on a strip channel. */
  strip?: StripRow;
}

/** What to show for a declared light. */
export interface LightInfo {
  /** The call that made it, normalised. */
  signature: string;
  /** One line: what it is and how many channels it holds. */
  summary: string;
  /**
   * Which channel sits where, in address order. Only a fixture has one: a
   * strip declares its whole layout in the call that made it, so a map of it
   * would repeat the summary word for word.
   *
   * Empty when the fixture id is not loaded, for the same reason `commands` is.
   */
  channels: ChannelRow[];
  /** What it answers to. Empty when the fixture id is not loaded. */
  commands: string[];
  /** Set when something could not be resolved, explaining what to do. */
  note?: string;
}

/** Strip surrounding quotes from a literal, or return null for anything that
 *  is not a plain string literal (a variable, a template with a hole). */
function unquote(arg: string | undefined): string | null {
  if (arg === undefined) return null;
  const m = /^(['"`])(.*)\1$/.exec(arg.trim());
  return m ? m[2] : null;
}

/** Read an integer literal argument, or null if it is an expression. */
function intArg(arg: string | undefined): number | null {
  if (arg === undefined) return null;
  const n = Number(arg.trim());
  return Number.isInteger(n) ? n : null;
}

/** Pull `columns: 12` out of an options object written inline. */
function columnsOf(args: string[]): number | null {
  for (const a of args) {
    const m = /\bcolumns\s*:\s*(\d+)/.exec(a);
    if (m) return Number(m[1]);
  }
  return null;
}

/** `12 channels from 1 to 12`, or the vaguer form when the address is an
 *  expression rather than a literal. */
function channelSpan(start: number | null, count: number): string {
  const channels = `${count} channel${count === 1 ? '' : 's'}`;
  if (start === null) return channels;
  return count === 1 ? `channel ${start}` : `${channels} · ${start} to ${start + count - 1}`;
}

/** Grid suffix for a strip that declared its columns. */
function gridNote(cols: number | null, pixels: number | null): string {
  if (cols === null || pixels === null) return '';
  return ` · ${cols} across, ${Math.ceil(pixels / cols)} down`;
}

/** How many channels one pixel of a strip claims. Same mapping the fixture
 *  module applies, including its default: a layout left out is rgb. */
function channelsPerPixel(layout: StripRow['layout']): number {
  return layout === 'rgbw' ? 4 : layout === 'mono' ? 1 : 3;
}

/**
 * The channel map of a fixture definition, in address order.
 *
 * `start` is the patched address, or null when it was written as an expression;
 * the rows then carry their offsets and no absolute addresses, because the
 * layout is still readable even when the address it lands on is not.
 */
function channelMap(def: FixtureDef, start: number | null): ChannelRow[] {
  const rows = def.channels.map((ch): ChannelRow => {
    const address = start === null ? null : start + ch.offset;
    if (ch.type !== 'strip') {
      return { name: ch.name, type: ch.type, offset: ch.offset, span: 1, address };
    }
    const layout = ch.pixelLayout ?? 'rgb';
    const pixels = ch.pixelCount ?? 0;
    return {
      name: ch.name,
      type: ch.type,
      offset: ch.offset,
      span: pixels * channelsPerPixel(layout),
      address,
      strip: { pixels, layout, columns: ch.columns },
    };
  });
  // A definition may list its channels in any order, and a hand-written one
  // often does. The map is meant to read like the patch sheet, so it is sorted
  // rather than trusted.
  return rows.sort((a, b) => a.offset - b.offset);
}

/**
 * Rows printed before the map is cut short.
 *
 * A tooltip taller than the window is unreadable and cannot be scrolled back
 * into view. Strips already collapse to a row each, so the cut only bites on a
 * fixture with dozens of scalar channels, where the library panel is the place
 * to read the whole thing anyway. Sixteen clears every fixture that ships, the
 * 14-channel moving head included.
 */
const MAX_CHANNEL_ROWS = 16;

/** The address column: one channel, or the span a strip claims. */
function rowAddress(row: ChannelRow): string {
  // With no address in the text the position within the fixture is still
  // known, and is marked so it cannot be mistaken for a DMX address.
  const mark = row.address === null ? '+' : '';
  const first = row.address ?? row.offset + 1;
  return row.span > 1 ? `${mark}${first}-${first + row.span - 1}` : `${mark}${first}`;
}

/** The type column, carrying what a strip holds. */
function rowDetail(row: ChannelRow): string {
  if (row.strip === undefined) return row.type;
  const { pixels, layout, columns } = row.strip;
  const cells = layout === 'mono' ? 'cells' : 'pixels';
  return `${row.type} · ${pixels} ${layout} ${cells}${gridNote(columns ?? null, pixels)}`;
}

/**
 * The channel map as lines for a monospaced block, columns padded to align.
 *
 * Kept here rather than in the tooltip because the alignment depends on the
 * whole map, and because this way it can be tested without a browser.
 */
export function formatChannelMap(rows: ChannelRow[]): string[] {
  if (rows.length === 0) return [];
  const shown = rows.slice(0, MAX_CHANNEL_ROWS);
  const addresses = shown.map(rowAddress);
  const addrWidth = Math.max(...addresses.map((a) => a.length));
  const nameWidth = Math.max(...shown.map((r) => r.name.length));
  const lines = shown.map(
    (r, i) => `${addresses[i].padStart(addrWidth)}  ${r.name.padEnd(nameWidth)}  ${rowDetail(r)}`,
  );
  const hidden = rows.length - shown.length;
  if (hidden > 0) {
    lines.push(`${' '.repeat(addrWidth)}  … ${hidden} more channel${hidden === 1 ? '' : 's'}`);
  }
  return lines;
}

function describeFixture(decl: LightDecl): LightInfo {
  const start = intArg(decl.args[0]);
  const id = unquote(decl.args[1]);
  const universe = intArg(decl.args[2]);
  const shown = decl.args.slice(0, 3).join(', ');
  const signature = `fixture(${shown})`;

  if (id === null) {
    return {
      signature,
      summary: 'A patched fixture.',
      channels: [],
      commands: [],
      note: 'The fixture id is not a plain string here, so its channels cannot be read from the text.',
    };
  }
  const def: FixtureDef | undefined = findFixtureDef(id);
  if (!def) {
    return {
      signature,
      summary: `Fixture "${id}".`,
      channels: [],
      commands: [],
      note: `No fixture is loaded under that id. If it comes from defineFixture, run the scene once; otherwise check the fixtures tab of the panel for the id.`,
    };
  }
  const uni = universe !== null && universe !== 0 ? ` · universe ${universe}` : '';
  return {
    signature,
    summary: `${def.name} · ${channelSpan(start, def.channelCount)}${uni}`,
    channels: channelMap(def, start),
    commands: fixtureCommands(def),
  };
}

function describeStrip(decl: LightDecl, layout: 'rgb' | 'rgbw' | 'mono'): LightInfo {
  const start = intArg(decl.args[0]);
  const pixels = intArg(decl.args[1]);
  const stride = channelsPerPixel(layout);
  const cols = columnsOf(decl.args.slice(2));
  const per = layout === 'mono' ? '1 channel each' : `${stride} channels each`;
  const cells = layout === 'mono' ? 'cells' : 'pixels';
  const kind = layout === 'mono' ? 'A single-channel' : `An ${layout.toUpperCase()}`;
  const summary = pixels === null
    ? `${kind} strip.`
    : `${pixels} ${cells} · ${per} · ${channelSpan(start, pixels * stride)}${gridNote(cols, pixels)}`;
  return {
    signature: `${decl.kind}(${decl.args.join(', ')})`,
    summary,
    channels: [],
    commands: stripCommands(layout),
  };
}

function describeScreen(decl: LightDecl): LightInfo {
  const pixels = intArg(decl.args[0]) ?? (decl.args.length === 0 ? 1 : null);
  const cols = columnsOf(decl.args);
  const summary = pixels === null
    ? 'A light made of screen.'
    : pixels === 1
      ? 'One colour wash, drawn on screen. No DMX address.'
      : `${pixels} cells drawn on screen${gridNote(cols, pixels)}. No DMX address.`;
  return {
    signature: `screen(${decl.args.join(', ')})`,
    summary,
    channels: [],
    commands: stripCommands('rgb'),
  };
}

/**
 * The definitions of the fixtures in a group, as far as the text says: members
 * named by a declaration in `lights`, groups inside groups, and a fixture()
 * written straight into the call.
 */
function memberDefs(decl: LightDecl, lights: readonly LightDecl[], seen = new Set<LightDecl>()): FixtureDef[] {
  if (seen.has(decl)) return [];
  seen.add(decl);
  return decl.args.flatMap((arg) => {
    const inline = /^fixture\(\s*\d+\s*,\s*(['"])([\w-]+)\1/.exec(arg);
    // The last binding of a name is the one the running scene holds.
    const member = lights.filter((d) => d.name === arg).pop();
    if (member?.kind === 'group') return memberDefs(member, lights, seen);
    const id = inline?.[2] ?? (member?.kind === 'fixture' ? unquote(member.args[1]) : null);
    const def = id === null ? undefined : findFixtureDef(id);
    return def === undefined ? [] : [def];
  });
}

function describeGroup(decl: LightDecl, lights: readonly LightDecl[]): LightInfo {
  const n = decl.args.length;
  return {
    signature: `group(${decl.args.join(', ')})`,
    summary: n === 0
      ? 'A group.'
      : `${n} member${n === 1 ? '' : 's'} under one name. Roles a member does not have are skipped.`,
    // A group's channels are its members', each with a map of its own, and the
    // members are names here rather than declarations.
    channels: [],
    commands: groupCommands(memberDefs(decl, lights)),
  };
}

/**
 * Describe a declared light: the call that made it, what it holds, and what
 * it responds to.
 *
 * @param lights  the document's other lights, which is where a group's members
 *                are declared
 */
export function describeLight(decl: LightDecl, lights: readonly LightDecl[] = []): LightInfo {
  switch (decl.kind) {
    case 'fixture':   return describeFixture(decl);
    case 'rgbStrip':  return describeStrip(decl, 'rgb');
    case 'rgbwStrip': return describeStrip(decl, 'rgbw');
    case 'monoStrip': return describeStrip(decl, 'mono');
    case 'screen':    return describeScreen(decl);
    case 'group':     return describeGroup(decl, lights);
  }
}

/**
 * The names a scene gave its lights, keyed by where each is patched
 * (`universe:startChannel`), for labelling the sim.
 *
 * The sim is handed addresses, not names. Without this, a rig of four pars
 * reads "dim-rgbw" four times over while the code says wash, key and back.
 * The address has to be a plain number, or a name given one by a const at the
 * top of the scene, `const U1 = 1`. A light a counting loop pushes onto a list
 * is named as the code names it, `pars[3]`. When two declarations share an
 * address, neither name is used.
 */
export function lightNamesByAddress(doc: string): Map<string, string> {
  const out = new Map<string, string>();
  const clashed = new Set<string>();
  const numbers = new Map(
    [...doc.matchAll(/^const[ \t]+([\w$]+)[ \t]*=[ \t]*(\d+)[ \t]*;?[ \t]*(?:\/\/.*)?$/gm)]
      .map((m) => [m[1], Number(m[2])]),
  );
  const read = (arg = ''): number | null => (/^\d+$/.test(arg) ? Number(arg) : numbers.get(arg) ?? null);
  for (const d of findLights(doc)) {
    if (d.kind === 'group' || d.kind === 'screen') continue;
    const start = read(d.args[0]);
    const universe = d.args[2] === undefined ? 0 : read(d.args[2]);
    if (start === null || universe === null) continue;
    const key = `${universe}:${start}`;
    if (out.has(key)) clashed.add(key);
    out.set(key, d.name);
  }
  for (const [key, name] of loopLights(doc, numbers)) {
    if (out.has(key)) clashed.add(key);
    out.set(key, name);
  }
  for (const key of clashed) out.delete(key);
  return out;
}

/**
 * The lights of `for (let i = 0; i < 16; i++) pars.push(fixture(1 + i * 7, …))`,
 * as [address key, name]. The count, the address and the universe can be numbers,
 * names in `numbers`, and sums and products of them; anything else is left out.
 */
function loopLights(doc: string, numbers: Map<string, number>): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const loop = /^[ \t]*for[ \t]*\([ \t]*let[ \t]+([\w$]+)[ \t]*=[ \t]*0[ \t]*;[ \t]*\1[ \t]*<[ \t]*([\w$]+)[ \t]*;[ \t]*\1\+\+[ \t]*\)\s*\{?\s*([\w$]+)\.push\(\s*(?:fixture|rgbStrip|rgbwStrip|monoStrip)\(/gm;
  for (const m of doc.matchAll(loop)) {
    const [, counter, count, list] = m;
    const args = readArgs(doc, m.index + m[0].length);
    const lights = total(count, numbers);
    if (args === null || lights === null) continue;
    // A universe holds 512 one-channel lights at most, so nothing real is cut.
    for (let i = 0; i < Math.min(lights, 512); i++) {
      const values = new Map([...numbers, [counter, i]]);
      const start = total(args[0] ?? '', values);
      const universe = args[2] === undefined ? 0 : total(args[2], values);
      if (start !== null && universe !== null) out.push([`${universe}:${start}`, `${list}[${i}]`]);
    }
  }
  return out;
}

/** `1 + i * 7` worked out, or null when it is more than sums and products. */
function total(expr: string, values: Map<string, number>): number | null {
  let sum = 0;
  for (const term of expr.split('+')) {
    let product = 1;
    for (const factor of term.split('*')) {
      const f = factor.trim();
      const v = /^\d+$/.test(f) ? Number(f) : values.get(f);
      if (v === undefined) return null;
      product *= v;
    }
    sum += product;
  }
  return sum;
}
