/**
 * Colour theme presets.
 *
 * Each theme is a flat map of CSS custom-property values written onto
 * `:root` via `applyTheme()`. The page CSS, the CodeMirror editor styles
 * and the hover tooltip all read these variables, so swapping themes is a
 * single function call with no editor rebuild. Themes share one variable
 * schema, so `var(--accent)` and friends work in user-facing places like
 * the docs panel without theme-specific code paths.
 *
 * The schema is in two halves. The first 14 variables are UI chrome:
 * ground, text, borders, one accent pair. The remaining 30 are the syntax
 * palette, one variable per token class the editor can paint, so the
 * highlighter never has to know which theme is active.
 *
 * Adding a theme: add an entry to THEMES with a label and the 40 colours
 * ThemeBase requires (the other four are derived). The settings panel
 * populates its dropdown from the keys.
 * Every syntax colour should clear 4.5:1 against that theme's own `bg`.
 * The values below sit at 4.87:1 or better so rounding cannot flip a pass
 * into a fail.
 */

import { CVD_HUES, STANDARD_HUES, TRITAN_HUES, WARM_HUES, generateTheme, luminance, monoHues, readable } from './theme-gen.js';

export type ThemeId =
  | 'tungsten'
  | 'moonbox'
  | 'greenroom'
  | 'blacklight'
  | 'bastardAmber'
  | 'blackout'
  | 'glowtape'
  | 'safelight'
  | 'patchbay'
  | 'cyclorama'
  | 'surprisePink'
  | 'worklight'
  | 'followspot'
  | 'monoGrey'
  | 'monoPaper'
  | 'greenPhosphor'
  | 'amberPhosphor'
  | 'cyanotype'
  | 'redNight'
  | 'sepia'
  | 'contrastDark'
  | 'contrastLight'
  | 'colourSafeDark'
  | 'colourSafeLight'
  | 'tritanSafe'
  | 'noBlue'
  | 'lowGlare'
  | 'booth'
  | 'pureBlack'
  | 'projector'
  | 'daylight'
  | 'houseLights'
  | 'haze'
  | 'solarDark'
  | 'solarLight'
  | 'fjord'
  | 'lavenderGel'
  | 'sodium'
  | 'neonSign';

/** The variables each theme must supply. Every addition here means
 *  updating every theme, so a new variable has to name a distinction the
 *  editor draws. */
export interface ThemeVars {
  // ---- UI chrome (14) ----
  bg: string;
  surface: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accent2: string;
  sage: string;       // panel accents; editor strings use synString
  error: string;
  selection: string;
  lineHighlight: string;
  cursor: string;
  /** Background of code-example blocks inside tooltips. Slightly darker
   *  than `surface` on dark themes; slightly lighter on light themes. */
  codeBg: string;
  /** Selection / bracket-match background for the editor. Needs slightly
   *  more contrast than `selection` on dark themes. */
  selectionBg: string;

  // ---- Syntax palette (30) ----
  // Painted by the regex highlighter (packages/ui/src/code-highlight.ts)
  // as .gobo-* classes, except the last five, which are bound to lezer
  // tags in the HighlightStyle.

  /** `.gobo-fixture-decl`: the name being BOUND to a fixture, at its
   *  declaration site only. The brightest, boldest thing on the line. */
  synFixtureDecl: string;
  /** `.gobo-fixture-ref`: every later use of a bound fixture name, i.e.
   *  the receiver of a method chain. Same hue as the declaration, one
   *  clear step dimmer. */
  synFixtureRef: string;
  /** `.gobo-factory`: the calls that create fixtures and fixture types
   *  (fixture, rgbStrip, rgbwStrip, defineFixture, listFixtures). */
  synFactory: string;
  /** `.gobo-output`: output / wire configuration (artnet, sacn, osc,
   *  mock). Changes where light physically goes, so it is the loudest
   *  token in the buffer: bold plus an underline, so it never depends on
   *  hue alone to separate from --syn-clock and --syn-color-red. */
  synOutput: string;
  /** `.gobo-clock`: tempo (setBPM). One call retimes the whole show, so
   *  it shares the warm consequential family with output, a step below. */
  synClock: string;
  /** `.gobo-pattern`: pattern / waveform SOURCES, where movement in a
   *  scene comes from (sine, saw, rand, mini, sequence, stack, …). */
  synPattern: string;
  /** `.gobo-pattern-chain`: pattern TRANSFORMS (.slow .fast .range …
   *  plus `register`). Same hue as the sources at much lower chroma, so a
   *  chain reads as one gesture: bright head, quiet tail. */
  synPatternChain: string;
  /** `.gobo-color`: `.color`, the multi-channel setter that is not any
   *  one hue. The neutral member of the colour-setter family. */
  synColor: string;
  /** `.gobo-color-red`: the `.red` channel setter and the bare `red` colour,
   *  tinted red. */
  synColorRed: string;
  /** `.gobo-color-green`: the `.green` channel setter and the bare `green`
   *  colour, tinted green. */
  synColorGreen: string;
  /** `.gobo-color-blue`: the `.blue` channel setter and the bare `blue`
   *  colour, tinted blue. */
  synColorBlue: string;
  /** `.gobo-color-white`: the `.white` channel setter and the bare `white`
   *  colour. The neutral of the hue-hinted set: near-zero chroma, same
   *  contrast band as the others so no setter outranks another. */
  synColorWhite: string;
  /** `.gobo-color-amber`: the `.amber` channel setter (rgba fixtures) and
   *  the bare `amber` colour, tinted amber. */
  synColorAmber: string;

  // The six predefined colours no fixture has a channel for. They are values
  // and never setters, so unlike the five above these paint a bare name only.
  //
  // Each takes the hue its own r, g, b mix has in COLORS
  // (packages/core/src/colors.ts), at the contrast every setter above shares
  // and at the chroma the four hue-tinted ones average, white being the
  // deliberate neutral of that set. Where sRGB cannot carry that much chroma
  // at that lightness the colour gets what there is, which is why cyan is the
  // quietest of the six. So all eleven read as one family and none shouts
  // over another.
  //
  // A colour name is legible as itself, so the tint confirms rather than
  // identifies. In a palette this crowded it can land near another category's
  // colour, which is a trade the setters already make.

  /** `.gobo-color-orange`: the bare `orange` colour. */
  synColorOrange: string;
  /** `.gobo-color-yellow`: the bare `yellow` colour. Reads olive on the dark
   *  themes: a full yellow is far brighter than the band every syntax colour
   *  is held to, and brightness would read as importance. */
  synColorYellow: string;
  /** `.gobo-color-cyan`: the bare `cyan` colour. */
  synColorCyan: string;
  /** `.gobo-color-purple`: the bare `purple` colour. */
  synColorPurple: string;
  /** `.gobo-color-magenta`: the bare `magenta` colour. */
  synColorMagenta: string;
  /** `.gobo-color-pink`: the bare `pink` colour. */
  synColorPink: string;
  /** `.gobo-intensity`: intensity and shutter (.dim .strobe .full .off),
   *  how much light rather than what colour. The BARE `dim` is the
   *  low-level DMX function and takes --syn-dmx instead. */
  synIntensity: string;
  /** `.gobo-move`: movement, beam and optics (.pan .tilt .zoom .gobo
   *  .prism …). Channels that aim or shape the beam without changing its
   *  colour or level. */
  synMove: string;
  /** `.gobo-pixel`: strip / pixel methods (.pixel .fill .each …) plus the
   *  pixelGrid fill-mode chain. Addressing many emitters at once. */
  synPixel: string;
  /** `.gobo-viz`: editor-only decorations (.viz .flash .glow .wave).
   *  These change nothing on the rig, so they are the only gobo tokens in
   *  italic, at low chroma: they are annotations. */
  synViz: string;
  /** `.gobo-dmx`: low-level DMX (ch, uni, dim, rgb, .set), raw channel
   *  writes that bypass the fixture layer. Low chroma. */
  synDmx: string;
  /** `.gobo-meta`: read-only introspection (.channels .def .universe
   *  .startChannel .channelCount .pixelCount). Reading a fixture never
   *  changes output, so these recede. Italic. */
  synMeta: string;
  /** `.gobo-keyword`: JavaScript keywords. Same hue as --syn-factory at
   *  roughly half the chroma, because `const wash = fixture(…)` is one
   *  gesture: the binding word and the factory belong together. */
  synKeyword: string;
  /** `.gobo-number`: numeric literals, the values you nudge live. Given
   *  their own hue rather than an accent so they stay findable without
   *  competing with the verbs. */
  synNumber: string;
  /** `.gobo-string`: string literals, fixture ids and mini-notation. Hue
   *  adjacent to --syn-pattern. */
  synString: string;
  /** `.gobo-comment`: comments. The lowest-chroma colour in every palette
   *  so it recedes, but still held at >= 4.5:1. Italic. */
  synComment: string;
  /** `.gobo-operator`: operators, punctuation and separators, structure
   *  you read past. */
  synOperator: string;
}

/**
 * The four variables a theme does not state.
 *
 * They are contrast steps rather than colours: a panel lifted off the page, a
 * border, the current line, an inset code block. Every theme answers the same
 * question about each of them, so the answer is given once in derived() and
 * each theme declares only its own ends.
 */
type DerivedVar = 'surface' | 'border' | 'lineHighlight' | 'codeBg';

/** What a theme declares. The rest is worked out from it. */
export type ThemeBase = Omit<ThemeVars, DerivedVar>;

/** Human-readable name + the variable values. */
export interface ThemeDef {
  id: ThemeId;
  label: string;
  vars: ThemeBase;
  /** Where it sits in the settings list. The hand-drawn set is 'gobo'. */
  group?: ThemeGroup;
}

export type ThemeGroup = 'gobo' | 'basics' | 'monochrome' | 'accessible' | 'performance';

/** The groups in the order the settings list shows them, with their headings. */
export const THEME_GROUPS: Array<{ id: ThemeGroup; label: string }> = [
  { id: 'gobo', label: 'gobo' },
  { id: 'basics', label: 'basics' },
  { id: 'monochrome', label: 'monochrome' },
  { id: 'accessible', label: 'accessibility' },
  { id: 'performance', label: 'performance & venue' },
];

export const THEMES: Record<ThemeId, ThemeDef> = {
  // An incandescent tungsten lamp at ~3200K: the warm brown-amber ground
  // theatres measure colour against. Default, and first in the list.
  tungsten: {
    id: 'tungsten',
    label: 'tungsten (default)',
    vars: {
      bg: '#1a1714',
      text: '#e8dfd0',
      textMuted: '#918780',
      accent: '#c4724a',
      accent2: '#b8956a',
      sage: '#7a8c6e',
      error: '#cb6e6e',
      selection: '#2e2a2680',
      cursor: '#c4724a',
      selectionBg: '#3a342e',
      synFixtureDecl: '#c5b520',
      synFixtureRef: '#aea23a',
      synFactory: '#cc76cf',
      synOutput: '#f4844c',
      synClock: '#d88b18',
      synPattern: '#2aa69e',
      synPatternChain: '#56928e',
      synColor: '#b9889c',
      synColorRed: '#cd817f',
      synColorGreen: '#48a95f',
      synColorBlue: '#7c95cf',
      synColorWhite: '#92969c',
      synColorAmber: '#ab9449',
      synColorOrange: '#d18166',
      synColorYellow: '#999a47',
      synColorCyan: '#39a5a4',
      synColorPurple: '#9c8bd4',
      synColorMagenta: '#be82bb',
      synColorPink: '#d07d97',
      synIntensity: '#84a92d',
      synMove: '#9883d1',
      synPixel: '#3d98c0',
      synViz: '#9281a4',
      synDmx: '#778a9c',
      synMeta: '#918679',
      synKeyword: '#ae78b0',
      synNumber: '#6aa451',
      synString: '#4e9e80',
      synComment: '#928474',
      synOperator: '#8f867c',
    },
  },
  // The moonbox: the cold blue-white fixture hung high to fake moonlight
  // over a set.
  moonbox: {
    id: 'moonbox',
    label: 'moonbox',
    vars: {
      bg: '#16181c',
      text: '#d8dde6',
      textMuted: '#7a8190',
      accent: '#6aa9d8',
      accent2: '#94b8d1',
      sage: '#7ab5a6',
      error: '#d65a6a',
      selection: '#2c303880',
      cursor: '#6aa9d8',
      selectionBg: '#2f3640',
      synFixtureDecl: '#dbac4f',
      synFixtureRef: '#bf9b53',
      synFactory: '#ba81ce',
      synOutput: '#f18478',
      synClock: '#e4844c',
      synPattern: '#31a985',
      synPatternChain: '#5a9382',
      synColor: '#b689a5',
      synColorRed: '#ca8290',
      synColorGreen: '#4ea94e',
      synColorBlue: '#6c9bc3',
      synColorWhite: '#91979b',
      synColorAmber: '#b68f62',
      synColorOrange: '#ce8369',
      synColorYellow: '#999a4d',
      synColorCyan: '#39a5a5',
      synColorPurple: '#9c8cd1',
      synColorMagenta: '#bc83b9',
      synColorPink: '#cd7f97',
      synIntensity: '#9ca332',
      synMove: '#8a88cf',
      synPixel: '#3a9da4',
      synViz: '#8c84a3',
      synDmx: '#728c96',
      synMeta: '#7f8995',
      synKeyword: '#a37eb0',
      synNumber: '#7da154',
      synString: '#539e71',
      synComment: '#7c8796',
      synOperator: '#818993',
    },
  },
  // The greenroom: the offstage room performers wait in, traditionally
  // painted green to rest the eye after stage light.
  greenroom: {
    id: 'greenroom',
    label: 'greenroom',
    vars: {
      bg: '#141815',
      text: '#d8e0d2',
      textMuted: '#7a8a7a',
      accent: '#6abe7a',
      accent2: '#a5c490',
      sage: '#b8a868',
      error: '#c46a5a',
      selection: '#28302880',
      cursor: '#6abe7a',
      selectionBg: '#2c382e',
      synFixtureDecl: '#d2b027',
      synFixtureRef: '#b69e41',
      synFactory: '#c37bce',
      synOutput: '#f18463',
      synClock: '#e28528',
      synPattern: '#2ea793',
      synPatternChain: '#589288',
      synColor: '#b788a0',
      synColorRed: '#cb8186',
      synColorGreen: '#4ba858',
      synColorBlue: '#7697c9',
      synColorWhite: '#91969b',
      synColorAmber: '#b19151',
      synColorOrange: '#cf8267',
      synColorYellow: '#989a4a',
      synColorCyan: '#39a4a4',
      synColorPurple: '#9b8bd2',
      synColorMagenta: '#bc82b9',
      synColorPink: '#ce7e96',
      synIntensity: '#8ea630',
      synMove: '#9185cf',
      synPixel: '#3c9ab2',
      synViz: '#8f82a3',
      synDmx: '#748a99',
      synMeta: '#758d79',
      synKeyword: '#a87baf',
      synNumber: '#73a253',
      synString: '#509d79',
      synComment: '#708d75',
      synOperator: '#798c7c',
    },
  },
  // A UV blacklight wash: the violet-into-pink glow of a blacklit stage.
  blacklight: {
    id: 'blacklight',
    label: 'blacklight',
    vars: {
      bg: '#15131c',
      text: '#ddd8e8',
      textMuted: '#88809a',
      accent: '#b07ad8',
      accent2: '#d8a5c0',
      sage: '#7ab5b0',
      error: '#d65a6a',
      selection: '#2a253a80',
      cursor: '#b07ad8',
      selectionBg: '#332a45',
      synFixtureDecl: '#bab51a',
      synFixtureRef: '#a5a133',
      synFactory: '#d070cd',
      synOutput: '#f77f2e',
      synClock: '#cc8e12',
      synPattern: '#25a3a3',
      synPatternChain: '#528f8f',
      synColor: '#b98596',
      synColorRed: '#cd7e76',
      synColorGreen: '#44a661',
      synColorBlue: '#7d91d2',
      synColorWhite: '#90949b',
      synColorAmber: '#a49443',
      synColorOrange: '#d07e62',
      synColorYellow: '#979841',
      synColorCyan: '#38a2a2',
      synColorPurple: '#9a89d4',
      synColorMagenta: '#bd7fba',
      synColorPink: '#cf7a95',
      synIntensity: '#79a829',
      synMove: '#9a7ed2',
      synPixel: '#3e94c6',
      synViz: '#937da3',
      synDmx: '#76879d',
      synMeta: '#8e8199',
      synKeyword: '#b074ae',
      synNumber: '#61a34d',
      synString: '#499b83',
      synComment: '#8d7e9b',
      synOperator: '#8c8295',
    },
  },
  // Rosco Bastard Amber (R02): the pale warm gel that flatters skin and
  // reads as 'no colour at all'.
  bastardAmber: {
    id: 'bastardAmber',
    label: 'bastard amber (light)',
    vars: {
      bg: '#f4eede',
      text: '#2a241c',
      textMuted: '#6a6253',
      accent: '#a85a30',
      accent2: '#8a7048',
      sage: '#5a7050',
      error: '#b04040',
      selection: '#d4c8afa0',
      cursor: '#a85a30',
      selectionBg: '#d4c8af',
      synFixtureDecl: '#605610',
      synFixtureRef: '#6f6525',
      synFactory: '#a13ba8',
      synOutput: '#ae3c0b',
      synClock: '#925a10',
      synPattern: '#1d736a',
      synPatternChain: '#416f6a',
      synColor: '#90556e',
      synColorRed: '#ae4444',
      synColorGreen: '#32743f',
      synColorBlue: '#4065ae',
      synColorWhite: '#63676d',
      synColorAmber: '#776533',
      synColorOrange: '#9e5136',
      synColorYellow: '#6a6a21',
      synColorCyan: '#257171',
      synColorPurple: '#6d5ca3',
      synColorMagenta: '#8d528b',
      synColorPink: '#9d4d68',
      synIntensity: '#596e1d',
      synMove: '#6d54c0',
      synPixel: '#2b6e87',
      synViz: '#716084',
      synDmx: '#576978',
      synMeta: '#6e665a',
      synKeyword: '#89538d',
      synNumber: '#4a7037',
      synString: '#38715a',
      synComment: '#6f6657',
      synOperator: '#6c665c',
    },
  },
  // A house blackout: every instrument dead, red panic lamp still lit.
  // Monochrome, so the twelve colour classes collapse to one value; a
  // brightness ladder would imply one channel matters more than another.
  blackout: {
    id: 'blackout',
    label: 'blackout',
    vars: {
      bg: '#000000',
      text: '#ffffff',
      textMuted: '#888888',
      accent: '#ff0033',
      accent2: '#ffffff',
      sage: '#00ff66',
      error: '#ff3344',
      selection: '#ff003322',
      cursor: '#ff0033',
      selectionBg: '#1f1f1f',
      synFixtureDecl: '#dadada',
      synFixtureRef: '#b1b1b1',
      synFactory: '#9e9e9e',
      synOutput: '#fb708c',
      synClock: '#fa486b',
      synPattern: '#bfc6cd',
      synPatternChain: '#7f8d9a',
      synColor: '#b1b1b1',
      synColorRed: '#b1b1b1',
      synColorGreen: '#b1b1b1',
      synColorBlue: '#b1b1b1',
      synColorWhite: '#b1b1b1',
      synColorAmber: '#b1b1b1',
      synColorOrange: '#b1b1b1',
      synColorYellow: '#b1b1b1',
      synColorCyan: '#b1b1b1',
      synColorPurple: '#b1b1b1',
      synColorMagenta: '#b1b1b1',
      synColorPink: '#b1b1b1',
      synIntensity: '#c5c5c5',
      synMove: '#939faa',
      synPixel: '#a9b3bb',
      synViz: '#6e7e8c',
      synDmx: '#f60636',
      synMeta: '#6e7e8c',
      synKeyword: '#8b8b8b',
      synNumber: '#9e9e9e',
      synString: '#939faa',
      synComment: '#6e7e8c',
      synOperator: '#6e7e8c',
    },
  },
  // Photoluminescent glow tape: the green strips on stage edges and set
  // legs that let the crew find their marks in a blackout. Green phosphor
  // on black. Monochrome, so the colour setters share one value.
  glowtape: {
    id: 'glowtape',
    label: 'glow tape',
    vars: {
      bg: '#000000',
      text: '#c8ffd0',
      textMuted: '#56825d',
      accent: '#00ff66',
      accent2: '#66ff99',
      sage: '#00cc88',
      error: '#ff5566',
      selection: '#00ff662e',
      cursor: '#00ff66',
      selectionBg: '#103018',
      synFixtureDecl: '#a6e9c2',
      synFixtureRef: '#32ca72',
      synFactory: '#2db465',
      synOutput: '#f87486',
      synClock: '#f64f65',
      synPattern: '#b3cac7',
      synPatternChain: '#67948e',
      synColor: '#32ca72',
      synColorRed: '#32ca72',
      synColorGreen: '#32ca72',
      synColorBlue: '#32ca72',
      synColorWhite: '#32ca72',
      synColorAmber: '#32ca72',
      synColorOrange: '#32ca72',
      synColorYellow: '#32ca72',
      synColorCyan: '#32ca72',
      synColorPurple: '#32ca72',
      synColorMagenta: '#32ca72',
      synColorPink: '#32ca72',
      synIntensity: '#6ddb9b',
      synMove: '#7ea6a0',
      synPixel: '#98b7b3',
      synViz: '#5b837e',
      synDmx: '#f31936',
      synMeta: '#5b837e',
      synKeyword: '#289f5a',
      synNumber: '#2db465',
      synString: '#7ea6a0',
      synComment: '#5b837e',
      synOperator: '#5b837e',
    },
  },
  // A darkroom safelight: the amber-red lamp you can work under without
  // spoiling anything. Monochrome, so the colour setters share one value.
  safelight: {
    id: 'safelight',
    label: 'safelight',
    vars: {
      bg: '#0a0500',
      text: '#ffb83d',
      textMuted: '#a07139',
      accent: '#ffc966',
      accent2: '#ff9933',
      sage: '#e8a548',
      error: '#ff5538',
      selection: '#ffb83d2e',
      cursor: '#ffb83d',
      selectionBg: '#2e2310',
      synFixtureDecl: '#f5d9b5',
      synFixtureRef: '#e8a854',
      synFactory: '#e18e21',
      synOutput: '#f97b72',
      synClock: '#f7564b',
      synPattern: '#cdc9ba',
      synPatternChain: '#978e70',
      synColor: '#e8a854',
      synColorRed: '#e8a854',
      synColorGreen: '#e8a854',
      synColorBlue: '#e8a854',
      synColorWhite: '#e8a854',
      synColorAmber: '#e8a854',
      synColorOrange: '#e8a854',
      synColorYellow: '#e8a854',
      synColorCyan: '#e8a854',
      synColorPurple: '#e8a854',
      synColorMagenta: '#e8a854',
      synColorPink: '#e8a854',
      synIntensity: '#eec186',
      synMove: '#a8a187',
      synPixel: '#bab4a0',
      synViz: '#877e61',
      synDmx: '#f52516',
      synMeta: '#877e61',
      synKeyword: '#c87d1b',
      synNumber: '#e18e21',
      synString: '#a8a187',
      synComment: '#877e61',
      synOperator: '#877e61',
    },
  },
  // A dimmer-rack patchbay: grey steel panel, blue and orange jumper
  // leads, everything labelled. A light theme, for projection.
  patchbay: {
    id: 'patchbay',
    label: 'patchbay (light)',
    vars: {
      bg: '#f0f0f0',
      text: '#000000',
      textMuted: '#555555',
      accent: '#0066cc',
      accent2: '#cc6600',
      sage: '#007030',
      error: '#cc0000',
      selection: '#c8d8e8',
      cursor: '#0066cc',
      selectionBg: '#c8d8e8',
      synFixtureDecl: '#665513',
      synFixtureRef: '#736429',
      synFactory: '#9d40ab',
      synOutput: '#b53710',
      synClock: '#995715',
      synPattern: '#207466',
      synPatternChain: '#447069',
      synColor: '#8f5673',
      synColorRed: '#ac474d',
      synColorGreen: '#34753d',
      synColorBlue: '#4068a4',
      synColorWhite: '#63686d',
      synColorAmber: '#7b6537',
      synColorOrange: '#9d543a',
      synColorYellow: '#6b6b21',
      synColorCyan: '#257272',
      synColorPurple: '#6e5da0',
      synColorMagenta: '#8c548a',
      synColorPink: '#9c5069',
      synIntensity: '#5f6e20',
      synMove: '#6958be',
      synPixel: '#2c7081',
      synViz: '#706285',
      synDmx: '#586a77',
      synMeta: '#5f6973',
      synKeyword: '#87568e',
      synNumber: '#50713a',
      synString: '#3b7258',
      synComment: '#5d6975',
      synOperator: '#616971',
    },
  },
  // Themes from here on are appended after the set above, never inserted
  // into it, so the dropdown order THEME_LIST produces stays stable for
  // existing users.

  // A cyclorama wash: the deep saturated blue the back wall throws when
  // the whole cyc is one colour. A saturated cyc blue, not a UI blue-grey; the
  // accent is the pale sky-blue where the cyc meets the floor lights.
  cyclorama: {
    id: 'cyclorama',
    label: 'cyclorama',
    vars: {
      bg: '#0b1836',
      text: '#d8e4ff',
      textMuted: '#8195c4',
      accent: '#5fa8ff',
      accent2: '#9fc6ff',
      sage: '#6fd0c0',
      error: '#ff6b7a',
      selection: '#1d316080',
      cursor: '#5fa8ff',
      selectionBg: '#24396e',
      synFixtureDecl: '#dfad3a',
      synFixtureRef: '#c19c46',
      synFactory: '#bf7fd2',
      synOutput: '#f68371',
      synClock: '#ea833e',
      synPattern: '#2baa88',
      synPatternChain: '#579484',
      synColor: '#ba89a6',
      synColorRed: '#ce828f',
      synColorGreen: '#49ab4d',
      synColorBlue: '#6d9bc9',
      synColorWhite: '#92989c',
      synColorAmber: '#b9905b',
      synColorOrange: '#d38367',
      synColorYellow: '#9a9c48',
      synColorCyan: '#3aa6a6',
      synColorPurple: '#9d8dd6',
      synColorMagenta: '#bf83bc',
      synColorPink: '#d27f98',
      synIntensity: '#99a62c',
      synMove: '#8d88d3',
      synPixel: '#359ea9',
      synViz: '#8e84a6',
      synDmx: '#728d99',
      synMeta: '#808a97',
      synKeyword: '#a67eb3',
      synNumber: '#7aa350',
      synString: '#4fa072',
      synComment: '#7d8899',
      synOperator: '#828a95',
    },
  },
  // Rosco Surprise Pink (R337): a hot pink gel against a plum-dark house.
  // A dark plum ground with a hot magenta accent rather than a pink
  // background, so it stays readable for hours.
  surprisePink: {
    id: 'surprisePink',
    label: 'surprise pink',
    vars: {
      bg: '#24102a',
      text: '#ffe2f3',
      textMuted: '#b98cae',
      accent: '#ff5fb0',
      accent2: '#ffa6d6',
      sage: '#8fd0b8',
      error: '#ff5a6e',
      selection: '#45225080',
      cursor: '#ff5fb0',
      selectionBg: '#55295f',
      synFixtureDecl: '#b5bb1a',
      synFixtureRef: '#a2a634',
      synFactory: '#d175c8',
      synOutput: '#f68521',
      synClock: '#c59511',
      synPattern: '#28a5ae',
      synPatternChain: '#569296',
      synColor: '#bb8996',
      synColorRed: '#cc8475',
      synColorGreen: '#45a96a',
      synColorBlue: '#8592d5',
      synColorWhite: '#93969e',
      synColorAmber: '#a29842',
      synColorOrange: '#d28165',
      synColorYellow: '#999b46',
      synColorCyan: '#39a5a5',
      synColorPurple: '#9c8bd5',
      synColorMagenta: '#bf82bc',
      synColorPink: '#d17d97',
      synIntensity: '#74ac2a',
      synMove: '#a180d3',
      synPixel: '#4f95cb',
      synViz: '#9780a4',
      synDmx: '#7b89a1',
      synMeta: '#998191',
      synKeyword: '#b278ac',
      synNumber: '#5ea74f',
      synString: '#4b9d8a',
      synComment: '#9b7e92',
      synOperator: '#96838f',
    },
  },
  // Worklight: the undesigned white practical that comes up when the show
  // stops. Nearly white rather than cream, because bastard amber already
  // owns warm cream and the two light themes need to look different.
  worklight: {
    id: 'worklight',
    label: 'worklight (light)',
    vars: {
      bg: '#fbfaf7',
      text: '#24211c',
      textMuted: '#66625a',
      accent: '#b63808',
      accent2: '#6a5b0f',
      sage: '#3a795e',
      error: '#b32a34',
      selection: '#d6d2c7a0',
      cursor: '#b63808',
      selectionBg: '#d6d2c7',
      synFixtureDecl: '#6a5b0f',
      synFixtureRef: '#786a25',
      synFactory: '#ac3db8',
      synOutput: '#be3808',
      synClock: '#a15c0e',
      synPattern: '#1c7b6e',
      synPatternChain: '#447670',
      synColor: '#9b5978',
      synColorRed: '#bb464a',
      synColorGreen: '#337c3f',
      synColorBlue: '#406db9',
      synColorWhite: '#696e74',
      synColorAmber: '#826b35',
      synColorOrange: '#aa5638',
      synColorYellow: '#717123',
      synColorCyan: '#287979',
      synColorPurple: '#7561af',
      synColorMagenta: '#975795',
      synColorPink: '#a9516f',
      synIntensity: '#60751c',
      synMove: '#725dc6',
      synPixel: '#2a778e',
      synViz: '#78668f',
      synDmx: '#5b7080',
      synMeta: '#746d5e',
      synKeyword: '#93589a',
      synNumber: '#507839',
      synString: '#3a795e',
      synComment: '#766d5b',
      synOperator: '#736d61',
    },
  },
  // A followspot in a dead house: one straw-white beam, nothing else lit.
  // Differs from blackout in what is still on. Blackout keeps a red panic
  // lamp and a mid-grey ladder; followspot runs a near-white base at very
  // high contrast with a single straw beam for the consequential tokens.
  // Monochrome, so the colour setters share one value.
  followspot: {
    id: 'followspot',
    label: 'followspot',
    vars: {
      bg: '#000000',
      text: '#f7f4ea',
      textMuted: '#8f8b7e',
      accent: '#f6c84b',
      accent2: '#ffffff',
      sage: '#b9c7d2',
      error: '#ff5a4a',
      selection: '#f6c84b22',
      cursor: '#f6c84b',
      selectionBg: '#26261f',
      synFixtureDecl: '#dcdad5',
      synFixtureRef: '#b5b1a6',
      synFactory: '#a29e90',
      synOutput: '#f6c84b',
      synClock: '#eaaf0c',
      synPattern: '#b9c7d2',
      synPatternChain: '#728fa5',
      synColor: '#b5b1a6',
      synColorRed: '#b5b1a6',
      synColorGreen: '#b5b1a6',
      synColorBlue: '#b5b1a6',
      synColorWhite: '#b5b1a6',
      synColorAmber: '#b5b1a6',
      synColorOrange: '#b5b1a6',
      synColorYellow: '#b5b1a6',
      synColorCyan: '#b5b1a6',
      synColorPurple: '#b5b1a6',
      synColorMagenta: '#b5b1a6',
      synColorPink: '#b5b1a6',
      synIntensity: '#c8c5bd',
      synMove: '#88a1b3',
      synPixel: '#a0b4c2',
      synViz: '#608096',
      synDmx: '#d19c0b',
      synMeta: '#608096',
      synKeyword: '#918c7b',
      synNumber: '#a29e90',
      synString: '#88a1b3',
      synComment: '#608096',
      synOperator: '#608096',
    },
  },

  // ── Generated from a few decisions each (theme-gen.ts): every syntax colour
  //    is tuned to a contrast target, so each clears 4.5:1 by construction. ──
  monoGrey: { id: 'monoGrey', label: 'grey', group: 'monochrome', vars: generateTheme({ bg: '#121212', text: '#e6e6e6', accent: '#bdbdbd', hues: monoHues(0, 0) }) },
  monoPaper: { id: 'monoPaper', label: 'paper (light)', group: 'monochrome', vars: generateTheme({ bg: '#f7f7f5', text: '#1a1a1a', accent: '#444444', hues: monoHues(0, 0) }) },
  greenPhosphor: { id: 'greenPhosphor', label: 'green phosphor', group: 'monochrome', vars: generateTheme({ bg: '#07110a', text: '#9cf2a8', accent: '#4fd66a', hues: monoHues(130, 0.6) }) },
  amberPhosphor: { id: 'amberPhosphor', label: 'amber phosphor', group: 'monochrome', vars: generateTheme({ bg: '#120c03', text: '#ffcf7a', accent: '#f0a030', hues: monoHues(38, 0.85) }) },
  cyanotype: { id: 'cyanotype', label: 'cyanotype', group: 'monochrome', vars: generateTheme({ bg: '#0a1424', text: '#cfe2ff', accent: '#6fa8ff', hues: monoHues(212, 0.55) }) },
  redNight: { id: 'redNight', label: 'red night · keeps night vision', group: 'monochrome', vars: generateTheme({ bg: '#0c0000', text: '#ff6a5a', accent: '#d8382a', hues: monoHues(3, 0.9), minContrast: 4.6, tierStep: 0.7 }) },
  sepia: { id: 'sepia', label: 'sepia (light)', group: 'monochrome', vars: generateTheme({ bg: '#f2e8d5', text: '#3b2d1c', accent: '#8a5a2b', hues: monoHues(32, 0.4) }) },
  contrastDark: { id: 'contrastDark', label: 'high contrast · dark', group: 'accessible', vars: generateTheme({ bg: '#000000', text: '#ffffff', accent: '#ffd400', hues: STANDARD_HUES, minContrast: 7.2, tierStep: 1.6, saturation: 1.3 }) },
  contrastLight: { id: 'contrastLight', label: 'high contrast · light', group: 'accessible', vars: generateTheme({ bg: '#ffffff', text: '#000000', accent: '#0040c0', hues: STANDARD_HUES, minContrast: 7.2, tierStep: 1.6, saturation: 1.3 }) },
  colourSafeDark: { id: 'colourSafeDark', label: 'colour-blind safe · dark', group: 'accessible', vars: generateTheme({ bg: '#15171a', text: '#e8e8e8', accent: '#e69f00', accent2: '#56b4e9', hues: CVD_HUES, minContrast: 5.2 }) },
  colourSafeLight: { id: 'colourSafeLight', label: 'colour-blind safe · light', group: 'accessible', vars: generateTheme({ bg: '#fbfbfb', text: '#1b1b1b', accent: '#b35900', accent2: '#0072b2', hues: CVD_HUES, minContrast: 5.2 }) },
  tritanSafe: { id: 'tritanSafe', label: 'colour-blind safe · tritan', group: 'accessible', vars: generateTheme({ bg: '#141414', text: '#ececec', accent: '#e0505a', accent2: '#3cc8c8', hues: TRITAN_HUES, minContrast: 5.2 }) },
  noBlue: { id: 'noBlue', label: 'no blue light', group: 'accessible', vars: generateTheme({ bg: '#140d08', text: '#f0c8a0', accent: '#e07a3a', hues: WARM_HUES }) },
  lowGlare: { id: 'lowGlare', label: 'low glare', group: 'accessible', vars: generateTheme({ bg: '#232323', text: '#bdbdbd', accent: '#a58a6a', hues: STANDARD_HUES, saturation: 0.6, minContrast: 4.7, tierStep: 0.5 }) },
  booth: { id: 'booth', label: 'booth · dim, for a dark room', group: 'performance', vars: generateTheme({ bg: '#050505', text: '#8f8f8f', accent: '#8a5a3a', hues: STANDARD_HUES, saturation: 0.7, minContrast: 4.6, tierStep: 0.35 }) },
  pureBlack: { id: 'pureBlack', label: 'pure black', group: 'performance', vars: generateTheme({ bg: '#000000', text: '#e6e6e6', accent: '#c4724a', hues: STANDARD_HUES }) },
  projector: { id: 'projector', label: 'projector · big contrast', group: 'performance', vars: generateTheme({ bg: '#000000', text: '#ffffff', accent: '#ff9a3c', hues: STANDARD_HUES, minContrast: 6.5, tierStep: 1.8, saturation: 1.4 }) },
  daylight: { id: 'daylight', label: 'daylight · outdoors (light)', group: 'performance', vars: generateTheme({ bg: '#ffffff', text: '#000000', accent: '#c04a00', hues: STANDARD_HUES, minContrast: 6.5, tierStep: 1.5, saturation: 1.3 }) },
  houseLights: { id: 'houseLights', label: 'house lights (light)', group: 'basics', vars: generateTheme({ bg: '#fafaf7', text: '#1f1d1a', accent: '#b85c2e', hues: STANDARD_HUES }) },
  haze: { id: 'haze', label: 'haze', group: 'basics', vars: generateTheme({ bg: '#1d2126', text: '#d2d8df', accent: '#88a4c0', hues: STANDARD_HUES, saturation: 0.75 }) },
  solarDark: { id: 'solarDark', label: 'solar · dark', group: 'basics', vars: generateTheme({ bg: '#002b36', text: '#c8d2d2', accent: '#cb4b16', accent2: '#b58900', hues: STANDARD_HUES, saturation: 0.9 }) },
  solarLight: { id: 'solarLight', label: 'solar · light', group: 'basics', vars: generateTheme({ bg: '#fdf6e3', text: '#3c4a50', accent: '#cb4b16', accent2: '#b58900', hues: STANDARD_HUES, saturation: 0.9 }) },
  fjord: { id: 'fjord', label: 'fjord', group: 'basics', vars: generateTheme({ bg: '#2e3440', text: '#e5e9f0', accent: '#88c0d0', hues: STANDARD_HUES, saturation: 0.7 }) },
  lavenderGel: { id: 'lavenderGel', label: 'lavender gel', group: 'basics', vars: generateTheme({ bg: '#282a36', text: '#f8f8f2', accent: '#bd93f9', accent2: '#ff79c6', hues: STANDARD_HUES, saturation: 1.1 }) },
  sodium: { id: 'sodium', label: 'sodium lamp', group: 'basics', vars: generateTheme({ bg: '#282828', text: '#ebdbb2', accent: '#fe8019', accent2: '#fabd2f', hues: STANDARD_HUES, saturation: 0.95 }) },
  neonSign: { id: 'neonSign', label: 'neon sign', group: 'basics', vars: generateTheme({ bg: '#1a1b26', text: '#c0caf5', accent: '#7aa2f7', accent2: '#bb9af7', hues: STANDARD_HUES, saturation: 1.1 }) },
};

/**
 * Old theme id → current theme id.
 *
 * DO NOT DELETE THIS AS DEAD CODE. Every theme above was renamed, but
 * settings.ts persists the raw id string to localStorage, so anyone who
 * saved a theme before the rename has a now-unknown id in their browser.
 * `applyTheme()` falls back to the default for an unknown id, so without
 * this map those users silently lose their chosen theme on the next load.
 * Read the stored value through here before handing it to `applyTheme()`.
 *
 * Keyed by plain `string` rather than a union of the old ids, because the
 * caller is looking up an untrusted value out of storage.
 */
export const LEGACY_THEME_IDS: Record<string, ThemeId> = {
  ember: 'tungsten',
  slate: 'moonbox',
  forest: 'greenroom',
  midnight: 'blacklight',
  paper: 'bastardAmber',
  ikeda: 'blackout',
  datamatrix: 'glowtape',
  terminal: 'safelight',
  puredata: 'patchbay',
};

/** Small text has to clear this against whatever it is on. */
const LEGIBLE = 4.5;

/**
 * Concrete colour values for the active theme. Mutable, so canvas
 * consumers (the visualizer) can hold a stable reference and re-read it
 * after a theme change instead of subscribing to one. Mirrors the CSS
 * variables for code that can't use them: a canvas 2D context accepts
 * hex/rgb but not `var()` references.
 */
export const COLORS: ThemeVars = themeVars('tungsten');

/** One channel of a hex colour, as a number. */
function channel(hex: string, at: number): number {
  return parseInt(hex.slice(at, at + 2), 16);
}

/**
 * `over` laid on `base` at `alpha`, flattened to an opaque hex.
 *
 * Strudel builds its contrast steps this way: one base colour, and the rest
 * derived from it with alpha (`lineBackground: '#22222299'`, `muted:
 * '#8a919966'`). The steps come out proportional to the theme instead of
 * hand-picked per theme, which is how Strudel's themes hold together at ten
 * values each.
 *
 * Flattened rather than left as rgba because COLORS is read by canvas and other
 * JS, which expects a plain colour it can hand to a 2D context.
 */
function blend(base: string, over: string, alpha: number): string {
  if (base.length < 7 || over.length < 7) return base;
  const mix = (at: number): string => {
    const value = Math.round(channel(base, at) * (1 - alpha) + channel(over, at) * alpha);
    return Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0');
  };
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

/**
 * The contrast steps every theme shares, derived from its own two ends.
 *
 * How far a panel sits from the page is one judgement, made here once for
 * every theme, so a new theme needs only its base colours.
 */
function derived(vars: ThemeBase): Pick<ThemeVars, DerivedVar> {
  const { bg, text } = vars;
  // All four step the same way, towards the text, and differ only in how far.
  // A code block is one step further from the page than the panel it sits in,
  // which is what tells the two apart.
  //
  // Stepping away from the text (to keep a code block darker on a dark theme)
  // cannot work on a near-white theme: the page is already at 250 of 255, so
  // there is nowhere lighter to go and the block would come out one shade
  // from its panel, invisible. Stepping towards the text has room on every
  // theme.
  return {
    surface: blend(bg, text, 0.04),
    border: blend(bg, text, 0.12),
    lineHighlight: blend(bg, text, 0.04),
    codeBg: blend(bg, text, 0.08),
  };
}

/**
 * Every variable of a theme, ready to be read.
 *
 * A theme's colours are picked against its page, and most small text is on
 * something a step closer to it: a panel, the line the cursor is on, a block
 * of code in the docs. On a dim screen in a dark room that step is the
 * difference between reading a label and guessing it, so a colour that falls
 * short there keeps its hue and moves just far enough.
 */
export function themeVars(id: ThemeId, opts: { black?: boolean } = {}): ThemeVars {
  const t = THEMES[id] ?? THEMES.tungsten;
  // The black background setting: the page on true black under any dark
  // theme. Every colour in a dark theme is lighter than its ground, so going
  // darker only adds contrast. A light theme is left as it is, since its dark
  // text would vanish on black. The screen lights draw their own colours and
  // are not touched.
  const base: ThemeBase = opts.black && luminance(t.vars.bg) < 0.18 ? { ...t.vars, bg: '#000000' } : t.vars;
  const vars: ThemeVars = { ...base, ...derived(base) };
  for (const key of ['textMuted', 'accent', 'accent2', 'sage', 'error'] as const) {
    vars[key] = readable(vars[key], vars.surface, LEGIBLE);
  }
  for (const key of Object.keys(vars).filter((k) => k.startsWith('syn')) as Array<Extract<keyof ThemeVars, `syn${string}`>>) {
    vars[key] = readable(vars[key], vars.codeBg, LEGIBLE);
  }
  return vars;
}

/** Write a theme's variables onto `:root` so all `var(--...)` lookups
 *  pick them up, and refresh the shared COLORS object for canvas/JS
 *  consumers. Idempotent. */
export function applyTheme(id: ThemeId, opts: { black?: boolean } = {}): void {
  const root = document.documentElement;
  // Map camelCase → kebab-case so the CSS variable names stay readable
  // (--text-muted, not --textMuted; --syn-fixture-decl, not
  // --synFixtureDecl).
  const vars = themeVars(id, opts);
  for (const [key, value] of Object.entries(vars)) {
    const cssName = '--' + key.replace(/([A-Z])/g, '-$1').toLowerCase();
    root.style.setProperty(cssName, value);
  }
  // The data-theme attribute on <html> lets CSS make small per-theme tweaks
  // without inventing a new variable for every nuance.
  root.setAttribute('data-theme', id);
  // Native controls (scrollbars, the list a <select> drops) follow the
  // theme's ground rather than the browser's default light.
  root.style.colorScheme = luminance(vars.bg) < 0.18 ? 'dark' : 'light';
  // Re-sync the shared colour bag for canvas/JS consumers.
  Object.assign(COLORS, vars);
}

/** Stable list for dropdowns (preserves insertion order of THEMES). */
export const THEME_LIST: ThemeDef[] = Object.values(THEMES);
