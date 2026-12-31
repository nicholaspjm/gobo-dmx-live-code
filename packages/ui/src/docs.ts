/**
 * Reference panel. Renders the user-facing API docs.
 *
 * The content here mirrors what is available in the eval sandbox
 * (see packages/core/src/eval.ts). Keep this in sync when the API changes.
 *
 * The bundled examples live here too, under their own tab, next to the
 * reference that explains them.
 */

import { APP_VERSION } from '@gobo/core/connector-version';

import { EXAMPLES, type ExampleKind } from './examples.js';
import { canTry } from './try-example.js';

/** Raised by a docs link that opens another panel page; main.ts opens it. */
export const OPEN_PANEL_EVENT = 'gobo:open-panel';

/**
 * Where a fixture came from. The library panel tags every row with one of
 * these four, and the docs use the same four words for the same four things,
 * so the tag on a row and the paragraph that explains it are recognisably one
 * idea. The class names are shared with the panel and the rules for them live
 * in style.css; nothing here styles them.
 */
type FixtureTier = 'builtin' | 'public' | 'saved' | 'session';

/** The word on the pill, matching what the library panel prints. */
const TIER_LABEL: Record<FixtureTier, string> = {
  builtin: 'built-in',
  public: 'public',
  saved: 'yours',
  session: 'session',
};

function renderTiers(tiers: readonly FixtureTier[] | undefined): string {
  if (!tiers || tiers.length === 0) return '';
  return tiers
    .map((t) => ` <span class="fx-tag fx-tag-${t}">${TIER_LABEL[t]}</span>`)
    .join('');
}

/** What a row under "your scene" does. main.ts, which owns the editor, does it. */
export type SceneAction = 'new' | 'open' | 'save';

export interface DocEntry {
  name: string;
  signature: string;
  description: string;
  example?: string;
  /** Other words people search for it by. Found by the search, never shown. */
  also?: readonly string[];
  /**
   * Provenance pills shown beside the name. Only the fixtures orientation
   * uses them: an entry about fixtures you saved wears the same tag the
   * library panel puts on the row, so the two are learned once.
   */
  tiers?: FixtureTier[];
  /**
   * When present, the entry renders as a button that loads the bundled
   * example with this id into the editor. Kept as an id rather than a
   * callback so the docs stay declarative data; the click is announced as an
   * event and the buffer logic lives where the buffer does.
   */
  loadExample?: string;
  /**
   * When present, the entry renders as a compact clickable row that
   * opens a tab of the docs, or a section of one. Used on the first tab so
   * each step links to its own tab instead of duplicating content here.
   */
  tabLink?: string;
  /** Opens another page of the panel, such as the live outputs. */
  panelLink?: string;
  /** Does something with the scene in the editor. Announced as an event, the
   *  way loadExample is. */
  sceneAction?: SceneAction;
  /** Opens an address in a new tab. */
  href?: string;
}

interface DocSection {
  title: string;
  blurb?: string;
  entries: DocEntry[];
  /** Tab this section lives under. Sections without a category fall into
   *  'reference'. */
  category?: DocCategory;
  /** Filled in while gobo is open, by showRecent(). */
  recent?: true;
}

/**
 * Tab categories shown across the top of the docs panel. Order here is the
 * order they appear. DEFAULT_TAB is the walkthrough, so new users do not
 * land on the reference list.
 */
export type DocCategory = 'welcome' | 'examples' | 'patterns' | 'fixtures' | 'controls' | 'viz' | 'output';

// 'examples' is a page of the panel rather than a tab here: see renderScenes().
export const DOC_TABS: Array<{ id: DocCategory; label: string }> = [
  { id: 'welcome',  label: 'start' },
  { id: 'patterns', label: 'patterns' },
  { id: 'fixtures', label: 'lights' },
  { id: 'controls', label: 'controls' },
  { id: 'viz',      label: 'viz' },
  { id: 'output',   label: 'output' },
];

const DEFAULT_TAB: DocCategory = 'welcome';

/** The rows of one kind of bundled scene. */
function bundled(kind: ExampleKind): DocEntry[] {
  return EXAMPLES.filter((ex) => ex.kind === kind).map((ex) => ({
    name: ex.label,
    signature: `${ex.code.split('\n').length} lines`,
    description: ex.blurb,
    loadExample: ex.id,
  }));
}

export const DOCS: DocSection[] = [
  // ─── examples ───────────────────────────────────────────────────────────
  // Everything that puts a scene in the editor is on this tab, so your own come
  // first and the bundled ones after.
  {
    category: 'examples',
    title: 'your scene',
    blurb:
      'Opening or starting another scene leaves the lights on the last one until you run it, so you can write the next one while this one plays. "loading a scene" in settings can start the examples straight away or stop the lights first. The scene that was in the editor goes to recent scenes, below.',
    entries: [
      { name: 'new scene', signature: 'an empty editor', description: '', sceneAction: 'new' },
      { name: 'open a file', signature: 'Ctrl+O, or Cmd+O on a Mac · or drop a .js file on the page', description: '', sceneAction: 'open' },
      { name: 'save to a file', signature: 'Ctrl+S · the code, as a .js file', description: '', sceneAction: 'save' },
    ],
  },
  {
    category: 'examples',
    title: 'recent scenes',
    blurb:
      'The last forty scenes you ran or replaced, kept in this browser. Clearing its data for this site clears them too, so save the ones you care about to a file. A scene is listed under its // @title, or its first line.',
    entries: [],
    recent: true,
  },
  // Built from the bundled scenes rather than written out, so a scene added
  // or removed in examples.ts appears or disappears here with no second edit.
  {
    category: 'examples',
    title: 'starter scenes',
    blurb:
      'Common rigs with a few looks ready to pick. Open the closest one, put in your own lights and addresses, and play. Strobe and blinder scenes flash, so warn an audience.',
    entries: bundled('starter'),
  },
  {
    category: 'examples',
    title: 'advanced',
    blurb:
      'Bigger rigs and longer sequences. Loops patch the lights, so the size of the rig is one number at the top. Build and drop strobes, so warn an audience.',
    entries: bundled('advanced'),
  },
  {
    category: 'examples',
    title: 'one idea each',
    blurb: 'Short scenes to learn from. The commented lines swap in for the live one above them.',
    entries: bundled('lesson'),
  },
  {
    category: 'examples',
    title: 'longer scenes',
    blurb:
      'To read or take apart. The showcase and the drop in the self-playing set flash fast enough to trigger seizures, so warn an audience. Every bundled scene has a short link: gobolive.cc/#example=showcase opens the showcase. The docs do as well: gobolive.cc/#docs=fixtures opens that tab, and #docs=fadeOut looks up the word.',
    entries: bundled('longer'),
  },

  // ─── welcome ────────────────────────────────────────────────────────────
  // Everything actionable lives in its own tab. This page is a short intro
  // plus a link list.
  {
    category: 'welcome',
    title: 'gobo',
    blurb:
      'Live DMX coding in the browser, in Strudel\'s pattern language. Patterns drive fixtures through a USB DMX box, TouchDesigner, Art-Net or sACN hardware, or the simulation alone. Ctrl+Enter runs your code, Ctrl+. stops. Hover a fixture in the sim panel for its live channel values.',
    entries: [],
  },
  {
    category: 'welcome',
    title: 'scenes and files',
    blurb:
      "You edit one scene at a time. It autosaves to the browser as you type, so a refresh loses nothing. Ctrl+S saves it to a .js file, which any text editor opens, and Ctrl+O (Cmd+O on a Mac) opens one here. share copies a link carrying the whole scene. New, open, save and the bundled scenes are on the scenes tab. Putting another scene in the editor leaves the lights as they are until you run it, and the one that was there goes to recent scenes on the same tab. With gobo open in two tabs, the one edited last is what a refresh brings back, and the one run last has the lights. The other says so, and running it takes them back. Stopping either one darkens the rig. Closing a tab that is lighting a rig asks first.",
    entries: [],
  },
  {
    category: 'welcome',
    title: 'steps',
    entries: [
      { name: 'your first ten minutes', signature: 'from one light to two looks, step by step', description: '', href: 'https://gobolive.cc/docs/first-ten-minutes/' },
      { name: 'try a scene',      signature: 'starters for common rigs, and short lessons',       description: '', panelLink: 'scenes' },
      { name: 'write patterns',   signature: "sine · '1 - 1 -' · .slow · .every",       description: '', tabLink: 'patterns' },
      { name: 'chases and fades', signature: '.each · .fadeOut · .across · all',       description: '', tabLink: 'chases and fades' },
      { name: 'looks',            signature: 'verse: { … } · cue(verse, chorus)',       description: '', tabLink: 'looks' },
      { name: 'define fixtures',  signature: 'fixture · rgbStrip · defineFixture',     description: '', tabLink: 'fixtures' },
      { name: 'connect your lights', signature: 'usb · td · artnet · sacn · osc · mock', description: '', panelLink: 'outputs' },
      { name: 'output types',     signature: 'artnet() · sacn() · usb() · td()',   description: '', tabLink: 'output' },
      { name: 'play by hand',     signature: 'slider · midi · pad · pick',            description: '', tabLink: 'controls' },
      { name: 'inline viz',       signature: ".viz · .flash · .glow · .wave",          description: '', tabLink: 'viz' },
      { name: 'low-level DMX',    signature: 'ch · uni · dim · rgb',                   description: '', tabLink: 'low-level dmx' },
    ],
  },

  {
    category: 'output',
    title: 'output',
    blurb:
      'Pick where DMX data goes. Call exactly one of these at the top of your code. Switching while running reconfigures on the fly and leaves the old output dark; a run that names none keeps the one it had. Two of the six work in a plain browser with nothing installed, usb() and td(); artnet(), sacn(), osc() and mock() need something on this machine to send them: the gobo app, or the connector.',
    entries: [
      {
        name: 'artnet',
        also: ['ip', 'ip address', 'ethernet'],
        signature: "artnet(host='127.0.0.1', port=6454)",
        description:
          'Needs the gobo app, or the connector beside this page. Sends Art-Net DMX packets. host is the destination, never your own machine: either the IP printed on your node, or the broadcast address of its subnet (192.168.0.255 reaches everything on 192.168.0.x). Your computer has to be on that subnet, which is the usual reason nothing arrives. While the app or the connector is running, the outputs page has a button that finds the nodes on your network and writes the line for each. Universes count from 0 here, as they do in Art-Net; a box that counts from 1 calls the first one universe 1. Port defaults to 6454. One ArtDmx packet per universe per frame, 40 a second by default, so multi-universe works by putting fixtures on different universes.',
        example: "artnet('2.0.0.100')",
      },
      {
        name: 'osc',
        also: ['ip', 'ip address'],
        signature: "osc(host='127.0.0.1', port=9000)",
        description:
          'Needs the gobo app or the connector, like Art-Net. Sends every active channel as an OSC message. host is the destination: the machine running the receiver, or 127.0.0.1 if that is this machine. Address format: /gobo/<universe>/<channel>, one float arg in [0,1]. Works with the TouchDesigner OSC In CHOP.',
        example: "osc('127.0.0.1', 9000)",
      },
      {
        name: 'sacn',
        also: ['ip', 'ip address', 'ethernet', 'e1.31', 'streaming acn'],
        signature: "sacn(universe=1, priority=100, network='')",
        description:
          'Needs the gobo app or the connector, like Art-Net. Sends multicast sACN (E1.31) packets. Priority 0-200, universe 1-63999. With two networks on, wifi and a cable say, the computer picks which one it leaves by. To choose, give any address on the lighting network last: this computer\'s, or the node\'s.',
        example: "sacn(1, 100)\n\n// out of the port that is on 2.x\nsacn(1, 100, '2.0.0.10')",
      },
      {
        name: 'td',
        signature: "td(host='localhost', port=9980)",
        description:
          'Sends straight to a TouchDesigner Web Server DAT from the browser, with no connector running. TouchDesigner puts the Art-Net on the wire. Over https a page can only reach localhost this way, because browsers block insecure WebSockets to any other host, so TouchDesigner has to be on this machine. The TouchDesigner page of the guide has the setup and the script the DAT needs: gobolive.cc/docs/touchdesigner/.',
        example: "td('localhost', 9980)",
      },
      {
        name: 'usb',
        signature: 'usb()  ·  usb(universe)',
        description:
          'Drives a USB DMX box straight from the browser, with nothing installed, in Chrome or Edge. Open the outputs panel from the connection light and choose usb first to pick the device, because a browser needs a click for that and a scene cannot do it. Then call usb(). Speaks the Enttec DMX USB Pro protocol, which most interfaces use. Raw FTDI dongles that expect the host to time the DMX break are not supported. A DMX line carries one universe, and by default it is whichever universe the scene drives. Pass a number, as in usb(1), to fix it. If the box is unplugged mid-show, plugging it back in is enough.',
        example: "usb()      // the universe the scene drives\nusb(1)     // that one, whatever the scene does",
      },
      {
        name: 'mock',
        signature: 'mock()',
        description:
          "Needs the connector, because the printing happens there. Console-log mode: nothing goes out over UDP or WebSocket; the connector prints active channels about once a second. Use it to verify patterns with the rig off.",
        example: 'mock()',
      },
    ],
  },

  // Why four of the six need a program on this machine. One section, so the
  // explanation is not repeated in every entry.
  {
    category: 'output',
    title: 'browser limits',
    blurb:
      'Art-Net, sACN and OSC go out as network packets, and every browser stops a web page from sending those by itself; gobo cannot turn that off. A program on this machine has to do the sending. The simplest is the gobo app for Mac and Windows, from gobolive.cc/download, which is this editor and the sender in one. Or keep this page and add the connector, a small program that starts with your computer; Chrome asks whether the page may reach it. Either way, artnet(), sacn(), osc() and mock() all work. Without either, usb() and td() still reach lights from the page alone, because a browser may open a serial port, and a WebSocket to TouchDesigner, which sends the Art-Net for you.',
    entries: [],
  },

  {
    category: 'output',
    title: 'lighting words',
    blurb: 'New to lights? These are the words the rest of the docs use.',
    entries: [
      { name: 'DMX', signature: 'the signal stage lights listen to',
        description: 'One cable goes from the sender to the first light, on to the next, and so on. It carries 512 numbers, over and over, about forty times a second.' },
      { name: 'channel and address', signature: 'fixture(1, …) starts at channel 1',
        description: 'A channel is one of the 512 numbers, from 0 to 255. A light uses a few in a row: one for red, one for green, and so on. Its address is the first of them. It is set on the light itself, often shown as d001. Two lights on one address do the same thing.' },
      { name: 'mode', signature: 'how many channels the light uses',
        description: 'Most lights have a few modes, picked on the same menu as the address. The scene has to use the one that is set, so the fixtures page lists them by channel count.' },
      { name: 'universe', signature: "fixture(1, 'rgb', 1) is on the second one",
        description: 'One set of 512 channels, which is what one DMX cable carries. gobo counts them from 0, as Art-Net does. Some boxes count from 1.' },
      { name: 'node', signature: "artnet('2.0.0.50') sends to the one at that address",
        description: 'A box that takes Art-Net or sACN from the network and puts DMX on a cable. A USB DMX box does the same from a USB port.' },
      { name: 'patch', signature: "const par = fixture(1, 'dim-rgb')",
        description: 'To say which light is at which address. In gobo it is these lines at the top of a scene.' },
    ],
  },

  {
    category: 'output',
    title: 'before a show',
    entries: [
      { name: 'your first real light', signature: 'one par, one USB box, one cable',
        description: 'An LED par, a USB DMX box of the Enttec DMX USB Pro type and a DMX cable are enough. The cheapest USB cables, sold as open DMX, do not work. Set the light to address 1, and pick its mode on the fixtures page.' },
      { name: "a venue's lights", signature: 'what to ask',
        description: 'The make and model of each light, and the mode, address and universe it is set to. How you can send to them: a node on their network and its address, or a DMX cable for your own box. And what their desk does while you play, because two things sending to the same lights fight.' },
      { name: 'if something crashes', signature: 'what the lights do',
        description: 'On Art-Net, sACN and OSC, the app or the connector darkens the lights when the page closes or crashes. A USB box can keep the last look until gobo is open again, which darkens it. If a scene freezes the page, ctrl+. in the app ends it and the lights go dark; in a browser, close the tab. If the whole computer goes down, a node or a USB box keeps the last look or goes dark, depending on how it is set. The scene is saved as you type, so open gobo again and run it.' },
    ],
  },

  {
    category: 'patterns',
    title: 'clock',
    entries: [
      {
        name: 'setBPM',
        signature: 'setBPM(bpm)',
        description:
          'Set the scheduler tempo. One pattern cycle is 4 beats (a bar), so .fast(4) gives one pulse per beat at any tempo. At 120 BPM a cycle lasts 2 seconds. A tempo tapped or typed at the top stays, through every run and change of look, until the number here changes.',
        example: 'setBPM(128)',
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'my rig',
    blurb:
      'The lights you own, patched once instead of at the top of every scene. The box at the top of the fixtures page takes the same lines a scene does, and every scene can then use those lights by name. Strudel has the same idea for sounds, and calls it prebake. It is kept in this browser and used from the next run.',
    entries: [
      { name: 'open the fixtures page', signature: 'to write it, or copy the lights from this scene into it', description: '', panelLink: 'library' },
      {
        name: 'what goes in it',
        signature: 'patches, groups, defineFixture(), register(), functions, the output and a tempo',
        description:
          'Everything that says what the lights are. What they do goes in the scene, where it can be seen, so a line that lights something is refused, and so are sliders and colour pickers. An error in it says "my rig" and the line.',
        example:
          "const parL = fixture(1, 'dim-rgbw')\nconst parR = fixture(6, 'dim-rgbw')\nconst pars = group(parL, parR)",
      },
      {
        name: 'a scene with its own lights',
        signature: 'the scene wins',
        description:
          'A scene that patches a light of its own gets the address, and the name, even when the rig has one there. The bundled scenes do this, so they run the same on every rig.',
      },
      {
        name: 'sharing',
        signature: 'the link carries the lights it needs',
        description:
          'Somebody else has another rig, so a share link has the lights the scene uses written at the top of it. The output is left out. A scene saved to a file is only what is in the editor.',
      },
    ],
  },

  // ─── fixtures: orientation ──────────────────────────────────────────────
  // Where a definition comes from, placed before what a fixture can do. The
  // catalogue at the foot of the tab is the reference list; this section
  // points at it rather than repeating it.
  {
    category: 'fixtures',
    title: 'fixture sources',
    blurb:
      'A fixture definition is the map from a channel number to what that channel does, and there are four places one can come from: the generics that ship with gobo, the light library, the fixtures you saved or imported, and a defineFixture() written in the scene in front of you. They behave the same once patched; they differ in where they are stored and who wrote them. The library panel tags every fixture with which of the four it is.',
    entries: [
      {
        name: 'defineFixture',
        signature: 'defineFixture(id, def)',
        tiers: ['session'],
        description:
          "Write your own map and patch it like anything else: after this call, fixture(startChannel, id) works with your id. A def is { name, manufacturer, type, channelCount, channels }. name and manufacturer are labels, shown in the library panel and on hover in the sim. type says what the fixture is in general terms, one of 'dimmer', 'rgb', 'rgba', 'rgbw', 'moving-head', 'strobe' or 'generic'; it is used for searching and grouping and never for addressing. channelCount is the whole footprint, every channel the fixture occupies whether you named it or not; it is what gobo checks to see whether the patch fits in the universe. channels lists the ones you want names for, and one you leave out is never written.",
        example:
          "defineFixture('house-par', {\n  name: 'House PAR',\n  manufacturer: 'Acme',\n  type: 'rgbw',\n  channelCount: 6,\n  channels: [\n    { offset: 0, name: 'dim',    type: 'intensity' },\n    { offset: 1, name: 'red',    type: 'color' },\n    { offset: 2, name: 'green',  type: 'color' },\n    { offset: 3, name: 'blue',   type: 'color' },\n    { offset: 4, name: 'white',  type: 'color' },\n    { offset: 5, name: 'strobe', type: 'strobe' },\n  ],\n})\n\nconst par = fixture(21, 'house-par')   // channels 21 to 26\npar.color(red)\npar.strobe(mini('1 - 1 -'))",
      },
      {
        name: 'channel entries',
        signature: '{ offset, name, type }',
        description:
          'offset is 0-based and counts from where the fixture was patched, so offset 0 of a fixture at channel 21 is channel 21. It is the only thing that sets the address: list the channels in any order, as long as each offset is right and no two share one. name is what a scene calls it, so name: \'red\' gives you .red(v), and the generic helpers read the names, which is how .color() knows what to paint and .off() knows what to darken. A strobe or shutter channel that is shut at 0 takes open: the level that lets light through, which gobo sends when the light is up and the scene leaves the shutter alone. type is a hint, one of \'intensity\', \'color\', \'position\', \'strobe\', \'control\', \'generic\' or \'strip\'. It changes no address; it decides how the sim draws the fixture, and a channel typed \'intensity\' counts as light whatever it is called, which is how .off() reaches a blinder\'s warm1. Only \'strip\' takes more than one channel.',
        example:
          "// the same par, patched twice\nconst a = fixture(21, 'house-par')   // dim on 21, white on 25\nconst b = fixture(41, 'house-par')   // dim on 41, white on 45",
      },
      {
        name: 'colour channels',
        signature: "name: 'red' · name: 'Red_1' · name: 'r', type: 'color'",
        description:
          'Name a colour channel red, green, blue or white and .color() finds it. Case, spaces, underscores, hyphens and a trailing number are ignored, so Red_1, RED and red are the same channel. .off() and .full() read names by the same rule, so a blackout cannot disagree with a colour call. Two kinds of channel are never a mix, however they are named: one with slots, which is a wheel picked by slot name, and one of type \'strip\', whose colour is per-pixel. The initials r, g, b and w work too, but only on a channel declared type: \'color\', because g is as likely to be a gobo wheel as green. Anything else is left alone, and .color() says so. .set(name, v) reaches any channel by its own name.',
        example:
          "// all three of these answer .color(red)\n{ offset: 1, name: 'red',   type: 'color' }\n{ offset: 1, name: 'Red_1', type: 'color' }\n{ offset: 1, name: 'r',     type: 'color' }   // initials need the type\n\n// this one does not: g here is a gobo wheel\n{ offset: 1, name: 'g', type: 'control' }",
      },
      {
        name: "type: 'strip'",
        signature: "{ offset, name, type: 'strip', pixelCount: N }",
        description:
          "The one channel entry that claims more than one channel. A strip takes pixelCount pixels' worth from its offset, three channels per pixel by default, four under pixelLayout 'rgbw' and one under 'mono', and instead of a setter it puts a whole nested strip on the fixture under its name: wash.pixels.fill(red) rather than wash.pixels(v). Scalar channels before and after it work normally, and a fixture may carry more than one: the public atomic-strobe-154ch has a 48-pixel RGB matrix called pixels and an 8-segment white bar called strip, either side of a master dimmer and a strobe. The options that describe its shape are under 'strip channel (in defineFixture)' below, and what they do to addressing is under 'grids'.",
        example:
          "// one channel entry inside a def, claiming channels 3 to 146\n{ offset: 2, name: 'pixels', type: 'strip', pixelCount: 48,\n  pixelLayout: 'rgb', columns: 12 }\n\nconst wash = fixture(1, 'my-wash')\nwash.dim(1)\nwash.pixels.chase(red)",
      },
      {
        name: 'built-in generics',
        signature: "fixture(1, 'rgbw')",
        tiers: ['builtin'],
        description:
          'Nine definitions ship with gobo for fixtures with no personality: dim, rgb, rgbw, rgba, dim-rgb, dim-rgbw, moving-head-basic, moving-head-spot and strobe. Nothing has to be imported or saved, and a scene written against one runs on any machine. A generic is enough whenever the channels you care about are contiguous and in the order the name implies, which covers most PARs, battens and cheap heads. Write your own when the fixture has channels the generic cannot name, when they sit in a different order, or when it has pixels. The channel list for each is under \'built-in fixture catalogue\' at the foot of this tab.',
        example:
          "const par  = fixture(1, 'dim-rgb')      // 4 channels: dim, r, g, b\nconst head = fixture(5, 'moving-head-basic')\nconsole.log(listFixtures())            // every id currently registered",
      },
      {
        name: 'light library',
        signature: "fixture(1, 'martin-mac-aura-14ch')",
        tiers: ['public'],
        description:
          'More than two thousand real lights by make and model, on the fixtures tab. Search for what is printed on yours, or choose its maker, then press the number of channels set on its own menu. In the editor, two letters inside fixture(1, \'\') list the ids. An id is the maker, the model and that number of channels. Most come from the Open Fixture Library and QLC+, and a few were contributed to gobo. They were written by the people who own the lights and are not checked against the hardware, so try yours before a show. If a channel is wrong, copy the definition out of the panel, fix it, and save it as yours.',
        example:
          "const atomic = fixture(1, 'atomic-strobe-154ch')\natomic.dim(1)\natomic.pixels.eachXY(sine.slow(4))\natomic.strip.fill(mini('1 - - -'))",
      },
      {
        name: 'importing a fixture',
        signature: 'import fixture files, on the fixtures tab',
        tiers: ['saved'],
        description:
          'Reads GDTF (.gdtf, from gdtf-share.com or the maker), QLC+ (.qxf), Open Fixture Library .json and gobo\'s own files. Dropping one on the page does the same. Every mode in the file is kept as a fixture of its own, named by its number of channels, and saved in this browser.',
      },
      {
        name: 'saved and session fixtures',
        signature: 'save a session fixture from the fixtures tab',
        tiers: ['saved', 'session'],
        description:
          "A defineFixture() call lives exactly as long as the scene that holds it. Open another scene and the id is unknown again, which is what you want while you are still working out what the channels are. When it is right, open the library panel: the fixture is listed under 'Defined this session' with a save to library button, and saving pins it to this browser. Saved fixtures are registered again at startup, so fixture(1, 'house-par') works in a fresh scene with no defineFixture line in it. They are per browser and are not synced: export one to a file to carry it to another machine, or share it to propose it for the public library. Deleting one does not touch a scene that is already running.",
        example:
          "// in the scene: session only, gone when the scene is\ndefineFixture('house-par', { /* … */ })\n\n// after 'save to library': just this, in any scene\nconst par = fixture(21, 'house-par')",
      },
      {
        name: 'source tags',
        signature: 'the tag on the row',
        tiers: ['builtin', 'public', 'saved', 'session'],
        description:
          'Open the fixtures tab and every fixture wears the tag for where it came from: built-in for one shipped with gobo, public for one from the light library, yours for one you saved or imported, session for one the current scene declared and nothing has saved yet. It matters where two of them nearly agree: a public definition you edited and saved is yours, the public copy is still there and still says public, and the two can differ by the channel you fixed. Each row also opens up to show the code that makes it, generated from the definition itself, which is the quickest way to start your own: find the nearest fixture, copy its defineFixture call into the scene, and change what is wrong.',
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'fixtures',
    blurb:
      'Load a fixture at a DMX start channel; you get back an object with named setters for every channel that fixture has.',
    entries: [
      {
        name: 'fixture',
        signature: "fixture(startChannel, id, universe = 0)",
        description:
          "Create a fixture instance. Returns an object with one setter per named channel (e.g. .red(), .dim(), .pan()) plus generic helpers .color(r,g,b[,w]), .off(), .full(). Built-in ids: dim, rgb, rgbw, rgba, dim-rgb, dim-rgbw, moving-head-basic, moving-head-spot, strobe. The `generic-*` ids resolve to these as aliases. Universe defaults to 0 (matches Art-Net / TouchDesigner's first-universe convention). A setter hands the light back, so settings can share a line, as in Strudel, or take one each.",
        example:
          "const wash = fixture(1, 'rgbw')\nwash.color(1, 0, 0, 0.3)        // red + a touch of white\nwash.red(sine.slow(4))         // or pick channels directly\n\n// Several settings on one line\nconst spot = fixture(5, 'dim-rgb')\nspot.color(amber).dim('1 - 1 -')\n\n// Second universe\nconst par2 = fixture(1, 'rgbw', 1)",
      },
      {
        name: 'listFixtures',
        signature: 'listFixtures()',
        description: 'Returns an array of every registered fixture id (built-in + custom).',
        example: 'console.log(listFixtures())',
      },
      {
        name: 'rgbStrip',
        also: ['led strip', 'led tape', 'pixel tape'],
        signature: 'rgbStrip(startChannel, pixelCount, universe=0)',
        description:
          'Variable-length RGB pixel strip. Each pixel = 3 channels (R,G,B) laid out contiguously, so 40 pixels = 120 channels. Returns an object with .fill(), .pixel(i, r, g, b), .red(), .green(), .blue(), plus .pixelCount / .channelCount / .startChannel.',
        example:
          "const strip = rgbStrip(1, 40)\nstrip.fill(sine.slow(4), 0, cosine.slow(4))\n\n// a red chase along it, one pixel a step behind the last\nstrip.color(red)\nstrip.each(sine.slow(4), 4)",
      },
      {
        name: 'rgbwStrip',
        signature: 'rgbwStrip(startChannel, pixelCount, universe=0)',
        description:
          'RGBW pixel strip. Each pixel = 4 channels (R,G,B,W) laid out contiguously, so 8 pixels = 32 channels. Same shape as rgbStrip, but every setter takes an extra white arg and there is a .white(v) setter. The white channel is a separate LED emitter that adds to the colour mix, for warm highlights or true whites.',
        example:
          "const bar = rgbwStrip(1, 8, 1)    // 8 px, universe 1\nbar.fill(sine.slow(4), 0, cosine.slow(4), 0.2)\nbar.pixel(0, 1, 0, 0, 0)           // pixel 0 red\nbar.white(0.1)                      // low white on every pixel",
      },
      {
        name: 'strip channel (in defineFixture)',
        signature: "{ offset, name, type: 'strip', pixelCount: N, pixelLayout?: 'rgb' | 'rgbw' }",
        description:
          'The options on the channel itself. It claims pixelCount x channelsPerPixel channels from its offset and exposes a nested strip under its name. pixelLayout defaults to \'rgb\' (3 channels per pixel); set it to \'rgbw\' for 4, which adds the white argument to .fill() and .pixel() and gives you .white(v). Scalar channels before and after work normally, so a dimmer, a strobe and a pixel segment can live in one fixture.',
        example:
          "defineFixture('my-bar', {\n  name: 'Custom Bar', manufacturer: 'Generic', type: 'generic',\n  channelCount: 12,\n  channels: [\n    { offset: 0,  name: 'dim',    type: 'intensity' },\n    { offset: 1,  name: 'strobe', type: 'strobe' },\n    { offset: 2,  name: 'pixels', type: 'strip', pixelCount: 3 }, // ch 3-11\n    { offset: 11, name: 'mode',   type: 'control' },\n  ],\n})\nconst bar = fixture(100, 'my-bar')\nbar.dim(0.8)\nbar.pixels.fill(sine, 0, 0)\nbar.pixels.pixel(1, 1, 0, 0)",
      },
      {
        name: 'fixture library',
        signature: "open the panel's fixtures tab",
        description:
          'All four sources in one list, and the place you act on them: add a light to the scene, import a file, save a session fixture to this browser, export one as a .gobo-fixture.json file, delete one of yours, or share it, which opens a pre-filled GitHub page proposing it to the public library. Every fixture arriving from outside is schema-validated against size and type limits, and rejected if its id collides with a built-in. The search covers all of them at once and says where a result came from.',
      },
    ],
  },

  {
    category: 'output',
    title: 'stopping',
    blurb:
      "Ctrl+. and Ctrl+Space stop the clock. The stop action in settings decides what the rig does next, and whatever it is set to, a second press blacks out.",
    entries: [
      {
        name: 'blackout',
        signature: 'the default stop action',
        description:
          'Stops the clock and sends zeros to every channel except the ones that aim a moving head. The rig goes dark on the first press and the heads stay pointing where they are. That goes for heads patched with fixture(); gobo cannot tell that a channel set with ch() is a pan.',
      },
      {
        name: 'freeze last frame',
        also: ['pause', 'hold'],
        signature: 'for a stage you do not want dark',
        description:
          'Stops the clock and leaves the rig on whatever it was doing, so fixing something in the code does not black the stage out. Nothing is driven after that; the rig holds the last frame.',
      },
      {
        name: 'double stop',
        signature: 'ctrl+., then ctrl+. again',
        description:
          'Under freeze, pressing the key again puts every light out, and the status line offers it while something is still lit. Freeze on its own leaves no key that can darken the rig, because the clock is stopped and hush() needs a scene to run.',
      },
      {
        name: 'usb and universes',
        signature: 'one universe per DMX line',
        description:
          "A DMX line is one universe, so a USB box can only be handed one of them. Every call defaults to universe 0, so a scene only drives two if it names a second one, and if it does, a run over USB says which universes are not reaching the box. The connector sends every universe, so this only affects USB.",
      },
    ],
  },

  {
    category: 'welcome',
    title: 'coming from Strudel',
    blurb:
      "gobo runs Strudel's own pattern engine, so the language is the one you know: signals, mini-notation, method chains, curried changes. The output differs: a channel takes a level from 0 to 1 instead of a note, so Strudel's ideas about sound map to lighting ones, listed here.",
    entries: [
      {
        name: 'sounds → lights',
        signature: "s('bd')  →  fixture(1, 'rgb')",
        description:
          "A Strudel pattern plays a sound; a gobo pattern drives a light. Patch each light at the DMX address set on it, then give its channels patterns. There are no samples to load: fixtures are what a scene loads, from the fixtures tab or with defineFixture().",
        example: "const wash = fixture(1, 'dim-rgb')\nwash.color(blue)\nwash.dim('1 - 1 -')",
      },
      {
        name: 'notes → levels and colours',
        signature: "note('c e g')  →  '1 0.5 0'  ·  '<red blue>'",
        description:
          "A step is a level from 0 to 1, x for on, or a colour name where a colour is taken. A quoted string is mini-notation, as in Strudel, and - or ~ is a rest. It is a pattern wherever one is taken, .fast('<1 2>') included, and a chain can start on it: '1 - 1 -'.fadeOut(2).",
        example: "wash.dim('1 [1 1] - 0.5')\nwash.color('<red amber blue>')",
      },
      {
        name: 'scales → palettes',
        signature: "n('0 2 4').scale('C:major')  →  '0 1 2'.palette(warm)",
        description:
          "A scale is the set of notes a melody picks from; a palette is the set of colours a look picks from. .palette() turns numbers into its colours, wrapping past the end as a scale wraps into the next octave, and blending between two for a number in between.",
        example: "const warm = [amber, orange, red]\nwash.color('<0 1 2>'.palette(warm))\nwash.color(saw.slow(8).mul(3).palette('red amber white'))",
      },
      {
        name: 'gain, velocity → level',
        signature: '.gain(x)  ·  .velocity(x)',
        description:
          'Both scale the level, which is what they mean for a light: .velocity() is how a step is accented, and .echo() and .stut() come back dimmer each time.',
        example: "wash.dim('1 1 1 1'.velocity('1 0.5 0.7 0.3'))",
      },
      {
        name: 'attack, decay, release → fades',
        signature: '.fadeIn(beats)  ·  .settle(beats, level)  ·  .fadeOut(beats)',
        description:
          "Strudel shapes every note with an envelope; gobo shapes every step with a fade. fadeIn is attack, settle is decay to a sustain level, fadeOut is release: the tail a light keeps after its step. They take beats, so they follow the tempo. Strudel's own names (.attack .decay .sustain .release .adsr) work too, in seconds as Strudel means them.",
        example: "strb.dim('1 1 1 1'.settle(0.25))           // a flash per beat\npars.each('1 - - -'.fadeOut(2))            // a chase with tails",
      },
      {
        name: 'pan → across',
        signature: '.across(position)',
        description:
          "Strudel's stereo position, with the lights as the speakers: 0 is the first light in a group, 1 the last. A pasted .pan() does the same, except on a moving head, where .pan() is the head's own pan channel.",
        example: "pars.dim('1*8'.across(saw))   // one light walks the rig",
      },
      {
        name: 'all → the grand master',
        signature: 'all(mul(slider(1)))',
        description:
          "Strudel's all() changes every pattern that is playing. Here it changes every channel that makes light, which is a grand master: dimmers where a fixture has one, colour where it does not, and never pan, tilt or a wheel.",
        example: "all(mul(slider(1)))",
      },
      {
        name: 'jux → the two halves of a rig',
        signature: '.jux(change)',
        description:
          "Strudel's jux plays a changed copy in the right speaker. Across a group, the left half of the lights runs the pattern and the right half runs the change, so a chase can mirror across the room.",
        example: "pars.dim('1 - - -'.jux(rev))",
      },
      {
        name: '$: and labels → looks',
        signature: 'verse: { … }  ·  cue(verse, chorus)  ·  _verse:',
        description:
          "A named block is a look, like a cue on a desk, and cue() switches between them with the chips, alt+1…9, a MIDI program change, or a pattern of names. An underscore mutes a block or a line, as in Strudel, inside a look too. $: on a line runs it, and S$: solos it: the other labelled lines wait while it is there.",
        example: "verse: {\n  wash.color(blue)\n}\nchorus: {\n  wash.color(red)\n}\ncue(verse, chorus)",
      },
      {
        name: 'shared syntax',
        signature: 'sine.slow(4)  ·  .every(4, fast(2))  ·  setcpm(30)',
        description:
          "Signals work bare or called. Changes are curried values, as in Strudel: .every(2, off(0.25, mul(0.5))). A pattern can be given a name and chained later: const kick = '1 - - -', then kick.fast(2). Tempo: one cycle is one bar of four beats, so setcpm(30) is 120 BPM, and setBPM(120) says the same in a lighting desk's words. hush() takes everything dark. Ctrl+Enter or Alt+Enter runs, Ctrl+. or Alt+. stops.",
        example: "wash.dim(sine.slow(4))\nwash.dim('1 - 1 -'.every(4, fast(2)))",
      },
      {
        name: 'visuals',
        signature: '.roll()  ·  .wave()  ·  .punchcard()  ·  .spiral()',
        description:
          "Drawn beside the line, as Strudel's inline ones are, and spelled ._scope(), ._punchcard() and ._spiral() as well. There is no pianoroll, because a light has levels rather than notes: .roll() is the level drawn across the cycle.",
        example: "wash.dim(sine.slow(2).roll())",
      },
      {
        name: 'deliberate differences',
        signature: 'ctrl+space  ·  sound effects',
        description:
          "Ctrl+Space stops too: it is the same stop as Ctrl+., on a second key. Effects that only make sense for sound (room, delay, crush, speed) are ignored rather than refused, so a pasted pattern still runs.",
      },
    ],
  },

  {
    category: 'welcome',
    title: 'partial runs',
    blurb:
      "Ctrl+Enter runs the whole document. Ctrl+Shift+Enter runs only the edits in the block you point at, for when the rest of the file is not ready to go on stage. Settings can swap the two keys if you use the block run more.",
    entries: [
      {
        name: 'ctrl+shift+enter',
        signature: 'run only the edits in this block',
        description:
          'Takes the document that is currently running and applies only the edits inside your selection. With nothing selected it takes the run of non-blank lines around the cursor, which in a performance file is one look. Everything else on the rig carries on as it was.',
      },
      {
        name: 'run scope',
        signature: 'ctrl+enter commits everything',
        description:
          'A whole-document run already keeps other looks going: it never resets the clock and every control keeps its position, so re-running unchanged code changes nothing on the rig. The difference is what a keypress commits. With Ctrl+Enter, nudging a level in the lit look also sends the half-written look you are drafting for the next part of the set, as long as it parses.',
      },
      {
        name: 'broken lines elsewhere',
        signature: 'edits outside the block are not compiled',
        description:
          'The whole document compiles as one unit, so a half-typed line anywhere refuses the entire run, and the look that is up cannot change until the draft parses. A block run avoids that, because the line you are drafting is not in what gets compiled.',
      },
      {
        name: 'unrun edits',
        signature: 'a rule down the inside edge',
        description:
          "Every line edited since the live run carries a rule on its inside edge, and the status bar says how many edits are not running, so you can see where the buffer and the rig differ.",
      },
      {
        name: 'what runs',
        signature: 'always a whole document',
        description:
          'The engine always compiles a complete document: the last one that ran, plus your edits. The channel map is replaced whole, patching happens once, brightness is inferred across the whole rig, and hush() means blackout, the same as in a full run.',
      },
    ],
  },

  {
    category: 'patterns',
    title: 'choosing between patterns',
    blurb:
      "Switching written into the pattern, so the document describes everything the rig will do and nobody has to press anything. These choose between plain patterns you named; to switch between looks, use cue().",
    entries: [
      {
        name: '.pick',
        signature: '.pick([sparse, busy])',
        description:
          "Chooses between whole patterns using a pattern of indices. The indices are a pattern like any other, so <0 1 1 2> alternates per cycle, '0 1' switches twice a bar, and rand.range(0, 3).floor() picks at random. An index past the end clamps to the last pattern.",
        example:
          "const sparse = mini('1 0 1 0')\nconst busy   = mini('1 1 1 1')\nwash.red('<0 1 1 2>'.pick([sparse, busy]))",
      },
      {
        name: '.pickmod',
        signature: '.pickmod([sparse, busy])',
        description:
          'The same, except the index wraps instead of clamping, so counting past the end comes back round to the start. Useful when the index comes from a counter rather than from a written list.',
        example: "wash.red(run(5).pickmod([sparse, busy]))",
      },
      {
        name: '.pickSqueeze · .squeeze',
        signature: '.pickSqueeze([sparse, busy])',
        description:
          'Fits the whole chosen pattern into the step that chose it, so a whole pattern plays out inside one step rather than being sampled by it. Two names for one join, both Strudel\'s.',
        example: "wash.red('<0 1>'.pickSqueeze([sparse, busy]))",
      },
      {
        name: '.pickRestart · .pickReset',
        signature: '.pickRestart([sparse, busy])',
        description:
          'Starts the chosen pattern from its beginning each time it is picked, rather than letting it carry on from where it would have been. Restart moves the whole timeline; reset moves only this pattern.',
        example: "wash.red('<0 1>'.pickRestart([sparse, busy]))",
      },
      {
        name: 'pick and .pick',
        signature: 'pick(name) vs .pick(list)',
        description:
          "Two different things share the name. Bare pick('warm') is gobo's colour wheel, a control with a swatch beside it. Chained .pick([…]) is Strudel's chooser, described above. The dot tells them apart, and the chained form is the one Strudel's own documentation uses.",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'chases and fades',
    blurb:
      "What a desk's effects engine does, written as patterns. A pattern on a channel is a bump button until it is given a fade; a group runs it on every light, each a step later; and one fader can scale the lot. Everything here is a pattern, so it chains and stacks with the rest.",
    entries: [
      {
        name: '.fadeIn · .fadeOut',
        signature: '.fadeIn(beats) · .fadeOut(beats)',
        description:
          'How long each step takes to come up, and how long it keeps glowing after it ends. In beats, so they follow the tempo. A fade out is the tail that makes a chase look like one: the light the chase has left is still going out as the next comes up.',
        example: "wash.dim('1 - 1 -'.fadeIn(0.5))       // swells in\nwash.dim('1 - - -'.fadeOut(2))        // glows after the hit",
      },
      {
        name: 'a slow colour fade',
        signature: '.color(wave.palette([…]))',
        description:
          'A slow wave through a list of colours fades from one to the next and back. .slow(8) takes eight bars.',
        example: 'wash.color(sine.slow(8).palette([blue, magenta]))',
      },
      {
        name: '.clip · .legato',
        signature: '.clip(fraction) · .legato(fraction)',
        description:
          "How much of each step is lit, from its start: .clip(0.25) is a quarter. Strudel uses these for how long a note sounds; here it is how long a step stays on, so '1*8'.clip(0.25) is eight short flashes rather than a solid bar. A fade out after it starts where the flash ends.",
        example: "strb.dim('1*8'.clip(0.25))              // eight short flashes\npars.each('1 - - -'.clip(0.5).fadeOut(2))   // a short hit with a tail",
      },
      {
        name: '.settle',
        signature: '.settle(beats, level = 0)',
        description:
          'Each step hits full and falls to a level over this many beats, then holds there while the step lasts. With no level every step is a flash, which is how a strobe that has no strobe channel is played.',
        example: "strb.dim('1 1 1 1'.settle(0.25))          // a flash per beat\nwash.dim('1 - 1 -'.settle(0.5, 0.3))     // hit, then hold at 30%",
      },
      {
        name: 'chase: .each',
        signature: 'group.each(pattern, spread = 1)',
        description:
          "Every light in the group runs the pattern, each a step later than the one before: a phase spread. It goes from the first light to the last, and backwards with a minus sign, as in .each(pattern, -1). The steps add up to spread cycles across the group. Set a colour first and the chase runs in it.",
        example: "pars.color(amber)\npars.each('1 - - -'.fadeOut(2))        // a chase with tails\npars.each(sine.slow(4), 4)             // a slow wave",
      },
      {
        name: 'a colour chase',
        signature: ".each('<red amber blue>') · .each(pattern.palette(warm))",
        description:
          "A pattern of colours instead of levels chases the colour: every light takes the colour the pattern has, a step later than the one before. A palette rolls along a strip the same way.",
        example: "pars.each('<red amber blue>')                     // each light a step behind\nstrip.each(saw.slow(4).mul(3).palette(warm), 2)  // a palette rolling along",
      },
      {
        name: 'position: .across',
        signature: '.across(position)',
        description:
          'Places each step at a position along a group, 0 the first light and 1 the last, shared between neighbours in between. A pattern of positions moves it.',
        example: "pars.dim('1*8'.across(saw))               // one light walks the rig\npars.dim('1*16'.across(rand).fadeOut(1)) // sparkle with tails",
      },
      {
        name: 'fanning heads: .fan',
        signature: 'heads.pan(pattern.fan(width))',
        description: 'A group of heads spread out around a centre position, which can move. On a dimmer it grades the brightness along the rig instead.',
        example: "const heads = group(head1, head2, head3, head4)\nheads.pan(sine.slow(8).range(0.3, 0.7).fan(0.4))\nheads.tilt('0.5'.fan(0.2))",
      },
      {
        name: 'split rig: .jux',
        signature: '.jux(change)',
        description: 'The left half of a group runs the pattern and the right half runs it changed.',
        example: "pars.dim('1 - - -'.jux(rev))              // mirrored across the room",
      },
      {
        name: 'palette colours: .palette',
        signature: '.palette(colours)',
        description:
          'Numbers pick colours: 0 the first, wrapping past the end, blending between two. The result goes to .color().',
        example: "const warm = [amber, orange, red]\nwash.color('<0 1 2>'.palette(warm))   // one colour a bar",
      },
      {
        name: 'grand master: all',
        also: ['all lights', 'every light'],
        signature: 'all(change)',
        description:
          'A change for every light at once, after the rest of the scene. all(mul(slider(1))) is a grand master fader: it scales the dimmers, or the colour where there is no dimmer, and never moves a head.',
        example: 'all(mul(slider(1)))',
      },
    ],
  },

  {
    category: 'patterns',
    title: 'looks',
    blurb:
      "One file is one performance, and a look inside it is a block with a name, verse: { … }, like a cue on a desk. cue() is how you change which one is live without editing the file, with a chip under the editor, a key, or a button on a controller.",
    entries: [
      {
        name: 'cue',
        signature: 'cue(verse, chorus, breakdown)',
        description:
          "A look is a block with a name, the way a desk has a cue: everything inside it is what the rig does while that look is up. cue() offers the looks it is given and runs whichever one is selected, with a chip for each under the editor, alt+1…9, or a MIDI program change (for pads that send notes, see pads()). The chip reads the block's name, so the label and the code cannot drift apart. An underscore in front of a name (_verse:) mutes the block, as in Strudel, without commenting it out. Returns the name it ran.",
        example:
          "const wash = rgbStrip(1, 8)\n\nverse: {\n  wash.color(blue)\n}\nchorus: {\n  wash.color(red)\n}\nbreakdown: {\n  wash.mono(pulse(4))\n}\n\ncue(verse, chorus, breakdown)",
      },
      {
        name: 'pattern selectors',
        signature: 'cue(verse, chorus, selector)',
        description:
          "A selector after the looks makes the switch part of the scene. It is read every frame, so the look changes without the document being evaluated again. Give it a pattern of names or indices, or a live control. A number is an index and wraps, so a fader between looks is declared with a range: slider('look', 0, 2, { step: 1 }).",
        example:
          "const wash = rgbStrip(1, 8)\n\nverse: {\n  wash.color(blue)\n}\nchorus: {\n  wash.color(red)\n}\n\ncue(verse, chorus, '<verse chorus chorus verse>')",
      },
      {
        name: 'cue bar with a selector',
        signature: 'names only, no lit chip',
        description:
          "When the scene chooses its own look, no single look is up, so no chip is lit and none can be pressed; the bar says 'chosen by the scene' and lists the names. A lit chip there would show one look while the pattern moves between them.",
      },
      {
        name: 'unselected looks',
        signature: 'switching, not layering',
        description:
          "Every look is run, and each channel any of them drives gets one value that resolves whichever look the selector names. A channel one look drives and another leaves alone goes back, while the other is up, to what a line outside the looks set it to, or to zero if none did. Two looks that both want a control need one name each, because with a selector both are run.",
      },
      {
        name: 'picking a look',
        signature: 'a chip, alt+1..9, or a program change',
        description:
          "Every look gets a chip on the cue bar under the editor, numbered. Click it, or press alt and its number (a bare digit would type into the scene). A MIDI controller sends program change N for look N+1, which is the message desks and pad controllers already send for 'recall', so a hardware button works with no mapping. The bar is hidden in a file that does not call cue().",
      },
      {
        name: 'switching looks',
        signature: 'the file runs again',
        description:
          "Which look runs is decided when the file runs. A chip, key or program change runs the file again with that look selected; a selector in cue() switches without a re-run. No gap shows on the rig: a run stages the whole scene and swaps it in at a tick boundary, so the rig holds the old look until the new one is complete. Your document is not edited or reformatted.",
      },
      {
        name: 'failed looks',
        signature: 'the rig holds, the selection goes back',
        description:
          "If the look you picked throws, the run is discarded, the rig stays as it was, and the selection returns to the look that is lit, so the cue bar, the rig and the next run all agree. The error names the line.",
      },
      {
        name: 'selection across runs',
        signature: 'like a slider position',
        description:
          "Re-running the file does not reset which look is up, so you can keep editing during a show. Rename the selected look and it falls back to the first rather than going dark; rename it back and the selection returns.",
      },
    ],
  },

  {
    category: 'viz',
    title: 'live outlines',
    blurb:
      "The one decoration that is always on. On every tick it outlines the mini-notation tokens that reached a channel. It changes nothing in the output and needs nothing chained: run a scene with a quoted pattern or mini() in it and the outline moves along the string.",
    entries: [
      {
        name: 'playhead in the code',
        signature: 'which step fired',
        description:
          "With sound you hear which step is playing. With light you are watching the rig, so finding the token that fired means counting through the string. The outline marks the token while it fires.",
        example:
          "const bar = rgbStrip(1, 8)\nbar.red('1 - 1 - 0 0 1 -')",
      },
      {
        name: 'outlined tokens',
        signature: "tokens inside a quoted pattern or mini('…')",
        description:
          "A token is outlined when a value it produced was written to a channel above zero on that tick. A rest, a zero, and a token inside a pattern nothing is listening to stay plain, so a string that lights nothing shows no outline. Two channels driven by one token outline it once; several patterns running at once each outline their own step.",
        example:
          "const bar = rgbStrip(1, 8)\nbar.red('1 - 1 -')\nbar.blue('0 1 0 1')",
      },
      {
        name: 'supported strings',
        signature: "'1 0 1 0' or mini('1 0 1 0'), not mini(someString)",
        description:
          "The offsets come from reading the source, so the string has to be written where it is used: in a setter, at the start of a chain, in mini(), or among the arguments of a pattern function such as stack(), cat(), .fast() or .pick(). A string held in a variable, one carrying a backslash escape, a chase and the pattern that chooses a look in cue() get no outline, and the scene runs normally.",
      },
    ],
  },

  {
    category: 'viz',
    title: 'pattern viz',
    blurb:
      "Opt-in per-pattern editor decorations. Chain one onto any pattern and the line shows what it is doing. Every method returns the pattern unchanged, so the output is unaffected and you can chain several: two calls put two views on the line, side by side.",
    entries: [
      {
        name: '.flash',
        also: ['blink', 'blinking', 'bump'],
        signature: "sine.fast(2).flash()",
        description:
          "Pulses the editor line's background on each rising edge above mid-scale. Best for anything with a clear on/off shape: beats, strobes, square waves. It fades over about 170 ms, and a level that stays high does not pulse again.",
        example: 'spot.dim(square.fast(1).flash())',
      },
      {
        name: '.glow',
        signature: 'sine.slow(4).glow()',
        description:
          "Left-to-right background rail whose intensity tracks the pattern's current value 0..1. Best for slow, smooth patterns such as sines and envelopes.",
        example: 'washA.red(sine.slow(4).range(0, 0.9).glow())',
      },
      {
        name: '.wave',
        signature: 'sine.slow(6).wave()',
        description:
          "The oscilloscope: a sparkline at the end of the line showing the last second or so of values as they went past. Best for anything continuous, where you are checking the shape of the curve. Like .viz('wave') but attached to one pattern rather than a whole fixture.",
        example: 'washA.white(sine.slow(6).range(0, 0.4).wave())',
      },
      {
        name: '.roll',
        signature: "'1 - 1 -'.roll()",
        description:
          "The bar drawn as blocks: every event of the current cycle laid left to right, block height by level, with the playhead sweeping across. It shows structure the wire does not carry: '1@3 0.2' draws as one long block and a short one, where the light only sees levels.",
        example: "wash.red('1 - - -  - - 1 -'.roll())",
      },
      {
        name: '.punchcard',
        signature: "'1(3,8)'.punchcard()",
        description:
          'The bar as a fixed grid of sixteen cells, filled where a hit covers them, with the current cell outlined. Reads rhythm at a glance, and holds its shape between patterns so two lines can be compared by eye. A held event fills every cell it spans, not just the one it starts in.',
        example: "strb.strobe('1(5,16)'.punchcard())",
      },
      {
        name: '.spiral',
        signature: "'1 - 1 -'.spiral()",
        description:
          'The bar wound round twice, with the playhead sweeping it. Compact, and cyclical the way the bar is: a pattern that lines up with the bar makes a shape that stays still, and one that drifts visibly turns.',
        example: "wash.blue('1(3,8)'.spiral())",
      },
      {
        name: '.spectrum',
        signature: 'sine.fast(8).spectrum()',
        description:
          'Which rates the recent values are moving at: a fast strobe puts a peak on the right, a slow swell sits on the left. Useful for checking a strobe is running at the rate you meant. It analyses the values on this channel; gobo has no audio.',
        example: "wash.dim('1*8'.clip(0.5).spectrum())",
      },
      {
        name: 'stacking views',
        signature: 'chain as many as you like',
        description:
          'Each call is matched to its own widget, so chaining several puts several views on the line in the order written.',
        example: "wash.red('1 - - -'.roll().punchcard().spectrum())",
      },
    ],
  },

  {
    category: 'controls',
    title: 'live controls',
    blurb:
      'A value with a handle on it. Declaring one puts a slider at that point in the source. Dragging it moves the light immediately, with nothing re-evaluated, and letting go writes the new number into the code.',
    entries: [
      {
        name: 'slider',
        signature: "slider(value, min = 0, max = 1, step?)  ·  slider(name, min, max, opts?)",
        description:
          "Returns a pattern whose value is whatever the handle is at. Strudel's form, slider(0.8), starts at that value and puts its handle on that line; it is named slider 1, slider 2 and so on in order. The named form, slider('level'), labels the handle with the name. It is read on every tick, so dragging changes a number without rebuilding the scene, which matters during a show, where a re-run can show as a seam.",
        example:
          "spot.dim(slider(0.8))              // a handle on this line, starting at 0.8\nconst level = slider('level')\nwash.dim(level)",
      },
      {
        name: 'ranges and steps',
        signature: "slider(name, min, max, { step, start })  ·  slider(name, { step, start })",
        description:
          "min and max set the range, step quantises it (omit for continuous), and start is the opening position. A slider is a pattern, so it chains (.range(), .mul()) and can be handed to a method: .fast(slider(1, 1, 8)) puts a rate on a fader. Two named sliders sharing a name throw, because they would share one position and fight over it.",
        example:
          "const level = slider('level', 0, 1, { step: 0.05, start: 0.3 })\nspot.dim(level)\n\nconst warmth = slider('warmth')\nwash.white(warmth)",
      },
      {
        name: 'kept positions',
        signature: 'across re-evaluation',
        description:
          'A control you have moved keeps its position when the scene is run again, so editing a line further down does not throw away a level you set by hand. Letting go of a slider writes its position into the code: the number in slider(0.5), or the start of a named one. The scene then comes back at that level from a file or a link. Undo puts the old number back, and the next run takes it. A named slider with no start keeps its position by name, and nothing is written.',
      },
      {
        name: 'midi',
        signature: 'midi(cc, { channel, start = 0 })',
        description:
          'A fader or a knob on a MIDI controller. To find its number, write midi(), leave the cursor between the brackets and move the fader: the number fills itself in. Run the scene and the light follows the fader from then on. It goes from 0 to 1, on any MIDI channel unless you name one, and sits at start until the fader has moved. The first scene that uses MIDI turns it on, and the browser asks once. Everything you touch is also listed under inputs on the outputs page, and a click there writes it into the scene.',
        example:
          "const level = midi(74)\nspot.dim(level)\n\nconst warmth = midi(1, { channel: 2, start: 0.5 })\nwash.red(warmth)",
      },
      {
        name: 'pad',
        signature: 'pad(note, { toggle, fade, channel })',
        description:
          'A pad or a key on a MIDI controller. The light is on while the pad is held, as bright as it was hit. fade: 2 lets it go out over two seconds after you let go. toggle: true makes it a switch: one hit on, the next one off. The number fills itself in when you hit the pad with the cursor between the brackets. A pad held as its controller is unplugged lets go.',
        example:
          "strb.strobe(pad(36))\nwash.dim(pad(37, { fade: 2 }))\nspot.dim(pad(38, { toggle: true }))",
      },
      {
        name: 'pads',
        signature: 'pads(...notes)',
        description:
          'Which of these pads was hit last, counting from 0. It chooses for whatever takes a number, so a row of pads can switch the looks in cue(), or the colours in pick().',
        example:
          "verse: {\n  wash.color(blue)\n}\nchorus: {\n  wash.color(red)\n}\ncue(verse, chorus, pads(36, 37))",
      },
      {
        name: 'midi clock',
        signature: 'outputs panel · inputs · follow the clock',
        description:
          'The lights can take their tempo and their beat from other gear: a DJ mixer, Ableton, a drum machine, or a Strudel tab sending MIDI clock. Turn on midi in, then follow the clock. The top bar says midi clock while it does, and setcpm(), tap and the tempo field wait. Ableton and most sequencers also say when the song starts, so the bars line up by themselves. A mixer usually sends the beat and not the bar: press sync in the top bar on the one. If the clock stops, gobo carries on at the last tempo.',
      },
    ],
  },

  {
    category: 'viz',
    title: 'fixture viz',
    blurb:
      'Opt-in per-fixture editor visualisations. Chain .viz(kind) onto a fixture or strip and a live widget appears at the end of that line, driven from the current DMX buffer at ~60fps. Nothing happens until you add a .viz() call.',
    entries: [
      {
        name: '.viz',
        signature: ".viz(kind, kind, …)",
        description:
          "Attach one or more inline widgets to this fixture. Kinds: 'color' (mixed-output swatch), 'wave' (scrolling intensity scope), 'meter' (vertical bar), 'strip' (row of mini pixels, for rgbStrip). Multiple kinds stack side by side. Returns the fixture so you can keep chaining.",
        example:
          "const washA = fixture(1, 'rgbw').viz('color')\nconst spot  = fixture(9, 'dim').viz('wave', 'meter')\nconst strip = rgbStrip(12, 10).viz('strip')",
      },
      {
        name: 'color',
        signature: ".viz('color')",
        description:
          "Mixed-output colour swatch. Adds up the colour channels, scales them by the dimmer and glows at the result. A light with only a dimmer is drawn white. Best for wash fixtures.",
      },
      {
        name: 'wave',
        signature: ".viz('wave')",
        description:
          "Mini scrolling oscilloscope. Plots the fixture's dominant intensity over the last ~1 second. Best for dimmer and strobe fixtures, where the shape of the modulation matters: square, sine, saw.",
      },
      {
        name: 'meter',
        signature: ".viz('meter')",
        description:
          'Vertical bar showing current intensity 0-100%. Compact enough to put many fixtures on adjacent lines without eating horizontal space.',
      },
      {
        name: 'strip',
        signature: ".viz('strip')",
        description:
          'Row of tiny pixel dots, one per rgbStrip pixel, each showing its current RGB colour. Only makes sense for rgbStrip; on a regular fixture it renders an empty row.',
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'generic helpers',
    blurb:
      'Every fixture instance, built-in or user-defined, has these helpers in addition to per-channel setters. The same call works whether the fixture has a master dimmer, RGB, RGBW, or an embedded strip.',
    entries: [
      {
        name: '.color',
        signature: '.color(r, g, b [, w])',
        description:
          'Set red / green / blue (and optionally white) in one call. Channels absent on the fixture are silently skipped so the same line works on rgb, rgbw, dim-rgb, dim-rgbw, and moving heads that mix red, green and blue. Each argument can be a constant 0..1 or a pattern.',
        example:
          "wash.color(1, 0, 0)              // red\nwash.color(1, 0, 0, 0.3)         // RGBW: red + a touch of white\nwash.color(sine, 0, cosine)  // animated",
      },
      {
        name: '.off',
        signature: '.off()',
        description:
          "Zero every light-emitting channel and every pixel of any embedded strip. A channel counts as emitting if its type is 'intensity', or its name is a colour role (red, warm, uv, amber, cw …), so a warm/cold blinder goes dark like anything else. A cyan, magenta and yellow head goes dark on its dimmer, with the colour flags left in place. Channels that steer or shape (pan, tilt, focus, a slotted wheel) are left alone, so a blackout does not lose your aim. A fixture with nothing to darken throws rather than quietly doing nothing.",
        example: 'wash.off()',
      },
      {
        name: '.full',
        signature: '.full()',
        description:
          'Drive every light-emitting channel to 1, by the same rule as .off(). On dim-RGB(W) fixtures this brings the dimmer and every colour channel up together.',
        example: 'wash.full()',
      },
      {
        name: '.set',
        signature: '.set(channelName, value)',
        description: 'Set any scalar channel by name. Useful when a channel name clashes with something else, or for less common channels that don\'t have a convenience method.',
        example: "head.set('zoom', 0.5)",
      },
      {
        name: '.channels',
        signature: '.channels()',
        description: 'List the channel names exposed by this fixture.',
        example: 'console.log(wash.channels())',
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'grids',
    blurb:
      'A pixel wash is usually a rectangle. Tell a strip how wide it is and it can be addressed by position.',
    entries: [
      {
        name: 'columns',
        signature: 'rgbStrip(start, count, uni, { columns })',
        description:
          "Declare how many pixels make up a row and the strip becomes a grid: width, height, pixelXY, row, column and eachXY all start working. Without it a strip is a single row, and those same methods still work on it. Declare it on a fixture's strip channel instead and the shape travels with the fixture, so scenes never repeat it.",
        example:
          "const grid = rgbStrip(1, 48, 0, { columns: 12 })   // 12 across, 4 down\ngrid.width   // 12\ngrid.height  // 4\n\n// or on the fixture, so scenes never repeat the shape:\n// { name: 'pixels', type: 'strip', pixelCount: 48, pixelLayout: 'rgb', columns: 12 }\n// then reach it as wash.pixels",
      },
      {
        name: 'serpentine',
        signature: '{ columns, serpentine: true }',
        description:
          'A matrix folded out of one strip has its odd rows wired backwards, so grid x = 0 is physically the last pixel of that row. Nothing in the channel count reveals this, so the fixture has to say. Get it wrong and every other row is mirrored, which only shows up on the hardware.',
        example: 'const bar = rgbStrip(1, 32, 0, { columns: 8, serpentine: true })',
      },
      {
        name: 'origin',
        signature: "{ origin: 'bottom-right' }",
        description:
          "Which physical corner DMX pixel 0 sits in. Default is 'top-left', the way an image is read, but plenty of fixtures scan the other way: a cheap matrix strobe can start at the bottom right and run right to left then upward. Declare the corner and the whole API stays in picture terms, so (0, 0) is the top left on every fixture whatever its wiring does. A single row uses only the horizontal half, so 'top-right' is how you reverse one.",
        example:
          "// 48 pixels wired from the bottom right, right to left, then upward\n{ name: 'pixels', type: 'strip', pixelCount: 48, pixelLayout: 'rgb',\n  columns: 12, origin: 'bottom-right' }",
      },
      {
        name: 'picture order',
        signature: '.pixel(i) and .each() too',
        description:
          'Origin and serpentine apply to every way of addressing a strip, not just pixelXY. Counting with .pixel(i) or walking with .each() runs along the top row of the picture and continues onto the next, so a left-to-right chase reads left to right on the light even when the wire runs the other way. With the default origin and no serpentine, picture order and wire order are the same.',
        example:
          "seg.each(mini('1 - - -'))   // sweeps left to right on the light",
      },
      {
        name: 'mono strips',
        signature: "pixelLayout: 'mono'  ·  monoStrip(start, count)",
        description:
          "A segmented white strobe strip, a bar of plain dimmers, a row of single-colour cells: one channel each, no colour to mix. It carries the same geometry as the colour strips, so a chase written for one works here, with a level in place of the colour.",
        example:
          "const seg = monoStrip(147, 8)         // eight white strobe segments\nseg.fill(0.5)\nseg.each(mini('1 - - -'))",
      },
      {
        name: '.pixelXY / .row / .column',
        signature: '.pixelXY(x, y, …)  ·  .row(y, …)  ·  .column(x, …)',
        description:
          'Address by position instead of index. x runs left to right, y top to bottom, both 0-indexed. Value shapes are the same as .pixel(): a level, or the full colour. A position outside the grid throws rather than wrapping onto the wrong pixel.',
        example:
          "grid.pixelXY(3, 1, 1, 0, 0)   // column 3, row 1, red\ngrid.row(0, 1, 1, 1)          // top row white\ngrid.column(11, 0, 0, 1)      // last column blue",
      },
      {
        name: '.eachXY',
        signature: '.eachXY(pattern, across = 1, down = 0)',
        description:
          "each() for when the shape matters. Every pixel runs the pattern, later the further across and down it is: across is how many cycles the steps add up to over the width, and down over the height. That is a sweep across the columns, a wipe down the rows, or a diagonal, with no arithmetic on positions.",
        example:
          "grid.eachXY(sine.slow(4))            // sweep across\ngrid.eachXY(sine.slow(2), 0, 1)      // wipe down\ngrid.eachXY(sine, 1, 1)              // corner to corner",
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'wheels and slots',
    blurb:
      'A moving head picks its colour, gobo and prism by driving one channel into a documented range. Name those ranges once and scenes read in words.',
    entries: [
      {
        name: 'slots',
        signature: "{ name: 'color', type: 'color', slots: [ … ] }",
        description:
          "Declare the named positions on a selector channel. Each slot is a name plus either a single value or the from/to range the manual quotes. gobo aims at the middle of a range, because hardware often treats a boundary as belonging to the neighbouring slot.",
        example:
          "{ offset: 3, name: 'color', type: 'color', slots: [\n  { name: 'open',  value: 0 },\n  { name: 'red',   from: 10, to: 19 },\n  { name: 'blue',  from: 20, to: 29 },\n] }",
      },
      {
        name: 'picking a slot',
        signature: "head.color('red')",
        description:
          'The setter takes a slot name as well as a level. Names match regardless of case, spaces, hyphens and underscores. A name the channel does not have throws and lists the ones it does. A raw DMX number still works if you want one. On a light whose only colour is a wheel, .color(red) and .color(1, 0, 0) pick the slot named for the nearest colour, so one line can colour a row of wheels and LED pars together.',
        example:
          "head.color('red')\nhead.gobo('dots')\nhead.prism('3-facet')\nconsole.log(head.slots('color'))   // list them",
      },
      {
        name: 'stepping through slots',
        signature: "head.color(mini('<red blue green>'))",
        description:
          'A pattern of slot names works too, so a wheel can change per bar or per step like anything else. Unknown names in a pattern read as 0 and are reported once to the console rather than every frame.',
        example:
          "head.color(mini('<red blue green>'))       // one per bar\nhead.gobo(mini('open dots open star'))     // four per bar",
      },
      {
        name: 'slots and blackout',
        signature: 'off() and full() skip it',
        description:
          'A channel carrying slots selects rather than emits, so .off() and .full() leave it where it is, as they leave pan and tilt. A blackout kills the output without spinning your colour wheel to whatever sits at 255.',
        example: "head.color('red')\nhead.full()   // dimmer to full, wheel still on red",
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'screen light',
    blurb:
      'A fixture with no DMX address. It claims a strip of the page and runs from the same patterns as everything else, so a look can be written and watched with no hardware in the room.',
    entries: [
      {
        name: 'screen',
        signature: 'screen(pixels = 1, { columns, label, background })',
        description:
          'With no arguments it is one colour wash: a rectangle that takes a colour. Give it a pixel count and it is a strip, add columns and it is a grid, addressable with pixelXY and eachXY like a physical pixel wash. It answers every strip method, so a chase written for hardware runs on it unchanged.',
        example:
          "const room = screen()\nroom.fill(sine.slow(4), 0, cosine.slow(4))\n\nconst wall = screen(48, { columns: 12, label: 'wall' })\nwall.eachXY(sine.slow(4))",
      },
      {
        name: 'the page as a light',
        signature: 'screen(1, { background: true })',
        description:
          'The page behind the code takes the colour, so in minimal view the whole screen is the light: a laptop on stage, or a projector pointed at a wall. It is one wash and one per scene, and it takes over from the black background setting while the scene runs. Code keeps a dark shadow so it stays readable over bright colours.',
        example: "const page = screen(1, { background: true })\npage.color(blue)\npage.each('1 - - -'.fadeOut(2))",
      },
      {
        name: 'how it renders',
        signature: 'same setters, same patterns',
        description:
          'It renders from an ordinary DMX universe well above anything a rig uses, so nothing in the engine treats it specially and it can go into a group() beside hardware fixtures and be driven by one each(). It takes columns but not origin or serpentine: those describe how a strip is wired, and a screen has no wiring.',
        example:
          "const rig = group(washA, screen(8))\nrig.each(sine.slow(4))",
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'groups',
    blurb:
      'Several fixtures, strips and pixels addressed as one. A group answers the same verbs a fixture does, so a line written for one par works across a whole rig unchanged.',
    entries: [
      {
        name: 'group',
        signature: 'group(member, member, …)',
        description:
          "Takes fixtures, strips, a fixture's .pixels, other groups, and a list of any of them. Members keep the order you write them in, which is the order .each() walks. Every channel a member has is a setter on the group too, so rig.strobe('1 0') and rig.zoom(0.5) work. A role a member does not have is skipped, so one line covers a mixed rig; a role no member has is an error.",
        example:
          "const rig = group(washA, washB, bar.pixels)\nrig.red(sine.slow(4))\nrig.color(1, 0, 0)\nrig.off()",
      },
      {
        name: 'many lights with a loop',
        signature: 'for (let i = 0; i < 16; i++) pars.push(fixture(…))',
        description:
          'A loop writes the patch lines for a big rig. i counts from 0, so 1 + i * 7 is the address of each light in a row of 7-channel ones. A light has to fit inside its universe: 73 of these fill one, and the third number in fixture() is the universe. Put the list in a group and it is one instrument. The advanced scenes do it with 22 lights and with 432 pixels.',
        example:
          "const pars = []\nfor (let i = 0; i < 16; i++) pars.push(fixture(1 + i * 7, 'par-rgbw-7ch'))\nconst row = group(pars)\nrow.color(blue)\nrow.each('1 - - -'.fadeOut(2))",
      },
      {
        name: 'member count',
        signature: 'rig.size',
        description:
          'A fixture is one element however many channels it has. A strip is one element per pixel. So pass the fixture to move it as a unit, and pass its .pixels to move the pixels. Nested groups flatten.',
        example:
          "group(washA, washB, rgbStrip(21, 4)).size   // 6: two pars and four pixels",
      },
      {
        name: '.each',
        signature: '.each(pattern, spread = 1)',
        description:
          "Run one gesture across the whole group in order: every light runs the pattern, each a step later than the one before, which is what a desk calls a phase spread. The steps add up to spread cycles across the group, one bar by default, so a slow pattern often wants a spread to match its length. A negative spread runs it from the last light to the first. It is the same on a strip, so a chase written for one strip works across a rig of mixed fixtures. The pattern is a level; colour stays wherever .color() put it.",
        example:
          "const rig = group(washA, washB, bar.pixels, strip)\nrig.each(sine.slow(4), 4)                  // one ramp, whole rig\nrig.each(mini('1 - - -').fadeOut(2))       // a chase with tails",
      },
      {
        name: 'mixed rig brightness',
        signature: 'group.dim(v) · group.each(v)',
        description:
          "A number from .dim() or .each() means brightness, and each element expresses that its own way: a fixture with a dimmer moves the dimmer and keeps its colour, and a fixture without one, a pixel bar included, scales the colour and white, amber or uv it already has. With nothing set it comes up white. A pixel does the same. So a fade across a mixed rig keeps every light's colour.",
        example:
          "washA.color(1, 0, 0)                 // dim-rgb par, red\nconst pair = group(washA, bar.pixels)\npair.dim(0.5)                       // half-bright, still red\npair.each('1 - - -')                // the same, one light after another",
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'built-in fixture catalogue',
    blurb:
      'Short ids: fixture(1, \'rgbw\'). The longer generic-* ids resolve to the same definitions as aliases, so scenes that use them still run.',
    entries: [
      {
        name: 'dim',
        signature: '.dim(v)',
        description: 'Single-channel dimmer: tungsten par, smoke machine, UV flood.',
      },
      {
        name: 'rgb',
        signature: '.red(v)  .green(v)  .blue(v)',
        description: '3-channel RGB PAR, no dedicated dimmer. Use .color(r,g,b) for the common path.',
      },
      {
        name: 'rgbw',
        signature: '.red(v)  .green(v)  .blue(v)  .white(v)',
        description: '4-channel RGBW. Dim by modulating the colour channels directly, or call .full() / .off().',
      },
      {
        name: 'rgba',
        signature: '.red(v)  .green(v)  .blue(v)  .amber(v)',
        description: '4-channel RGBA. Amber takes the role of W on some fixtures, giving better warm tones.',
      },
      {
        name: 'dim-rgb',
        signature: '.dim(v)  .red(v)  .green(v)  .blue(v)',
        description: '4-channel with a master dimmer on top of RGB.',
      },
      {
        name: 'dim-rgbw',
        signature: '.dim(v)  .red(v)  .green(v)  .blue(v)  .white(v)',
        description: '5-channel with master dimmer plus RGBW.',
      },
      {
        name: 'moving-head-basic',
        signature: '.pan  .tilt  .dim  .strobe  .red  .green  .blue  .white',
        description: '8-channel moving head. Pan/tilt are 0..1 over full travel.',
      },
      {
        name: 'moving-head-spot',
        signature: '.pan  .panFine  .tilt  .tiltFine  .speed  .dim  .strobe  .zoom  .gobo  .colorWheel  .prism  .focus',
        description: '12-channel moving head spot. .pan() and .tilt() set the fine channels too, so a slow move is smooth: 65536 steps instead of 256. Write .panFine() yourself and it stays yours. Its colours are on a wheel, so set them with .colorWheel(): it has no red, green or blue for .color() to mix.',
      },
      {
        name: 'strobe',
        signature: '.dim(v)  .strobe(v)',
        description: '2-channel strobe. .dim is overall brightness, .strobe is flash rate.',
      },
    ],
  },

  {
    category: 'fixtures',
    title: 'low-level dmx',
    blurb:
      "Direct channel addressing. Use these when a fixture abstraction isn't worth it.",
    entries: [
      {
        name: 'ch',
        signature: 'ch(channel, value)',
        description: 'Set a channel on universe 0, the same universe fixtures patch to. 1-indexed (1-512).',
        example: 'ch(1, sine.slow(2))',
      },
      {
        name: 'uni',
        signature: 'uni(universe, channel, value)',
        description: 'Set a channel on a specific universe.',
        example: 'uni(2, 10, 0.8)',
      },
      {
        name: 'dim',
        signature: 'dim(channel, value)',
        description: 'Alias for ch(). Reads nicely when the channel is a dimmer.',
        example: 'dim(9, square.fast(1))',
      },
      {
        name: 'rgb',
        signature: 'rgb(startChannel, r, g, b)',
        description: 'Shortcut for 3 consecutive channels.',
        example: 'rgb(1, sine, 0, cosine.slow(3))',
      },
    ],
  },

  {
    category: 'patterns',
    title: 'effects',
    blurb:
      "Higher-level scene recipes exposed as methods on strip / pixel instances. Call them the same way you'd call any other strip method (.fill, .pixel, etc.).",
    entries: [
      {
        name: 'pick',
        signature: "pick(name, { start })",
        description:
          'A colour with a wheel behind it. The name labels it and stores the colour, so a colour chosen during a show survives an edit. A swatch appears beside the call, and clicking it opens a wheel: hue around the disc, saturation out from the middle, brightness on the bar beside it. Arrow keys work, and Escape closes it. Its components are read live, so turning the wheel moves the rig without re-running the scene. It is a colour value, so it reaches every call that takes one. start is the opening colour, written without quotes.',
        example: "const warm = pick('warm', { start: amber })\nwash.color(warm)\nstrip.fill(warm)\nstrip.chase(warm)",
      },
      {
        name: 'colours',
        signature: 'red · orange · amber · yellow · green · cyan · blue · purple · magenta · pink · white · coral · peach · gold · lime · mint · teal · sky · indigo · violet · lavender · rose',
        description:
          'A colour is a value. Two ways to say one: a predefined name from this list, or a mix of three numbers from 0 to 1. Both reach every call that takes a colour. In quotes a name is mini-notation, as in Strudel, so \'red\' is red and \'<red blue>\' changes each bar; a word that is not a colour is named when the scene runs. The names from coral on can also be used for something else in a scene, as in const gold = fixture(1, \'rgb\'). White here is the r,g,b mix; on a fixture with a dedicated white emitter, use .full() to light every emitter. Slot names on a wheel stay quoted, because they are the manufacturer\'s labels for mechanical positions rather than colours you can mix.',
        example: 'wash.pixels.chase(red)\nwash.color(1, 0.4, 0)\nwash.pixels.chase(1, 0.4, 0, { cycles: 2 })',
      },
      {
        name: '.stut · .linger · .when',
        signature: '.stut(n, feedback, time) · .linger(fraction) · .when(pattern, change)',
        description:
          'Three methods from Strudel\'s Pattern. .stut repeats n times, each dimmer than the last, which is an echo that decays. .linger repeats the first fraction of a cycle for the whole cycle, a hold or a stutter. .when applies a transformation only on cycles where its test passes, so a scene can change every fourth bar without a second pattern.',
        example:
          "wash.dim(flash().stut(4, 0.6, 0.125))\nwash.dim(mini('1 - 0.5 -  0.2 - - -').linger(0.5))\nwash.dim(sine.when(mini('<1 0 0 0>'), fast(4)))",
      },
      {
        name: 'hush · setcps · setcpm',
        signature: 'hush() · setcps(cps) · setcpm(cpm)',
        description:
          "hush() takes everything dark from inside the scene, dropping every channel it has driven. setcps and setcpm are the tempo as Strudel writes it, so code pasted from Strudel runs rather than stopping on an undefined name. One gobo cycle is one bar of four beats, so setcpm(30) is setBPM(120).",
        example: 'setcpm(30)\nsetcps(0.5)\nhush()',
      },
      {
        name: 'named moves',
        signature: 'pulse(cycles) · strobe(per) · flash(per, tail) · flicker(amount) · adsr(a, d, s, r)',
        description:
          'Five gestures a desk has a button for. They are ordinary patterns, so they chain and stack. pulse is the slow swell. strobe is hard on and off, per times a cycle, for a fixture with no strobe channel. flash is a sharp hit with a short tail, per times a cycle, and tail is how much of the time to the next hit it stays lit: 0.3 for a snap, 0.9 for nearly a sawtooth. flicker wanders around full, for candles and failing lamps. adsr is an envelope to multiply onto any of them, in four fractions of a cycle. flash and adsr rely on a channel clamping below zero: pushing most of a wave under the line leaves only its tip above, which turns a linear ramp into a sharp hit.',
        example:
          'wash.dim(pulse(4))\nwash.dim(flash())                       // once a bar\nwash.dim(flash(4))                      // on every beat\nwash.dim(flash(4, 0.9))                 // longer tail\nstrb.dim(strobe(16))\nwash.dim(flicker(0.4))\nwash.dim(flicker().mul(adsr(0.1, 0.1, 0.7, 0.2)))\nwash.dim(stack(pulse(8), flash()))      // layered, brightest wins',
      },
      {
        name: 'sparkle',
        signature: 'strip.each(rand.range(-3, 1), 3.7)',
        description:
          'Random pixels lighting and dying. rand is one signal, so every pixel handed the same one twinkles in lockstep; a large spread gives each pixel its own place in that stream. .range(-3, 1) puts three quarters of the signal below zero, where the channel clamps it, so only the occasional peak shows. Raise the floor for more sparkle, lower it for less. On a group, \'1*16\'.across(rand) scatters hits instead, and .fadeOut() gives each one a tail.',
        example:
          "strip.each(rand.range(-3, 1), 3.7)\n\n// sparser\nstrip.each(rand.range(-6, 1), 3.7)\n\n// hits scattered across a rig, each with a tail\nrig.mono(mini('1*16').across(rand).fadeOut(1))",
      },
      {
        name: '.chase',
        signature: 'strip.chase(color, { cycles?, width?, waves?, reverse?, down?, early? })',
        description:
          'A band of colour travelling along the strip. Colour by name, or three numbers 0 to 1. Options: cycles is how long one lap takes (4 by default, bigger is slower), width is how much is lit at once (0 to 1), waves puts more than one crest on at a time, reverse sends it the other way, down runs it along the rows of a grid, early starts it that many cycles ahead. Each option also has a verb: .slow(n), .fast(n), .early(n), .late(n), .reverse(), .down(), .width(n) and .waves(n), in any order. A single-channel strip has no colour to name, so it takes options alone.',
        example:
          'wash.pixels.chase(red)\nwash.pixels.chase(blue, { cycles: 2, width: 0.2 })\nwash.pixels.chase(1, 0.4, 0, { reverse: true })\ncells.chase({ waves: 2 })',
      },
      {
        name: '.rainbowChase',
        signature: 'strip.rainbowChase({ cycles?, width?, waves?, hue? })',
        description:
          'A single bright pixel sweeps across the strip while its colour walks the hue wheel. Options are spelled as .chase() spells them: cycles for the lap time (2), width for how much is lit at once (0.11), waves for crests at a time (1), and hue for cycles per turn of the hue wheel (12). Works on rgbStrip and rgbwStrip. It writes r, g and b only, so a dedicated white stays where the scene put it. Call .white(0) first to see the hues on their own.',
        example:
          "strip.rainbowChase()\nstrip.rainbowChase({ cycles: 0.5, width: 0.06 })   // fast, tight band\nbar.pixels.rainbowChase({ waves: 2, hue: 4 })          // two crests, quicker hue",
      },
      {
        name: 'custom chase',
        signature: 'strip.color(c) · strip.each(pattern)',
        description:
          "Any chase the built-in helpers do not cover is a colour and a level pattern. Set the colour, then hand .each() the pattern: every pixel runs it a step later than the one before, in that colour. The pattern defines the chase, so anything that makes a pattern shapes it: a fade, a hit with a tail, a sparkle.",
        example:
          "strip.color(blue)\nstrip.each(cosine.slow(2).range(-8, 1))       // a wave\n\nstrip.color(amber)\nstrip.each(mini('1 - - -').fadeOut(2))        // a chase with tails",
      },
      {
        name: '.pixelGrid',
        signature: 'strip.pixelGrid(rows).{repeat,hold,mirror}()',
        description:
          "Set pixels from an array-of-rows. Each inner array is one pixel: [r, g, b] for RGB strips, [r, g, b, w] for RGBW. Missing channels default to 0 so [1] is a valid 'red only' row. Pixels past the end of the input default to 0; chain a fill method for something else: .repeat() tiles the input across the whole strip, .hold() copies the last input pixel forward, .mirror() reflects the input back so the strip reads symmetrically.",
        example:
          "// 8-pixel RGBW strip, pattern of 2, tiled\nbar.pixels.pixelGrid([\n  [1, 0, 0, 0],   // red\n  [0, 0, 1, 0],   // blue\n]).repeat()\n\n// 3-pixel input, mirrored: r,g,b,b,g,r,r,g\nbar.pixels.pixelGrid([\n  [1, 0, 0, 0],\n  [0, 1, 0, 0],\n  [0, 0, 1, 0],\n]).mirror()",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'colour and palettes',
    blurb:
      'A colour is a value, and a run of colours is a plain array of them. The same value reaches a par, a strip, a group and a chase, so a look worked out once can be moved without rewriting it.',
    entries: [
      {
        name: 'colour values',
        signature: 'wash.color(red)  ·  wash.color(1, 0.4, 0)',
        description:
          "Two ways to write a colour: a predefined name, or three numbers from 0 to 1. A bare name is an identifier, so a misspelling is a scene error at the point you typed it rather than a light that reads dark; in quotes it is mini-notation, and a word that is not a colour is named when the scene runs. Either form is one value, and every call that takes a colour takes both, so a colour can be lifted into a const and reused.",
        example:
          "wash.color(red)\nwash.color(1, 0.4, 0)\n\nconst house = amber\nwash.color(house)\nstrip.fill(house)",
      },
      {
        name: 'palette arrays',
        signature: 'const warm = [amber, orange, red]',
        description:
          "Several colours are a plain array, with no palette type to learn. Array operations work: warm[0] takes one stop and warm.slice(0, 2) shortens it, and '<0 1 2>'.palette(warm) puts it in time, a stop a bar. An array of numbers stays one colour, so [1, 0, 0.5] is a mix, not a palette.",
        example:
          "const warm = [amber, orange, red]\nstrip.fill(warm)\nstrip.fill(warm.slice(0, 2))\nwash.color(warm[0])\nwash.color('<0 1 2>'.palette(warm))",
      },
      {
        name: '.fill',
        signature: 'strip.fill(warm)  ·  strip.fill(red, blue)',
        description:
          'Spreads the stops it was given across the pixels, endpoint to endpoint: the first colour on the first pixel, the last on the last, blended between. One colour repeats across the whole strip. Three or more values that are not colours is the per-component spelling, so .fill(sine, 0, cosine) drives r, g and b.',
        example:
          "strip.fill(warm)                  // amber at one end, red at the other\nstrip.fill(red, blue)             // two stops\nstrip.fill(red)                   // every pixel\nstrip.fill(sine, 0, cosine)   // per component, as before",
      },
      {
        name: '.mono · white at any level',
        signature: 'light.mono(v)  ·  light.mono(pulse(4))',
        description:
          'Every emitter at one level, which gives white at that brightness. It replaces the colour; .dim() is the brightness of the colour a light already has. .mono() drives whatever the light uses to make light, whether that is a master, three colours, four, or a strip of pixels. It takes a pattern, so .mono(pulse(4)) breathes.',
        example: 'par.mono(0.5)          // half, in white\npar.mono(pulse(4))     // breathing\nbar.mono(0.2)          // a whole strip, evenly\nrig.mono(flicker())    // a mixed rig, together',
      },
      {
        name: '.temp · white in Kelvin',
        also: ['warm white', 'cool white', 'cold white'],
        signature: 'wash.temp(3200)',
        description:
          'White at a colour temperature. 2000 is candlelight, 2700 a domestic lamp, 3200 tungsten, 5600 daylight, 6500 neutral, and past that it goes blue. Warmer is a smaller number. It sets what colour the white is, not how bright: that is .dim(). .mono() after it is a plain white again, since that sets every emitter alike. It takes a pattern too. Works on a fixture, a group and a colour strip. A single-channel strip has no colour to set.',
        example: 'wash.temp(3200)              // tungsten\nwash.temp(5600)              // daylight\nwash.temp(2700); wash.dim(0.4)         // a warm lamp, low\nwash.temp(sine.slow(8).range(2700, 6500))\nrig.temp(4000)               // the whole rig matched',
      },
      {
        name: '.solo · one light only',
        signature: 'spot.solo()',
        description:
          'Darkens every other light this scene patched and leaves this one as it is, like the solo button on a desk, for checking one light without unpicking the look around it. Put it on the last line, because a light set after it stays lit. Take the line out and run again to bring the look back.',
        example: 'spot.solo()            // just the spot\nbar.pixels.solo()      // just the bar\nrig.solo()             // just the lights in this group',
      },
      {
        name: '.color on a strip',
        signature: 'strip.color(warm)  ·  strip.color(red)',
        description:
          'The same call as .fill(), under the name every other light uses. A par takes .color(red), a group takes .color(red), and so does a strip. Both names are the same function. A mono strip has no colour to set and takes a level instead.',
        example:
          "bar.pixels.color(red)             // every pixel\nbar.pixels.color(warm)            // a gradient across them\nbar.pixels.color(red, blue)       // the same, as two stops\nbar.pixels.fill(red)              // the same, as .fill()",
      },
      {
        name: 'group palettes',
        signature: 'rig.color(warm)',
        description:
          'A group spreads the stops across its members in the order they were written, one colour each, by the same endpoint-to-endpoint rule the strips use. A single colour paints the whole group.',
        example:
          "const rig = group(washA, washB, washC)\nrig.color(warm)   // amber, orange, red, in that order\nrig.color(red)    // all three",
      },
      {
        name: '.chase',
        signature: 'strip.chase(warm, { cycles: 2 })',
        description:
          "The travelling band takes a palette wherever it takes a colour, and runs over the gradient instead of over one colour. The stops spread along the axis the chase runs on, so under .down() they re-sample onto the rows rather than the columns. One colour is still one colour, and the options and chained verbs work the same with a palette.",
        example:
          "strip.chase(warm, { cycles: 2 })\nstrip.chase([blue, cyan]).down()   // stops across the rows\nstrip.chase(red)                   // one colour",
      },
      {
        name: 'where palettes fit',
        signature: 'wash.color(warm) spreads · par.color(warm) is refused',
        description:
          "How many positions a light has decides what a run of stops does on it. A fixture with pixels has one position per pixel, so .color(warm) spreads the palette across them, the same as .fill(warm) on the strip underneath. A par is one position and has nowhere to put a gradient, so it refuses the palette rather than painting the first stop and dropping the rest. The message names the two things you probably meant: warm[0] for one stop, or '<0 1 2>'.palette(warm) for the whole palette in time. The same refusal covers .pixel(), which is one position wherever it sits. A single-channel strip refuses a colour outright and points at a level or at .each().",
        example:
          "wash.color(warm)                    // a wash with pixels: a gradient across them\nwash.color(red, blue)               // the same, written as two stops\npar.color(warm)                     // one position: refused, and told what to write\npar.color(warm[0])                  // one stop\npar.color('<0 1 2>'.palette(warm))  // the palette, in time\n\nseg.fill(0.5)                       // mono strip: a level, not a colour",
      },
      {
        name: 'palettes in time',
        signature: "'<0 1 2>'.palette(warm)",
        description:
          "A palette across a strip is a gradient; the same palette across time is a sequence. '<0 1 2>' steps through one number a cycle, .palette(warm) turns each number into its colour, and .slow(n) holds each for n cycles, which is how a single light works through a palette. Colour names in the pattern do the same without a palette. The result is a pattern of colours, so it goes anywhere a colour goes, including the calls that refuse the array itself.",
        example:
          "wash.color('<0 1 2>'.palette(warm).slow(4))   // four bars each\nwash.color('<amber orange red>')             // by name, a bar each\nstrip.fill('<0 1 2>'.palette(warm))           // whole strip, one stop per cycle",
      },
      {
        name: 'mix',
        signature: 'mix(a, b, t)',
        description:
          "Blend two colours, t of the way from the first to the second. t can be a pattern as well as a number, which gives a crossfade in time. Both endpoints come back by identity, so mix(red, blue, 0) is red rather than a rebuilt copy of it.",
        example:
          "wash.color(mix(red, amber, 0.3))          // mostly red\nwash.color(mix(red, blue, sine.slow(4)))  // crossfade, four bars",
      },
      {
        name: 'hue',
        signature: 'hue(turn)',
        description:
          "A place on the colour wheel: 0 is red, a third of the way round is green, two thirds is blue, and 1 is red again. An angle in degrees is divided by 360. It takes a pattern, so hue(saw.slow(8)) goes round once in eight bars, and hue(sine.slow(8).range(0.5, 0.8)) drifts between cyan and violet. It is a colour at full, so .dim() says how bright.",
        example:
          "wash.color(hue(0.6))                 // a blue\nwash.color(hue(saw.slow(8)))         // round the wheel, eight bars\nstrip.each(hue(saw.slow(4)))         // a rainbow along a strip",
      },
      {
        name: 'bands',
        signature: 'strip.pixelGrid([[…], […]]).repeat()',
        description:
          'Hard bands instead of a blend: list the pixels once and repeat them along the strip.',
        example:
          "strip.pixelGrid([[1, 0.5, 0], [1, 0.25, 0], [1, 0, 0]]).repeat()   // amber, orange, red, again and again\nstrip.fill(warm)                                                     // the same three, blended",
      },
      {
        name: 'colour tokens',
        signature: "mini('r - g - b')",
        description:
          'A mini string works in a colour position, so colours sequence with the same notation as levels. A token is a colour name, or a hex colour like #ff6600. The first eleven names can be cut to any prefix that names only one of them: \'r\' is red, \'cy\' is cyan, \'ma\' is magenta. Each of the eleven but purple and pink is reachable by its first letter. \'p\' is refused because it could be either, and the message offers \'pu\' and \'pi\'. A token that is not a colour throws while the scene is evaluated, and the whole run rolls back. Behind an alternation the first eight cycles are checked. A mistake later than that is reported in the log when its cycle comes round, and reads dark on it.',
        example:
          "wash.color(mini('r - g - b'))\nwash.color(mini('cy ma ye'))\nstrip.fill(mini('<red blue>'))    // one colour, alternating per bar",
      },
      {
        name: 'numbers as grey',
        signature: "mini('1 - 1 -')  ·  mini('0.5')",
        description:
          "A bare number in a colour position is a grey at that level: 1 is white, 0.5 is mid grey, 0 is dark. So a level string keeps its shape wherever it is used: mini('1 - 1 -') is a strobe on a dimmer and a white strobe on a colour, so moving it from one to the other keeps the rhythm you wrote.",
        example:
          "wash.dim(mini('1 - 1 -'))      // a strobe\nwash.color(mini('1 - 1 -'))    // the same strobe, in white\nwash.color(mini('0.5'))        // mid grey",
      },
      {
        name: 'rests in colour',
        signature: "'-' writes nothing",
        description:
          "A rest writes nothing, which differs from black. On their own the two look the same, because nothing is written and the channel stays dark. They differ when something else is running: layers merge highest-takes-precedence, so a gap lets the layer underneath show through where a black would have held it down.",
        example:
          "wash.color(mini('r - g'))                       // dark on the rests\nwash.color(stack(mini('r - g'), mini('0.2')))   // the rests show the bed",
      },
      {
        name: 'white on an RGBW strip',
        signature: 'bar.pixels.fill(warm)  ·  bar.pixels.white(v)',
        description:
          "Every colour path writes r, g and b, because a colour has three components and W is a separate emitter. A fill, a pixel, a chase or a group colour therefore leaves W wherever the scene last put it, and .full() is the call that lights every emitter a fixture has. rainbowChase() follows the same rule.",
        example:
          "bar.pixels.fill(warm)     // r, g, b; W left as it was\nbar.pixels.white(0.3)     // set it yourself\nbar.full()                // every emitter, W included\nbar.pixels.chase(warm)    // r, g, b; W left as it was",
      },
      {
        name: 'implied dimmer',
        signature: 'a dimmer, shutter, pan or tilt the scene never sets',
        description:
          "On a fixture whose master dimmer gates everything else, painting a colour and never touching the dimmer leaves the light dark. So at the end of a run, any dimmer that gated an emitter the scene drove and that the scene never set itself is raised to full, and the run names the ones it raised. Set dim() yourself, anywhere in the scene, and it stays as written, a deliberate blackout included. A shutter that is shut at 0 is opened the same way, and a head the scene never points sits at the middle of its pan and tilt.",
        example:
          "const wash = fixture(1, 'dim-rgb')\nwash.color(red)   // dimmer raised at the end of the run, and reported\n\nwash.dim(0.4)     // said out loud, so left alone",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'patterns',
    blurb:
      'Waveform and pattern builders. Output is normalised to 0-1 unless stated.',
    entries: [
      {
        name: 'sine',
        signature: 'sine',
        description: 'Sine wave, one full cycle per cycle, which is one bar, or four beats, output 0-1. Smooth breathing motion. At 120 BPM that is one breath every two seconds; .fast(4) makes it one per beat.',
        example: 'washA.red(sine)',
      },
      {
        name: 'cosine',
        signature: 'cosine',
        description: 'Same as sine but 90° ahead. Useful for phase-offset pairs.',
        example: 'washA.red(sine)\nwashA.blue(cosine)',
      },
      {
        name: 'square',
        also: ['blink', 'blinking', 'strobe'],
        signature: 'square',
        description: 'Square wave 0/1. Instant on/off.',
        example: 'spot.dim(square.fast(2))',
      },
      {
        name: 'saw',
        signature: 'saw',
        description: 'Linear ramp 0→1, jumps back to 0 each cycle.',
        example: 'myPar.amber(saw.slow(8))',
      },
      {
        name: 'rand',
        signature: 'rand',
        description: 'Uniform random 0-1, resampled per query.',
        example: 'ch(1, rand)',
      },
    ],
  },

  {
    category: 'patterns',
    title: 'sequencing',
    blurb:
      "Step sequencing via mini-notation. Each string plays through one cycle (one bar, 4 beats); tokens split the time equally. '-' and '~' are rests, which write nothing. Use one anywhere a channel setter expects a pattern; one mini call per channel gives a step grid, the way a chase is laid out on a desk. Supports subdivisions [a b], repeats *N, speed /N, and alternation <a b c>.",
    entries: [
      {
        name: 'mini',
        signature: "mini('1 - 0.5 -')",
        description:
          "Parse mini-notation into a Pattern<number>. Each space-separated token is one step; tokens split one scheduler cycle equally. Numeric tokens ('1', '0.5', '0') are levels, which gives per-step brightness, and an x is on, as in 'x - x -'. Any other word is not a level: on a dimmer that step stays dark and the status bar names the word. Colour names go to .color(), as in wash.color(mini('<red blue>')). Aliased as m(). Returns a regular Pattern, so .slow / .fast / .range / .glow / .flash all chain afterwards. Anywhere a level or a colour is taken, a quoted string on its own reads as mini-notation too, as in Strudel: wash.dim('1 - 1 -'), wash.color('<red blue>'). A chain can start on one, as in Strudel: wash.dim('1 0'.fast(2)), in single or double quotes.",
        example:
          "spot.dim(mini('1 - 1 -'))\nwash.red(mini('1 0.5 0 0.5'))\nstrb.strobe(m('1 - 1 -').flash())",
      },
      {
        name: 'rests',
        signature: "'-' or '~'",
        description:
          "A rest: nothing is written for that step. The two are interchangeable; most gobo examples use '-' for grid alignment.",
        example: "wash.dim('1 - 1 -')      // hits on beats 1 and 3\nwash.dim('x - x -')      // the same, with x for on",
      },
      {
        name: 'subdivisions',
        signature: "[a b c]",
        description:
          "Wrap tokens in brackets to compress them into the time of one outer slot. [a b] plays at 2× the outer step rate, [a b c d] at 4×. Nesting works to any depth. A fill, in chase terms: the steps inside the brackets share one step's time.",
        example:
          "wash.red(mini('1 [1 -] 1 -'))          // brackets split one step\nstrb.strobe(mini('- [1 1 1 1] - [1 1 1 1]'))  // bursts on 2 and 4",
      },
      {
        name: 'repetition',
        signature: "a*N",
        description:
          "Repeat one token N times inside its slot. 'a*4' plays a four times in the space of one step. Brackets compress several different tokens; *N repeats one token.",
        example:
          "strb.dim(mini('1*8').clip(0.5))       // eight flashes a bar\nwash.red(mini('0 [0.5 0]*3 1'))        // mixes speeds inside one pattern",
      },
      {
        name: 'weight',
        signature: 'a@N',
        description:
          "Give a token N slots' worth of the cycle instead of one. '1@3 0.2' is three quarters held then a quarter dim. The way to write an uneven bar without padding it out with repeats.",
        example: "spot.dim(mini('1@3 0.2'))            // long hold, short dip",
      },
      {
        name: 'replicate',
        signature: 'a!N',
        description:
          "Type a token N times without typing it N times: '1!3 0.2' is '1 1 1 0.2'. A light cannot tell three back-to-back hits at one level from a single held hit, so a!N and a@N put the same thing on the wire; pick whichever reads better in the string.",
        example: "wash.red(mini('1!3 0.2'))",
      },
      {
        name: 'polymeter',
        signature: '{a b, c d e}',
        description:
          'Curly braces run sequences of different lengths against each other, all stepping at the same rate, so they drift in and out of phase instead of being squeezed to fit. Add %N to set the step rate explicitly. This builds long phrases out of short strings.',
        example:
          "wash.red(mini('{1 0, 0.4 0.2 0.6}'))\nwash.red(mini('{1 0 0.5}%4'))",
      },
      {
        name: 'speed',
        signature: "a/N  ·  a@N  ·  pattern.slow(N) / .fast(N)",
        description:
          "'/N' inside the string slows just that step by N, so what is in it plays out across N cycles: '[0.2 0.6]/2' in one slot gives 0.2 on one bar and 0.6 on the next. To hold a step for longer, weight it with @: in '1 0.3@2 1' the second step lasts twice as long as the others. .slow(N) and .fast(N) chained on the pattern scale the whole string. .slow(2) turns a 4-step pattern into an 8-beat pattern, so every token lasts twice as long.",
        example:
          "wash.red('1 - 1 -'.slow(2))        // half-time\nwash.red('1 [0.2 0.6]/2 1 -')      // second step alternates bar by bar\nwash.red('1 0.3@2 1')              // second step held twice as long",
      },
      {
        name: 'alternation',
        signature: "<a b c>",
        description:
          "Angle brackets pick one token per cycle, advancing each cycle. '<0 0.5 1 0.5>' gives brightness 0 on cycle 1, 0.5 on cycle 2, 1 on cycle 3, 0.5 on cycle 4, then loops. Useful for slowly changing patterns without writing a long string.",
        example:
          "wash.red(mini('<0 0.5 1 0.5>'))        // brightness cycles each 4 beats",
      },
      {
        name: 'sequence',
        signature: 'sequence(a, b, c, …)',
        description:
          'Same as mini but takes positional args instead of a string. Each arg is one step, and args can be patterns themselves, so step sequencing mixes with continuous waveforms.',
        example:
          "spot.dim(sequence(0, sine.slow(2), 1, 0.5))",
      },
      {
        name: 'cat',
        signature: 'cat(pat1, pat2, …)',
        description:
          'Concatenate patterns so each pat takes one full cycle before the next starts. Builds long sequences out of short patterns.',
        example:
          "wash.red(cat(mini('1 - 1 -'), mini('1 1 1 1')))",
      },
      {
        name: 'stack',
        signature: 'stack(pat1, pat2, …)',
        description:
          "Run patterns in parallel on one channel. Every pat is queried each tick and the brightest value wins, the same highest-takes-precedence merge a lighting desk uses, so adding a layer can only raise the channel. A typical use is a slow swell under a fast strobe.",
        example:
          "spot.dim(stack(sine.slow(8).range(0.2, 0.5), mini('1 - - - 1 - - -')))",
      },
      {
        name: 'layering (comma)',
        signature: "mini('a b, c d')",
        description:
          "A comma inside a mini string is stack() in notation: each side is its own sequence over the same cycle, and they merge brightest-wins. Handy when the two rhythms have different step counts, since each side divides the cycle independently.",
        example:
          "wash.red(mini('1 - - -, 0.3 0.3 0.3 0.3 0.3 0.3'))   // accent over a bed",
      },
      {
        name: 'step grid',
        signature: "one mini() per channel, same length",
        description:
          'Split the same 16-step rhythm across R/G/B/W, or across several fixtures. Match the bar count between strings and group tokens in fours so the columns line up. The language tour example has a live version on the wash fixture.',
        example:
          "wash.red(  mini('1 - - -  - - 1 -  - - 1 -  - - - -'))\nwash.green(mini('- - 1 -  1 - - -  - - - -  - 1 - -'))\nwash.blue( mini('- 1 - -  - - - 1  - 1 - -  1 - - 1'))\nwash.white(mini('- - - 1  - - - -  - - - 1  - - - -'))",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'chain methods',
    blurb:
      'Every pattern has these. Chain them left-to-right; each returns a new pattern.',
    entries: [
      {
        name: '.slow(n)',
        also: ['slower', 'slow down', 'half time'],
        signature: 'pat.slow(n)',
        description:
          "Stretch the pattern to take n cycles instead of one. slow(4) = 4x slower, one full wave every 4 bars.",
        example: 'wash.dim(sine.slow(4))',
      },
      {
        name: '.fast(n)',
        also: ['faster', 'speed up', 'double time'],
        signature: 'pat.fast(n)',
        description: 'Squeeze pattern into 1/n of a cycle. fast(2) = twice as fast.',
        example: 'strb.dim(square.fast(8))',
      },
      {
        name: '.range(lo, hi)',
        signature: 'pat.range(lo, hi)',
        description:
          'Rescale the 0-1 output into [lo, hi]. Use it to dim a colour and keep its motion: sine.range(0, 0.8).',
        example: 'washA.red(sine.slow(4).range(0, 0.9))',
      },
      {
        name: '.add(n)',
        signature: 'pat.add(n)',
        description: 'Raise the level by n; anything past 1 is held at full. It does not move the pattern in time: that is .early(n) and .late(n), as in sine.early(0.5).',
        example: 'wash.dim(sine.mul(0.5).add(0.2))   // between 0.2 and 0.7',
      },
      {
        name: '.mul(n)',
        signature: 'pat.mul(n)',
        description: 'Multiply output by n.',
        example: 'wash.dim(sine.mul(0.5))',
      },
      {
        name: '.range backwards',
        signature: 'pat.range(hi, lo)',
        description:
          'A high-to-low range inverts the pattern. range(1, 0) is the simplest way to make one fixture the negative of another without writing a second pattern.',
        example:
          "washA.red(sine.slow(4).range(0, 1))\nwashB.red(sine.slow(4).range(1, 0))   // opposite swell",
      },
      {
        name: '.rangex(lo, hi)',
        signature: 'pat.rangex(lo, hi)',
        description:
          'Range on an exponential curve. Perceived brightness is not linear in DMX value, so a linear fade spends most of its time looking bright. rangex spreads the motion across the bottom of the scale, where the eye can see it. Keep lo above 0.',
        example: 'spot.dim(sine.slow(8).rangex(0.01, 1))',
      },
      {
        name: '.add / .mul with a pattern',
        signature: 'pat.add(otherPat)',
        description:
          'Both take a pattern as well as a number, which is how one pattern modulates another. add() shifts a waveform around by a stepped amount; mul() gates or scales it. The pattern being passed in keeps its own timing, so a slow sine can be chopped by a fast mini string.',
        example:
          "wash.red(sine.mul(mini('1 0.25 1 0.25')))    // sine, chopped\nwash.red(sine.add(mini('<0 0.5>')))          // shifts every other bar",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'structure',
    blurb:
      'Operators that rearrange a pattern in time rather than change its values. All of these chain onto anything, mini strings included.',
    entries: [
      {
        name: '.struct(pat)',
        signature: 'pat.struct(mini(…))',
        description:
          'Take the values from this pattern and the rhythm from another. The usual way to drive a colour or a waveform with a rhythm you wrote separately, instead of building one pattern that carries both.',
        example: "wash.red(sine.slow(4).struct(mini('1 - 1 - 1 - - -')))",
      },
      {
        name: '.mask(pat)',
        signature: 'pat.mask(mini(…))',
        description:
          'Gate a pattern: it plays where the mask is on and writes nothing where the mask is off. Unlike struct, the underlying pattern keeps running underneath, so it comes back mid-motion rather than restarting. Good for cutting a running effect in and out.',
        example: "wash.red(sine.slow(2).mask(mini('1 1 - -')))",
      },
      {
        name: '.segment(n)',
        signature: 'pat.segment(n)',
        description:
          'Sample a continuous waveform n times per cycle, turning a smooth fade into n discrete steps. This is how you get a stepped look out of sine without giving up the shape of the curve.',
        example: 'spot.dim(sine.segment(8))         // 8 stepped levels per bar',
      },
      {
        name: '.every(n, change)',
        signature: 'pat.every(n, change)',
        description:
          'Apply a transform on every nth cycle and leave the others alone. The standard way to make a repeating pattern that varies without writing the variation out. firstOf and lastOf are the same idea with explicit ends.',
        example:
          "wash.red(mini('1 - 1 -').every(4, fast(2)))\nwash.red(mini('1 1 1 1').lastOf(8, mul(0.2)))   // dip on bar 8",
      },
      {
        name: '.iter(n)',
        signature: 'pat.iter(n)',
        description:
          'Rotate the pattern one step to the left each cycle, back to the start after n. A four-step pattern becomes four bars of the same material entering at a different point. A quick way to turn one bar into a phrase.',
        example: "bar.pixels.red(mini('1 0.6 0.3 0').iter(4))",
      },
      {
        name: '.chunk(n, change)',
        signature: 'pat.chunk(n, change)',
        description:
          'Split the cycle into n parts and apply the transform to a different part each cycle, walking across. Reads as an effect travelling through a static pattern.',
        example: "wash.red(mini('1 1 1 1').chunk(4, mul(0.2)))",
      },
      {
        name: '.rev / .palindrome',
        signature: 'pat.rev()  ·  pat.palindrome()',
        description:
          'rev() plays the cycle backwards. palindrome() alternates forwards and backwards each cycle, which turns any chase into a bounce without writing the return leg.',
        example: "bar.pixels.red(mini('1 0.6 0.3 0').palindrome())",
      },
      {
        name: '.ply(n)',
        signature: 'pat.ply(n)',
        description:
          'Repeat each step n times inside its own slot, so the pattern keeps its length but gains subdivision. Takes a pattern too, so the subdivision itself can change bar to bar.',
        example: "strb.strobe(mini('1 0.5').ply(mini('<1 2 4 8>')).clip(0.5))",
      },
      {
        name: '.linger(n)',
        signature: 'pat.linger(n)',
        description:
          'Play only the first n of the cycle and repeat it for the rest. linger(0.25) turns a bar into its first beat, four times. A stutter or a hold, depending on how small n is.',
        example: "wash.red(mini('1 - 0.6 -  0.3 - 0.1 -').linger(0.25))",
      },
      {
        name: '.late / .early',
        signature: 'pat.late(n)  ·  pat.early(n)',
        description:
          'Shift the whole pattern later or earlier by n cycles. Give the same pattern a different offset per fixture and a room lights in sequence off one line.',
        example: "washB.red(mini('1 - - -').late(0.25))",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'layering',
    blurb:
      'Several values on one channel at the same instant. gobo merges them highest-takes-precedence, the same as a lighting desk, so a layer can raise a channel but never darken one.',
    entries: [
      {
        name: '.superimpose(change)',
        signature: 'pat.superimpose(change)',
        description:
          'Play the pattern and a transformed copy of it together. The copy is added on top and the original is unchanged, which thickens the pattern.',
        example:
          "wash.red(mini('1 - - -').superimpose(late(0.125)))",
      },
      {
        name: '.off(n, change)',
        signature: 'pat.off(time, change)',
        description:
          'superimpose with the copy shifted n cycles later. The standard echo: one line gives you the hit and its dimmer repeat.',
        example:
          "wash.red(mini('1 - - -').off(0.25, mul(0.4)))",
      },
      {
        name: '.echoWith(n, t, change)',
        signature: 'pat.echoWith(times, time, change)',
        description:
          'n copies, each a further t cycles later, with the change applied to every one of them. For a tail that dies away, use .echo(n, time, fade) or .stut(): each repeat comes back dimmer by the fade.',
        example:
          "wash.red(mini('1 - - - - - - -').echoWith(3, 0.25, mul(0.5)))   // three hits, all at half\nwash.red(mini('1 - - - - - - -').echo(3, 0.25, 0.5))            // each half the last",
      },
      {
        name: 'repeated setter calls',
        signature: 'two calls to one setter',
        description:
          "Two calls to the same setter do not merge: the last call registered replaces the first. To combine them, put both inside one stack() or one comma'd mini string.",
        example:
          "wash.red(mini('1 - - -'))\nwash.red(sine)                                  // replaces the line above\nwash.red(stack(mini('1 - - -'), sine.mul(0.3)))  // combines them",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'long sequences',
    blurb:
      'Writing something longer than a bar. A mini string is always one cycle no matter how it is typed, so length comes from slowing it down or from joining bars together.',
    entries: [
      {
        name: 'one string, many lines',
        signature: 'mini(`…`) with backticks',
        description:
          'Backticks let a mini string run across lines, and a newline counts as ordinary whitespace. Nothing about the timing changes, so an eight-bar sequence can be laid out eight tokens to a line. Line up the columns and the shape of the sequence is visible in the source.',
        example:
          "wash.red(mini(`\n  1 - - -  - - 1 -\n  - - 1 -  1 - - -\n  0.5 - 0.5 -  - - - -\n  1 1 - -  - - 1 1\n`).slow(4))",
      },
      {
        name: 'lines into bars',
        signature: 'mini(`…`).slow(n)',
        description:
          'Since the whole string is one cycle, .slow(n) spreads it over n bars. Write n lines of 4 and slow by n and each line is a bar. It is equivalent to cat() of the same bars, and easier to read at eight bars than eight separate mini() calls.',
        example:
          "// these two produce identical output\nwash.red(mini(`1 - - -\\n- - 1 -`).slow(2))\nwash.red(cat(mini('1 - - -'), mini('- - 1 -')))",
      },
      {
        name: 'bar-to-bar variation',
        signature: "mini('… <a b c> …')",
        description:
          'Angle brackets inside a longer string advance one token per cycle, so a single bar can evolve across a phrase without being written out four times. Nest them anywhere a token goes.',
        example:
          "wash.red(mini('1 - <0.3 0.6 1 0.6> -'))   // third beat climbs over 4 bars",
      },
      {
        name: 'sections with cat',
        signature: 'cat(hold, hold, hit, …)',
        description:
          'cat() takes one cycle from each argument in turn, so naming your bars and listing them is a workable running order for a whole set. Repeat a name to repeat the bar.',
        example:
          "const hold = mini('0.3 0.3 0.3 0.3')\nconst hit  = mini('1 - - -')\nwash.red(cat(hold, hold, hit, hit))",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'signals',
    blurb:
      'Continuous shapes. Call one and chain it: every pattern method works on them. All run 0 to 1 unless a range says otherwise.',
    entries: [
      {
        name: 'sine · cosine',
        signature: 'sine  ·  cosine',
        description:
          'The smooth ones, a quarter cycle apart. cosine is sine a quarter early, which is the usual way to get two lights swelling out of step without writing the offset.',
        example: 'washA.red(sine.slow(4))\nwashB.red(cosine.slow(4))',
      },
      {
        name: 'saw · isaw',
        signature: 'saw  ·  isaw',
        description:
          'A ramp up and a ramp down. saw climbs 0 to 1 across the cycle and drops; isaw is its mirror. Good for sweeps and for anything that should reset hard rather than ease.',
        example: 'strip.red(saw.slow(2))\nstrip.blue(isaw.slow(2))',
      },
      {
        name: 'tri',
        signature: 'tri',
        description:
          'Up then down in equal time. A fade in and out with no dwell at either end, where a sine lingers at the top and bottom.',
        example: 'spot.dim(tri.slow(8))',
      },
      {
        name: 'square',
        signature: 'square',
        description: 'Hard on, hard off, half the cycle each. Chops rather than fades.',
        example: 'strb.strobe(square.fast(8))',
      },
      {
        name: 'rand · perlin',
        signature: 'rand  ·  perlin',
        description:
          'Two kinds of noise. rand is a new random level every moment, which reads as sparkle or fault (add .segment(n) for steps); perlin wanders smoothly, which reads as flicker, candlelight or drift. perlin is usually the better choice for something meant to look alive.',
        example: 'wash.red(perlin.slow(4).range(0.3, 1))\nstrb.strobe(rand.range(-6, 1))',
      },
      {
        name: 'smooth',
        signature: "smooth('levels or colours')",
        description:
          "Glides from each step to the next, where steps on their own jump. It takes levels, a head's pan and tilt, and colours, which cross from one into the other. A rest breaks the glide. '0 1'.smooth() is the same thing on the end of a chain.",
        example: "wash.color(smooth('<red blue amber>'))\nhead.pan(smooth('0.2 0.8 0.5 0.7').slow(4))",
      },
      {
        name: 'open · close',
        signature: 'open  ·  close',
        description:
          "One ramp that does not repeat. open rises from 0 to 1 over a bar and stays at 1; close falls to 0 and stays. .slow(16) makes it 16 bars, and .restart() starts it again on every step of a pattern, which is how to put a build in front of each drop.",
        example: "wash.dim(open.slow(4).restart('1/8'))",
      },
      {
        name: 'irand · run',
        signature: 'irand(n)  ·  run(n)',
        description:
          'Whole numbers rather than a continuous level. irand(n) picks one at random below n; run(n) counts 0 to n-1 across the cycle. Both usually want dividing down into a level, or feeding to something that takes an index.',
        example: 'wash.red(irand(4).div(4).segment(8))',
      },
      {
        name: 'pure · silence',
        signature: 'pure(v)  ·  silence',
        description:
          'A constant, and nothing at all. silence is written without parentheses. Both are mostly useful inside cat() or a conditional, to say explicitly that a bar does nothing.',
        example: "wash.red(cat(mini('1 - 1 -'), silence))",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'choosing and shuffling',
    blurb:
      'Ways to pick, reorder or vary, all with Strudel\'s own names so a pattern copied from its docs runs here.',
    entries: [
      {
        name: 'sound methods',
        signature: "sine.gain(0.5)  ·  .room(…)  ·  .s('bd')",
        description:
          'Patterns copied from Strudel mostly run, because gobo runs Strudel\'s own engine under Strudel\'s names; the coming from Strudel page on the welcome tab has the differences. Many of those methods describe sound. What happens is decided where a value reaches a channel: a plain number is the level, and a wrapped value is unwrapped so the level underneath still drives the light instead of reading as nothing. gain is kept, because gain is amplitude and amplitude is level, and so is velocity, which is how Strudel accents a step. Both multiply, which is what makes .stut() and .echo() decay instead of repeating at full. speed, pan, room, crush, note and the sample name are ignored. Nothing errors, so a pasted pattern runs.',
        example: "wash.dim(flash().stut(4, 0.6, 0.125))   // gain folds in: the repeats decay\nwash.red(sine.gain(0.5))              // half level\nwash.red(sine.room(0.8))              // room ignored, sine drives it",
      },
      {
        name: 'choose · wchoose',
        signature: 'choose(a, b, c)  ·  wchoose([a, w], [b, w])',
        description:
          'Pick one of the listed values at random, continuously. wchoose weights the odds: each argument is a value and how likely it is. Both usually want .segment(n) so they settle into steps rather than changing every frame.',
        example: 'wash.red(choose(0.2, 0.6, 1).segment(4))',
      },
      {
        name: 'chooseCycles · randcat',
        signature: 'chooseCycles(a, b)  ·  randcat(pat, pat)',
        description:
          'Pick per bar rather than continuously. chooseCycles takes values, randcat takes whole patterns and plays one of them for the cycle. wrandcat weights which. The way to make a phrase that varies bar to bar without writing every bar.',
        example: "wash.red(randcat(mini('1 - 1 -'), mini('1 1 1 1')))",
      },
      {
        name: 'shuffle · scramble',
        signature: 'pat.shuffle(n)  ·  pat.scramble(n)',
        description:
          'Cut the cycle into n parts and reorder them. shuffle uses each part exactly once, so the material is preserved and only the order changes; scramble picks freely, so parts can repeat or vanish. shuffle for a variation, scramble for something more broken.',
        example: "bar.pixels.red(mini('1 0.6 0.3 0').shuffle(4))",
      },
      {
        name: 'brand · brandBy',
        signature: 'brand  ·  brandBy(p)',
        description:
          'Random zero or one, rather than a level in between. brandBy(p) biases it: p is the chance of a one. Useful as a gate, multiplied into something else, or fed to mask().',
        example: 'wash.red(sine.mul(brandBy(0.7).segment(8)))',
      },
    ],
  },

  {
    category: 'patterns',
    title: 'joining patterns',
    blurb:
      'Ways to put patterns end to end or on top of each other. cat and stack are the two you reach for; the rest are for when the timing needs saying exactly.',
    entries: [
      {
        name: 'slowcat · fastcat',
        signature: 'slowcat(a, b)  ·  fastcat(a, b)',
        description:
          'slowcat gives each pattern a whole cycle in turn, which is what plain cat() does. fastcat squeezes them all into one cycle instead, so two patterns each get half a bar.',
        example: "wash.red(fastcat(mini('1 - - -'), mini('1 1 1 1')))",
      },
      {
        name: 'timeCat · stepcat',
        signature: 'timeCat([2, a], [1, b])',
        description:
          'cat with the shares written down: each pattern gets the weight you give it. [2, a] and [1, b] means a takes two thirds of the cycle and b takes one. For a sequence where the sections are not equal.',
        example: "wash.red(timeCat([3, mini('1 - - -')], [1, mini('1 1 1 1')]))",
      },
      {
        name: 'polymeter · polyrhythm',
        signature: 'polymeter(a, b)  ·  polyrhythm(a, b)',
        description:
          'polymeter repeats each pattern until they come out even, and fits the whole of that into one cycle: two steps against three go round three times and twice. polyrhythm fits each into the cycle once, like [a, b]. For lengths that drift over several bars, use {a, b}. pm and pr are Strudel\'s short names for them.',
        example: "wash.red(polymeter(mini('1 0'), mini('0.4 0.2 0.6')))\nwash.red(polyrhythm(mini('1 0'), mini('0.4 0.2 0.6')))",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'euclidean and chance',
    blurb:
      'Two families that generate rhythm rather than spell it out. Reach for either when a pattern should feel less written.',
    entries: [
      {
        name: '.euclid(k, n)',
        signature: "pat.euclid(k, n)  ·  mini('1(k,n)')",
        description:
          'Spread k hits as evenly as possible across n steps. euclid(3, 8) is the standard three-against-eight; most rhythms that feel natural but do not divide evenly are in this family. The mini-notation form is the same thing inside a string.',
        example:
          "strb.strobe(mini('1').euclid(3, 8))\nwash.red(mini('1(5,16)'))",
      },
      {
        name: '.euclidRot(k, n, r)',
        signature: "pat.euclidRot(k, n, r)  ·  mini('1(k,n,r)')",
        description:
          'The same spread, rotated r steps. Give two fixtures the same euclid with different rotations and they interlock: with (3,8), a rotation of 1 never lands on the other light.',
        example:
          "washA.red(mini('1').euclidRot(3, 8, 0))\nwashB.red(mini('1').euclidRot(3, 8, 1))",
      },
      {
        name: '? and .degradeBy(n)',
        signature: "mini('1? 1? 1?')  ·  pat.degradeBy(0.3)",
        description:
          'Drop events at random. A ? after a token gives it a 50% chance of being dropped; degradeBy(n) drops a fraction n of everything. Useful for taking the machine edge off a dense strobe or pixel pattern.',
        example: "strb.dim(mini('1*8').degradeBy(0.3).clip(0.5))",
      },
      {
        name: '.sometimesBy(n, change)',
        signature: 'pat.sometimesBy(n, change)',
        description:
          'Apply a transform to a fraction n of events rather than dropping them. someCyclesBy does the same at whole-cycle scale, so an occasional bar plays differently.',
        example:
          "wash.red(mini('1 1 1 1').sometimesBy(0.3, mul(0.2)))",
      },
      {
        name: '.swingBy(n, sub)',
        signature: 'pat.swingBy(amount, subdivision)',
        description:
          'Push every other subdivision late, so an even grid of steps stops reading as a grid. On lights it comes out as a limp rather than a march.',
        example: "wash.dim(mini('1*8').swingBy(1/3, 2).settle(0.25))",
      },
    ],
  },

  {
    category: 'patterns',
    title: 'values',
    blurb: 'Anywhere a channel value is expected you can pass:',
    entries: [
      {
        name: 'float 0-1',
        signature: '0.5',
        description: 'Treated as a fractional level, scaled to 0-255.',
      },
      {
        name: 'int 2-255',
        signature: '128',
        description: 'Raw DMX value, passed straight through.',
      },
      {
        name: 'pattern',
        signature: 'sine.slow(2)',
        description: "Queried every tick. Expected to emit values in [0,1].",
      },
      {
        name: 'nothing',
        signature: 'wash.red()',
        description:
          'An omitted value means full. A channel named with no level reads as "on", so wash.red() is the shortest way to turn a channel on. Works on every setter, on .color() and .fill() (full white), and on ch() / dim() / uni().',
        example: 'wash.red()\nspot.dim()\nbar.pixels.fill()',
      },
      {
        name: 'anything else',
        signature: 'wash.red(flash)  ·  wash.red(NaN)',
        description:
          'Rejected, with the channel named. A function that was never called (flash rather than flash()), NaN and null each stop the evaluation, and the rig keeps running whatever it had. A quoted string is mini-notation, so \'1\' is full.',
      },
    ],
  },

  {
    category: 'welcome',
    title: 'keybindings',
    entries: [
      {
        name: 'Ctrl+Enter',
        signature: 'Ctrl+Enter  ·  Alt+Enter  ·  Cmd+Enter',
        description: 'Evaluate the whole editor. Clears previous patterns first. Settings has a switch that swaps this with Ctrl+Shift+Enter, so the plain chord takes the block instead. Alt+Enter does the same, as it does in Strudel.',
      },
      {
        name: 'Ctrl+Shift+Enter',
        signature: 'Ctrl+Shift+Enter',
        description: 'Evaluate only the edits inside the selection, or the block around the cursor if nothing is selected, on top of what is already running. For nudging the look that is lit without sending the half-written one next to it.',
      },
      {
        name: 'Ctrl+.',
        signature: 'Ctrl+.  ·  Alt+.',
        description: 'Stop the clock. With the default stop action the rig blacks out; set it to freeze in settings and the last frame is held, and pressing the key again blacks out. Alt+. does the same, as it does in Strudel.',
      },
      {
        name: 'Ctrl+Space',
        signature: 'Ctrl+Space',
        description: 'The same stop as Ctrl+., as an alias that also preempts the autocomplete popup.',
      },
      {
        name: 'Alt+M',
        signature: 'Alt+M',
        description: 'Minimal view: tucks away the top bar, the sim panel, the level strip and the status bar, leaving the code. Point at the top edge of the window for the bar, and at the bottom edge for the rest. Clicking the mark at the top left does the same as the key, and so does the same key again. Not remembered across a reload.',
      },
      {
        name: 'Ctrl+S',
        signature: 'Ctrl+S  ·  Cmd+S',
        description: 'Save the scene to a .js file. Chrome, Edge and the desktop app ask what to call it and where to put it the first time, then write to the same file. "save to a file" on the scenes tab always asks, for a second copy. Other browsers add a file to your downloads each time. A line at the top such as // @title Night drive names the browser tab, and suggests the file name.',
      },
      {
        name: 'Ctrl+O',
        signature: 'Ctrl+O  ·  Cmd+O on a Mac',
        description: 'Open a scene from a file. The lights stay on the last scene until you run it. Dropping the file on the page does the same.',
      },
      {
        name: 'Alt+W',
        signature: 'Alt+W  ·  Alt+Q',
        description: 'Jump to the next block, or the one before: a look, a $: line or a function. In a scene with none of those, the next paragraph. The keys are the ones Strudel uses.',
      },
      {
        name: 'Ctrl+Shift+F',
        signature: 'Ctrl+Shift+F',
        description: 'Format the buffer.',
      },
      {
        name: 'Alt+T',
        signature: 'Alt+T  ·  T outside the editor',
        description: 'Tap tempo. Tap along with the music, two taps or more. Works while you are typing.',
      },
      {
        name: 'Alt+S',
        signature: 'Alt+S',
        description: 'Sync: the cycle count goes back to one and the tempo stays. Press it on the first beat of a bar.',
      },
      {
        name: 'hover a name',
        signature: 'hover',
        description: 'Any built-in shows its signature and an example. A light you patched yourself shows the fixture it resolved to, how many channels it took, and every setter it has. Custom ids from defineFixture resolve once the scene has run.',
        example: "const wash = fixture(1, 'rgb')   // hover 'wash'",
      },
      {
        name: 'hover a fixture in the panel',
        signature: 'hover',
        description: 'The same list, from the other direction: live channel values, the call that patched it, and what it responds to. Turn it off in settings if it gets in the way during a show.',
      },
    ],
  },

  {
    category: 'welcome',
    title: 'about',
    blurb:
      `gobo ${APP_VERSION} is free software under the GNU Affero General Public License, version 3 or later. You can use, study, change and share it, and it comes with no warranty. The pattern engine is Strudel, copyright its contributors, under the same licence. gobo is a separate project and is not run by Strudel.`,
    entries: [
      { name: 'source code', signature: 'this version of gobo, on github', description: '',
        href: `https://github.com/nicholaspjm/gobo-dmx-live-code/tree/v${APP_VERSION}` },
      { name: 'Strudel', signature: 'the project the pattern language comes from', description: '',
        href: 'https://strudel.cc' },
      { name: 'licence', signature: 'AGPL-3.0-or-later, the full text', description: '',
        href: '/LICENSE.txt' },
      { name: 'third-party notices', signature: 'every package gobo ships, and its licence', description: '',
        href: '/THIRD_PARTY_NOTICES.txt' },
    ],
  },
  {
    category: 'welcome',
    title: 'privacy',
    blurb:
      "gobo has no accounts and no cookies. The website sends anonymous counts of what gets used, with no ID. Details, and anything at all from the desktop app, are sent only if you turn them on in the settings. Nobody in the EU, the EEA or the UK is counted. Your code, names you made up and network addresses are never sent. The settings turn all of it off. Scenes, your rig, saved fixtures and settings are kept in this browser, and so is a copy of gobo itself, for opening it offline. The scene you last ran is also in the address bar, so it is in the browser's history. The website is hosted on GitHub Pages, which logs requests as any web host does. The desktop app and the connector ask GitHub whether there is a newer release.",
    entries: [
      { name: 'privacy policy', signature: 'everything that is sent, and how to turn it off', description: '',
        href: 'https://gobolive.cc/docs/privacy/' },
    ],
  },
];

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * An entry that goes somewhere, as one clickable row, or null for an entry
 * that is read in place. The tab pages and the search results share it, so a
 * card that works on one works on the other.
 *
 * A bundled scene carries its blurb, because that is the only description of
 * what it does. The rest show their signature, and their own page has more.
 */
function linkRow(e: DocEntry, section?: DocSection): string | null {
  const target = e.loadExample ? `data-load-example="${escapeHtml(e.loadExample)}"`
    : e.sceneAction ? `data-scene-action="${e.sceneAction}"`
      : e.panelLink ? `data-panel-link="${escapeHtml(e.panelLink)}"`
        : e.tabLink ? `data-tab-link="${escapeHtml(e.tabLink)}"`
          : null;
  if (target === null) return null;
  const about = e.loadExample ? e.description : e.signature;
  const bag = [e.name, e.signature, e.loadExample ? e.description : e.tabLink ?? e.panelLink].join(' ').toLowerCase();
  const end = section ? `<span class="doc-section-tag">${escapeHtml(section.title)}</span>`
    : e.loadExample ? '<span class="doc-link-arrow">load</span>'
      : '<span class="doc-link-arrow" aria-hidden="true">→</span>';
  return `
    <button type="button" class="doc-link${section ? ' doc-result' : ''}" ${target} data-search="${escapeHtml(bag)}">
      <span class="doc-link-label">
        <span class="doc-name">${escapeHtml(e.name)}</span>
        <span class="doc-signature">${escapeHtml(about)}</span>
      </span>
      ${end}
    </button>`;
}

/** An example, with a button to put it in the scene where it can go in one. */
function renderExample(e: DocEntry): string {
  if (!e.example) return '';
  const button = canTry(e.example)
    ? '<button type="button" class="doc-try" title="Add this to the scene, with any lights it needs. It does not run until you do.">add to scene</button>'
    : '';
  return `<pre class="doc-example">${escapeHtml(e.example)}</pre>${button}`;
}

/** A row that opens an address in a new tab, leaving the scene where it is. */
function renderHref(entry: DocEntry, end: string, extraClass = ''): string {
  const bag = [entry.name, entry.signature].join(' ').toLowerCase();
  return `
    <a class="doc-link${extraClass}" href="${escapeHtml(entry.href!)}" target="_blank" rel="noopener" data-search="${escapeHtml(bag)}">
      <span class="doc-link-label">
        <span class="doc-name">${escapeHtml(entry.name)}</span>
        <span class="doc-signature">${escapeHtml(entry.signature)}</span>
      </span>
      ${end}
    </a>`;
}

function renderSection(sec: DocSection): string {
  const blurb = sec.blurb ? `<p class="doc-blurb">${escapeHtml(sec.blurb)}</p>` : '';
  const entries = sec.entries
    .map((e) => {
      if (e.href) return renderHref(e, '<span class="doc-link-arrow" aria-hidden="true">↗</span>');
      const link = linkRow(e);
      if (link) return link;
      const example = renderExample(e);
      // data-search holds a lowercased bag of all searchable text for this entry
      const searchBag = [e.name, e.signature, e.description, e.example ?? '']
        .join(' ')
        .toLowerCase();
      const desc = e.description
        ? `<div class="doc-desc">${escapeHtml(e.description)}</div>`
        : '';
      return `
        <div class="doc-entry" data-search="${escapeHtml(searchBag)}">
          <div class="doc-sig"><span class="doc-name">${escapeHtml(e.name)}</span> <span class="doc-signature">${escapeHtml(e.signature)}</span>${renderTiers(e.tiers)}</div>
          ${desc}
          ${example}
        </div>`;
    })
    .join('');

  // data-search on the section includes title + blurb so typing a section
  // name ("patterns") keeps the whole group visible even if individual
  // entries don't match that exact word.
  const sectionSearch = [sec.title, sec.blurb ?? ''].join(' ').toLowerCase();
  const category: DocCategory = sec.category ?? 'patterns';

  return `
    <section class="doc-section" data-search="${escapeHtml(sectionSearch)}" data-category="${category}">
      <h3 class="doc-section-title">${escapeHtml(sec.title)}</h3>
      ${blurb}
      ${sec.recent ? '<div class="recent-scenes"></div>' : ''}
      ${entries}
    </section>`;
}

/**
 * A search hit, and whether it hit the thing itself or only a sentence about
 * it. The two are shown apart: see renderSearchResults.
 */
interface Hit {
  score: number;
  /** 'name' = the query names this entry. 'mention' = it comes up in the
   *  prose, or its section is called that. */
  tier: 'name' | 'mention';
}

/**
 * A name you could type into a scene: `sine`, `.slow(n)`, `dim-rgb`,
 * `rgbStrip`. Several joined by `·` or `/` still count, since that is how the
 * reference pairs `sine · cosine` and `.late / .early`.
 *
 * Everything else is a prose label over a paragraph: "picking a slot",
 * "mixed rig brightness". Those are still found, but they go below the
 * divider, because someone searching mid-scene usually wants a name to type.
 */
const CODE_NAME = /^\.?[A-Za-z_$][\w$-]*(\([^)]*\))?$/;

export function isCodeName(name: string): boolean {
  const parts = name.split(/\s+[·/]\s+/);
  return parts.every((part) => CODE_NAME.test(part.trim()));
}

/** Where a prose match starts, or -1. */
function wordIndex(text: string, re: RegExp | null): number {
  if (!re) return -1;
  re.lastIndex = 0;
  const m = re.exec(text);
  return m ? m.index : -1;
}

/**
 * Build the matcher for finding a query inside prose: the word itself, not a
 * run of letters inside a longer one.
 *
 * Without word boundaries, "red" would match descriptions that say
 * "required", "restored" or "coloured". A trailing s/es/ed/ing is allowed so
 * "pattern" still finds a sentence about patterns.
 *
 * Returns null when the query has no word in it to match, such as "." or "("
 * on its own. Exported for its test.
 */
export function proseMatcher(q: string): RegExp | null {
  const word = q.replace(/^[^\w$]+/, '').replace(/[^\w$)\s]+$/, '');
  if (word === '') return null;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}(?:s|es|ed|ing)?\\b`, 'g');
}

/**
 * Score an entry against a search query. Higher = better match.
 *
 * Match location dominates: an exact name match beats a prefix match, which
 * beats a substring in the signature, which beats a hit in the prose. Plain
 * substring containment over a bag-of-words would rank a description
 * mentioning "multiply" as high as the `.mul(n)` entry.
 *
 * Returns null when nothing hits (caller drops those entries).
 */
function scoreEntry(
  entry: DocEntry,
  section: DocSection,
  q: string,
  prose: RegExp | null,
): Hit | null {
  if (!q) return { score: 1, tier: 'name' }; // no query = everyone matches

  const name = entry.name.toLowerCase();
  const sig = entry.signature.toLowerCase();
  const desc = entry.description.toLowerCase();
  const sectionTitle = section.title.toLowerCase();

  // Pull the "short id" out of the name: strip a leading "." and any
  // trailing parens / args. ".mul(n)" → "mul"; "fixture channels" stays.
  const shortName = name.replace(/^\.+/, '').replace(/\s*\(.*$/, '').trim();

  const named = (score: number): Hit => ({ score, tier: 'name' });

  // Identifier-like matches on the name are the usual target. Shorter
  // names that begin with or equal the query score higher.
  if (shortName === q) return named(10_000);
  if (name === q) return named(9_500);
  if (shortName.startsWith(q)) return named(8_000 - shortName.length);
  if (name.startsWith(q)) return named(7_500 - name.length);
  if (shortName.includes(q)) return named(6_000 - shortName.indexOf(q) * 10 - shortName.length);
  if (name.includes(q)) return named(5_000 - name.indexOf(q) * 10 - name.length);

  if (q.length > 1 && entry.also?.some((word) => word === q || (q.length > 2 && word.startsWith(q)))) return named(4_000);

  // Signature hits: `mul` matches `sine.mul(n)` as a word after a dot
  // or opening paren, meaning the method itself, not a random substring.
  if (sig.startsWith(q)) return named(3_000);
  if (
    sig.includes(`.${q}`) || sig.includes(` ${q}`) ||
    sig.includes(`(${q}`) || sig.includes(`,${q}`)
  ) return named(2_500 - sig.length / 20);
  if (sig.includes(q)) return named(1_500 - sig.length / 20);

  // Below here the entry only mentions the query.
  if (sectionTitle === q) return { score: 1_200, tier: 'mention' };
  if (wordIndex(sectionTitle, prose) >= 0) return { score: 900, tier: 'mention' };

  const descIdx = wordIndex(desc, prose);
  if (descIdx >= 0) return { score: 300 - descIdx, tier: 'mention' };

  return null;
}

/** Render a single entry as a flat search-result card, including the
 *  section it came from as a tiny tag on the right of the header. */
function renderResultEntry(entry: DocEntry, section: DocSection): string {
  if (entry.href) {
    return renderHref(entry, `<span class="doc-section-tag">${escapeHtml(section.title)}</span>`, ' doc-result');
  }
  const link = linkRow(entry, section);
  if (link) return link;
  const example = renderExample(entry);
  const desc = entry.description
    ? `<div class="doc-desc">${escapeHtml(entry.description)}</div>`
    : '';
  return `
    <div class="doc-entry doc-result">
      <div class="doc-sig">
        <span class="doc-name">${escapeHtml(entry.name)}</span>
        <span class="doc-signature">${escapeHtml(entry.signature)}</span>${renderTiers(entry.tiers)}
        <span class="doc-section-tag">${escapeHtml(section.title)}</span>
      </div>
      ${desc}
      ${example}
    </div>`;
}

/**
 * How many "also mentions" rows to show before summarising the rest.
 *
 * Every entry that says the word is a match, and for a common one like
 * "pattern" that is most of the reference. Showing all of them would bury the
 * few entries named that under dozens that only mention it.
 */
const MENTION_LIMIT = 8;

/**
 * What a query finds in the reference, as HTML, best first: the entries it
 * names, and apart from them the ones that only mention it. The second group is
 * capped, and says how many it left out rather than trimming quietly.
 */
export function searchDocs(query: string): { names: string; mentions: string } {
  const q = query.trim().toLowerCase();
  const prose = proseMatcher(q);
  const named: Array<{ entry: DocEntry; section: DocSection; score: number }> = [];
  const mentions: Array<{ entry: DocEntry; section: DocSection; score: number }> = [];
  for (const section of DOCS) {
    // The scenes and the fixtures have rows of their own in the results.
    if (section.category === 'examples' || section.title === 'built-in fixture catalogue') continue;
    for (const entry of section.entries) {
      const hit = scoreEntry(entry, section, q, prose);
      if (!hit) continue;
      // Two things have to be true to head the list: the query named it, and
      // the name is something you would type. A section heading that happens
      // to contain the word is a note about it, not the thing itself.
      const top = hit.tier === 'name' && isCodeName(entry.name);
      (top ? named : mentions).push({ entry, section, score: hit.score });
    }
  }
  const byScore = (
    a: { score: number },
    b: { score: number },
  ): number => b.score - a.score;
  named.sort(byScore);
  mentions.sort(byScore);

  const shown = mentions.slice(0, MENTION_LIMIT);
  const hidden = mentions.length - shown.length;
  return {
    names: named.map((s) => renderResultEntry(s.entry, s.section)).join(''),
    mentions: shown.length === 0 ? '' : [
      '<div class="doc-results-divider">in the guide</div>',
      ...shown.map((s) => renderResultEntry(s.entry, s.section)),
      hidden > 0
        ? `<div class="doc-results-more">${hidden} more ${hidden === 1 ? 'entry mentions' : 'entries mention'} it</div>`
        : '',
    ].join(''),
  };
}

/**
 * What a #docs= link opens: one of the tabs, or a section such as about, by
 * the word on it. Anything else is looked up. Links made while the scenes and
 * the raw channels had tabs of their own in the docs still arrive.
 */
export function docsTarget(topic: string):
  { tab: DocCategory; section?: string } | { page: 'scenes' } | { search: string } {
  const word = topic.toLowerCase();
  if (word === 'examples' || word === 'scenes') return { page: 'scenes' };
  if (word === 'reference') return { tab: 'fixtures', section: 'low-level dmx' };
  const tab = DOC_TABS.find((t) => t.id === word || t.label === word);
  const section = DOCS.find((s) => s.title.toLowerCase() === word);
  // A tab and the section it is named after: the section, which may be a long
  // way down the tab.
  if (tab) return section?.category === tab.id ? { tab: tab.id, section: section.title } : { tab: tab.id };
  if (section?.category === 'examples') return { page: 'scenes' };
  if (section) return { tab: section.category ?? 'patterns', section: section.title };
  return { search: topic };
}

/** A row of the recent scenes list. */
export interface RecentRow {
  id: string;
  name: string;
  /** When it was last used, and how long it is. */
  about: string;
  /** Just taken off the list: the row offers it back. */
  gone?: boolean;
}

function recentRow(r: RecentRow): string {
  const id = escapeHtml(r.id);
  if (r.gone) {
    return `
    <div class="recent-row gone" role="status">
      <span class="doc-signature">removed ${escapeHtml(r.name)}</span>
      <button type="button" class="scene-action" data-restore-recent="${id}">undo</button>
    </div>`;
  }
  return `
    <div class="recent-row">
      <button type="button" class="doc-link" data-open-recent="${id}">
        <span class="doc-link-label">
          <span class="doc-name">${escapeHtml(r.name)}</span>
          <span class="doc-signature">${escapeHtml(r.about)}</span>
        </span>
        <span class="doc-link-arrow">open</span>
      </button>
      <button type="button" class="recent-forget" data-forget-recent="${id}" title="Remove from this list" aria-label="Remove ${escapeHtml(r.name)} from recent scenes">×</button>
    </div>`;
}

/** Raised by a row that opens a page of the docs: its tab, or a section. */
export const DOCS_TOPIC_EVENT = 'gobo:docs-topic';

/**
 * Make the rows in `el` work, wherever they are shown: on their own page or
 * among the results of a search.
 *
 * Each click is announced as an event that bubbles, because what it does is
 * not this module's business. Putting a scene in the editor, say, may have to
 * ask about unsaved work first.
 */
export function wireRows(el: HTMLElement): void {
  const say = (type: string, detail: string | undefined): void => {
    if (detail) el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));
  };
  el.addEventListener('click', (ev) => {
    const row = (ev.target as HTMLElement).closest<HTMLElement>(
      '[data-load-example], [data-open-recent], [data-forget-recent], [data-restore-recent], [data-scene-action], [data-panel-link], [data-tab-link], .doc-try',
    );
    if (!row) return;
    const d = row.dataset;
    say('gobo:load-example', d.loadExample);
    say('gobo:open-recent', d.openRecent);
    say('gobo:forget-recent', d.forgetRecent);
    say('gobo:restore-recent', d.restoreRecent);
    say('gobo:scene-action', d.sceneAction);
    say(OPEN_PANEL_EVENT, d.panelLink);
    say(DOCS_TOPIC_EVENT, d.tabLink);
    if (row.classList.contains('doc-try')) say('gobo:try-example', row.previousElementSibling?.textContent ?? undefined);
  });
}

export interface ScenesPanel {
  /** Fill in the recent scenes. */
  showRecent(rows: readonly RecentRow[]): void;
}

/** Render the scenes page: yours, the recent ones and the bundled ones. */
export function renderScenes(body: HTMLElement): ScenesPanel {
  body.innerHTML = DOCS.filter((s) => s.category === 'examples').map(renderSection).join('');
  wireRows(body);
  return {
    showRecent(rows) {
      body.querySelector('.recent-scenes')!.innerHTML = rows.length === 0
        ? '<p class="doc-blurb">Nothing yet.</p>'
        : rows.map(recentRow).join('');
    },
  };
}

export interface DocsPanel {
  /** Show a tab, or a section of one. The caller opens the panel. */
  show(target: { tab: DocCategory; section?: string }): void;
}

/** The sections of a tab, as links to them. A tab with a few needs none. */
function renderIndex(tab: DocCategory): string {
  const sections = DOCS.filter((s) => (s.category ?? 'patterns') === tab);
  if (sections.length < 5) return '';
  return `
    <nav class="doc-index" data-category="${tab}" aria-label="sections">
      ${sections.map((s) => `<button type="button" data-section="${escapeHtml(s.title)}">${escapeHtml(s.title)}</button>`).join('')}
    </nav>`;
}

/** Render the docs content into the panel body. */
export function renderDocs(body: HTMLElement): DocsPanel {
  body.innerHTML = `
    <div class="doc-tabs" id="doc-tabs" role="tablist">
      ${DOC_TABS.map(
        (t) =>
          `<button type="button" class="doc-tab${t.id === DEFAULT_TAB ? ' active' : ''}" data-tab="${t.id}" role="tab">${escapeHtml(t.label)}</button>`,
      ).join('')}
    </div>
    <div class="doc-sections" id="doc-sections">
      ${DOC_TABS.map((t) => renderIndex(t.id) + DOCS.filter((s) => (s.category ?? 'patterns') === t.id).map(renderSection).join('')).join('')}
    </div>`;

  const tabsBar = body.querySelector<HTMLElement>('#doc-tabs')!;
  const sectionsEl = body.querySelector<HTMLElement>('#doc-sections')!;
  wireRows(body);

  /** Show one tab. Used by the tab bar and by the rows that link to one. */
  const switchTab = (next: DocCategory): void => {
    tabsBar.querySelectorAll<HTMLElement>('.doc-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === next);
      b.setAttribute('aria-selected', String(b.dataset.tab === next));
    });
    sectionsEl.querySelectorAll<HTMLElement>('[data-category]').forEach((el) => {
      el.classList.toggle('hidden', el.dataset.category !== next);
    });
    body.scrollTop = 0;
  };

  const goTo = (title: string): void => {
    [...sectionsEl.querySelectorAll<HTMLElement>('.doc-section-title')]
      .find((h) => h.textContent === title)
      ?.scrollIntoView();
  };

  tabsBar.addEventListener('click', (ev) => {
    const next = (ev.target as HTMLElement).closest<HTMLElement>('.doc-tab')?.dataset.tab;
    if (next) switchTab(next as DocCategory);
  });
  sectionsEl.addEventListener('click', (ev) => {
    const title = (ev.target as HTMLElement).closest<HTMLElement>('[data-section]')?.dataset.section;
    if (title) goTo(title);
  });

  switchTab(DEFAULT_TAB);

  return {
    show({ tab, section }) {
      switchTab(tab);
      if (section !== undefined) goTo(section);
    },
  };
}
