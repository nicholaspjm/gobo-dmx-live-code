/**
 * Bundled example scenes.
 *
 * The demos that ship with gobo. They are read-only content held in the
 * source and loaded into the working buffer on request; once the user edits
 * one, it is their buffer.
 *
 * The code strings are working, rehearsed scenes: treat them as content and
 * leave their formatting alone. buffer.ts also recognises an untouched copy of
 * any of them by exact string match (see isStaleSeed), so any edit to a code
 * string, comments included, makes existing untouched copies count as user work.
 *
 * buffer.ts seeds a brand-new buffer from EXAMPLES[0], so the first entry is
 * what a first-time visitor sees. It is kept to two lines on purpose: the
 * reference is one click away, and the full tour is its own entry.
 */

// These live as files of their own in demos/, where they are read and edited as
// scenes; the app bundles the same text.
import showcaseCode from '../../../demos/showcase.js?raw';
import rhythmCode from '../../../demos/rhythm.js?raw';
import fadesCode from '../../../demos/fades.js?raw';
import coloursCode from '../../../demos/colours.js?raw';
import chaseCode from '../../../demos/chase.js?raw';
import stripCode from '../../../demos/strip.js?raw';
import gridCode from '../../../demos/grid.js?raw';
import headsCode from '../../../demos/heads.js?raw';
import looksCode from '../../../demos/looks.js?raw';
import pageCode from '../../../demos/page.js?raw';
import lightShowCode from '../../../demos/light-show.js?raw';
import oneLightCode from '../../../demos/setup-one-light.js?raw';
import parsCode from '../../../demos/setup-pars.js?raw';
import twoHeadsCode from '../../../demos/setup-two-heads.js?raw';
import blindersCode from '../../../demos/setup-blinders.js?raw';
import pixelBarsCode from '../../../demos/setup-pixel-bars.js?raw';
import tapeCode from '../../../demos/setup-tape.js?raw';
import ledWallCode from '../../../demos/led-wall.js?raw';
import buildAndDropCode from '../../../demos/build-and-drop.js?raw';

/** Which list on the scenes tab an example is in. */
export type ExampleKind = 'lesson' | 'starter' | 'advanced' | 'longer';

export interface Example {
  /** Stable id, safe to persist in a menu or a URL. Never reuse an id for
   *  different code, or an old link resolves to the wrong scene. */
  id: string;
  /** Short human label, shown in the list and in the status line that
   *  confirms a load. */
  label: string;
  /** One line saying what the example demonstrates, shown in the menu. */
  blurb: string;
  kind: ExampleKind;
  code: string;
}

export const EXAMPLES: Example[] = [
  {
    id: 'hello',
    label: 'start here',
    blurb: 'Two lines: patch an RGB wash and fade a colour across it.',
    kind: 'lesson',
    // What a new browser opens on.
    //
    // Patch a fixture and give a channel a pattern, the same shape as every
    // later scene. The second comment line says how to reach real lights,
    // which is the usual next question. There is no output call, so the first
    // run cannot warn about a rig that is not there, and the sim panel shows
    // the result with nothing plugged in.
    code: `// ctrl+enter to run · ctrl+space to stop · ☰ top right for docs
// real lights: click the connection light, top right, and pick an output
const wash = fixture(1, 'rgb')
wash.color(sine.slow(2), 0, cosine.slow(2))
`,
  },
  // One idea each. Every commented line swaps in for the live line above it.
  {
    id: 'rhythm',
    label: 'a rhythm in quotes',
    blurb: 'One light and one string: steps, rests, brackets and euclid.',
    kind: 'lesson',
    code: rhythmCode,
  },
  {
    id: 'colours',
    label: 'colours in time',
    blurb: 'Colour names in a pattern, and a palette stepped by number.',
    kind: 'lesson',
    code: coloursCode,
  },
  {
    id: 'fades',
    label: 'fades and tails',
    blurb: 'What each step does after it lands, in beats.',
    kind: 'lesson',
    code: fadesCode,
  },
  {
    id: 'chase',
    label: 'a chase across four pars',
    blurb: 'One pattern, every light a step behind the last.',
    kind: 'lesson',
    code: chaseCode,
  },
  {
    id: 'strip',
    label: 'a pixel strip',
    blurb: 'A gradient along 24 pixels with a pattern running over it.',
    kind: 'lesson',
    code: stripCode,
  },
  {
    id: 'grid',
    label: 'a pixel grid',
    blurb: 'Sweeps across, down and corner to corner.',
    kind: 'lesson',
    code: gridCode,
  },
  {
    id: 'heads',
    label: 'moving heads',
    blurb: 'Four heads in a fan that sweeps.',
    kind: 'lesson',
    code: headsCode,
  },
  {
    id: 'looks',
    label: 'two looks and a cue',
    blurb: 'Named blocks picked with alt+1 and alt+2.',
    kind: 'lesson',
    code: looksCode,
  },
  {
    id: 'page',
    label: 'no lights needed',
    blurb: 'The page behind the code is the light.',
    kind: 'lesson',
    code: pageCode,
  },
  // A common rig each, with a few looks ready to pick. They use lights from the
  // library, so somebody with that rig swaps the ids and addresses and plays.
  {
    id: 'one-light',
    label: 'one light',
    blurb: 'A single LED par.',
    kind: 'starter',
    code: oneLightCode,
  },
  {
    id: 'pars',
    label: 'a row of pars',
    blurb: 'Six RGBW pars, side by side.',
    kind: 'starter',
    code: parsCode,
  },
  {
    id: 'two-heads',
    label: 'two moving heads and four pars',
    blurb: 'A small mobile rig.',
    kind: 'starter',
    code: twoHeadsCode,
  },
  {
    id: 'blinders',
    label: 'a strobe and two blinders',
    blurb: 'Flashes hard on the last look. It starts gently.',
    kind: 'starter',
    code: blindersCode,
  },
  {
    id: 'pixel-bars',
    label: 'two pixel bars',
    blurb: 'Sixteen pixels as one row, and a swatch for the colour.',
    kind: 'starter',
    code: pixelBarsCode,
  },
  {
    id: 'tape',
    label: 'LED tape',
    blurb: '150 pixels on one controller, such as WLED.',
    kind: 'starter',
    code: tapeCode,
  },
  {
    id: 'led-wall',
    label: 'LED wall',
    blurb: '432 pixels over three universes, patched by one loop. Waves, rain and scans that cross every panel.',
    kind: 'advanced',
    code: ledWallCode,
  },
  {
    id: 'build-and-drop',
    label: 'build and drop',
    blurb: 'Sixteen bars that run themselves on 22 lights: a build that doubles, one dark bar, then the drop. Strobes.',
    kind: 'advanced',
    code: buildAndDropCode,
  },
  {
    id: 'small-rig',
    label: 'four pars and a strobe',
    blurb: 'A small hardware rig: patch by address, a palette across a group, a chase, a strobe fill.',
    kind: 'starter',
    // A typical first rig, using built-in fixture types only so it runs
    // against hardware with nothing defined. Each commented alternate swaps
    // in for the line above it.
    code: `// four pars and a strobe · the usual first rig
// patch each light at the DMX address set on the fixture itself
// artnet('2.255.255.255')   // pick your network in the outputs panel
setBPM(124)

const par1 = fixture(1, 'dim-rgbw')
const par2 = fixture(6, 'dim-rgbw')
const par3 = fixture(11, 'dim-rgbw')
const par4 = fixture(16, 'dim-rgbw')
const pars = group(par1, par2, par3, par4)
const strb = fixture(21, 'strobe')

// ── colour · a palette spreads across the group, end to end ────────
const warm = [amber, orange, red]
pars.color(warm)
// pars.color(red, amber, red, amber)
// pars.color('<red blue>')                      // all change each bar

// ── chase · every light runs it, each a step behind the last ───────
pars.each('1 - - -'.fadeOut(2))
// pars.each(sine.slow(4), 4)                     // a smooth wave
// pars.dim('1*8'.across(saw))                    // one light walks the rig
// pars.dim('1 1 1 1'.settle(0.5))                // all flash on the beat

// ── strobe · a fill at the end of every bar, dark the rest of it ───
strb.dim('- - - 1*4'.clip(0.5).flash())

// strb.dim('- - - -  - - - 1*4'.slow(2).clip(0.5))   // every other bar

// ── grand master · one fader for every light; drag the handle ───────
all(mul(slider(1)))
`,
  },
  {
    // The id is 'starter' although the label is 'language tour': ids are
    // persisted in menus and links, and changing one would break every saved
    // reference to it. The first-run scene is 'hello'.
    id: 'starter',
    label: 'language tour',
    blurb: 'Most of the language in one scene: patching, mini-notation, waveforms, groups, layering.',
    kind: 'longer',
    code: `// gobo · ctrl+enter run · ctrl+space stop · ☰ top right for the full reference
// commented lines are alternates: swap one in and run again

// pick an output when you have one · the sim below needs none
// artnet('2.0.0.100')   // or usb() · td() · sacn(1) · osc() · mock()
setBPM(120)           // one cycle = one bar = 4 beats

// ── patch · fixture(startChannel, id, universe = 0) · .viz adds a widget
const wash  = fixture(1, 'rgbw').viz('color')     // uni 0 · ch 1-4
const strb  = fixture(5, 'strobe').viz('meter')   // ch 5-6
const strip = rgbStrip(7, 10).viz('strip')        // ch 7-36, 3 per pixel
const lamp  = fixture(37, 'rgbw').viz('color')    // ch 37-40
const glow  = fixture(41, 'rgbw').viz('color')    // ch 41-44
const spot  = fixture(45, 'rgbw')                 // ch 45-48

// any layout · 'pixels' below is a nested RGBW strip
defineFixture('four-color-bar', {
  name: 'Four-Colour Moving Bar',
  manufacturer: 'Generic',
  type: 'generic',
  channelCount: 38,
  channels: [
    { offset: 0, name: 'direction',   type: 'control'   },
    { offset: 1, name: 'speed',       type: 'control'   },
    { offset: 2, name: 'effect',      type: 'control'   },   // 0 = direct pixels
    { offset: 3, name: 'effectSpeed', type: 'control'   },
    { offset: 4, name: 'dim',         type: 'intensity' },
    { offset: 5, name: 'strobe',      type: 'strobe'    },
    { offset: 6, name: 'pixels', type: 'strip', pixelCount: 8, pixelLayout: 'rgbw' },
  ],
})
const bar = fixture(1, 'four-color-bar', 1)       // uni 1 · ch 1-38
bar.pixels.viz('strip')
bar.dim()                                         // no value at all = full

// ── patterns · a quoted string is one bar, split evenly by its tokens
wash.red(  '1 - - -  - - 1 -  - - 1 -  - - - -'.glow())
wash.green('- - 1 -  1 - - -  - - - -  - 1 - -')
wash.blue( '- 1 - -  - - - 1  - <0 1> - -  1 - - 1')
wash.white('- - - 1  - - - -  - - - 1  - - - -')

// swap any of these into a channel above
// wash.red('1 [1 1] 1 -')                    // subdivide
// wash.red('1*16')                           // repeat
// wash.red('1@3 0.2')                        // hold three
// wash.red('1!3 0.2')                        // same, spelled out
// wash.red('<0 0.5 1>')                      // one per bar
// wash.red('1? 1? 1? 1?')                    // coin flip each
// wash.red('1(5,16)')                        // euclid
// wash.red('{1 0, 0.4 0.4 0.4}')             // polymeter, 2 against 3
// wash.red('1*16'.degradeBy(0.3))            // thinned at random
// wash.red('1 - - -, 0.25 0.25 0.25 0.25')  // layered, brightest wins

// ── longer than a bar · a string is ONE cycle, so .slow(n) ─────────
strb.dim(0.9)
strb.strobe(mini(\`
  - - - -    - - - -
  - - - -    - [1 1 1 1] - [1 1 1 1]
\`).slow(2).flash())

// ── waveforms · sine cosine square saw rand, chained left to right ─
lamp.red(sine.slow(4))
// lamp.red(sine.slow(4).segment(8))               // stepped
// lamp.red(sine.slow(8).rangex(0.01, 1))          // a fade the eye sees evenly
// lamp.red(sine.slow(4).range(1, 0))              // inverted
// lamp.red(sine.slow(2).mask('1 1 - -'))          // gated, keeps running
// lamp.red(sine.slow(4).struct('1 - 1 -'))        // rhythm from elsewhere
// lamp.red(sine.mul('1 0.25'))                    // one pattern scales another
// lamp.red('1 0.6 0.3 0'.iter(4))                 // rotates a step each bar
// lamp.red('1 0.6 0.3 0'.palindrome())            // there and back
// lamp.red('1 0.6 0.3 0'.linger(0.25))            // stutter on beat one
// lamp.red('1 - 1 -'.every(4, fast(2)))           // doubles every 4th bar
// lamp.red('1 1 1 1'.chunk(4, mul(0.2)))          // dip travels across
// lamp.red('1 0.5'.ply('<1 2 4 8>'))              // subdivides per bar
// lamp.red('1*8'.swingBy(1/3, 2))                 // stops marching

// ── fades · every step comes up, settles and goes out ──────────────
glow.blue('1 - - -'.fadeOut(2))                     // glows after the hit
// glow.blue('1 - 1 -'.fadeIn(0.5))                 // swells in
// glow.blue('1 1 1 1'.settle(0.25))                // a flash per beat

// ── per-pixel · .each(pattern): every pixel runs it, a step later ───
strip.color(blue)
strip.each(cosine.slow(2).range(-8, 1))           // the wave runs over the colour

bar.pixels.rainbowChase()                         // colour along the pixels, prebuilt
// bar.pixels.pixelGrid([[1,0,0,0], [0,0,1,0]]).repeat() // red/blue tile
// bar.pixels.pixel(0, 1, 0, 0, 0)                      // one pixel, red (rgbw)

// ── group · a fixture counts once, a strip once per pixel ──────────
const rig = group(wash, strip, bar.pixels)
// rig.each(cosine.slow(4).range(-6, 1), 4)       // one sweep, whole rig
// rig.mono('1*16'.across(rand).fadeOut(1))        // sparkle with tails
// rig.color(1, 0, 0)
// rig.red()
// rig.off()

// ── layering · brightest wins, so a layer adds without erasing ─────
bar.pixels.white('1 - - -'.range(-15, 1).off(0.25, mul(0.35)))
// bar.pixels.white('1 - - -'.echo(4, 0.125, 0.5)) // repeats, each dimmer
// bar.pixels.white(stack('1 - - -', sine.slow(8).mul(0.2)))

// ── movement ───────────────────────────────────────────────────────
bar.direction(sine.slow(8)); bar.speed(0.6)       // sweep
// bar.direction(saw.slow(6)); bar.speed(0.8)     // spin

// ── looks · a named block; alt+1 / alt+2 or the chips pick one ─────
spot.color(amber)
// or take that line out and give spot two looks
// verse: { spot.color(blue) }
// chorus: { spot.color(red) }
// cue(verse, chorus)
// bar.speed(0)                                   // freeze
`,
  },
  {
    id: 'four-color-bar',
    label: 'one custom fixture',
    blurb: 'One custom fixture end to end: defineFixture, pixel effects, movement.',
    kind: 'longer',
    code: `// four-colour bar · live demo
// every line at the bottom runs on ctrl+enter; comment one out to turn it off.

// pick an output when you have one · the sim below needs none
// artnet('2.0.0.100')   // or usb() · td() · sacn(1) · osc() · mock()
setBPM(120)

// ── define a custom fixture ───────────────────
// defineFixture(id, def) registers a channel layout under a name we can
// reference below. 38 channels total: 4 macro/control channels, master
// dim + strobe, then an 8-pixel RGBW strip (32 chs) starting at offset 6.
// offsets are 0-based relative to whatever startChannel we instantiate at.
defineFixture('demo-bar', {
  name: 'Four-Colour Moving Bar',
  manufacturer: 'Generic',
  type: 'generic',
  channelCount: 38,
  channels: [
    { offset: 0, name: 'direction',   type: 'control'   },
    { offset: 1, name: 'speed',       type: 'control'   },
    { offset: 2, name: 'effect',      type: 'control'   },
    { offset: 3, name: 'effectSpeed', type: 'control'   },
    { offset: 4, name: 'dim',         type: 'intensity' },
    { offset: 5, name: 'strobe',      type: 'strobe'    },
    { offset: 6, name: 'pixels',      type: 'strip', pixelCount: 8, pixelLayout: 'rgbw' },
  ],
})

// instantiate the fixture at universe 1, channel 1.
const bar = fixture(1, 'demo-bar', 1)
bar.pixels.viz('strip')
bar.dim(1)

// ── LIVE ──────────────────────────────────────
// swap one line in for the two live ones and ctrl+enter to apply.
// each block is a self-contained effect; the trailing comment is its label.

bar.pixels.color(cyan)
bar.pixels.each(cosine.slow(2).range(-7, 1), 2)                      // walk
// bar.pixels.fill(0, 0, 0, 1)                                       // solid white
// bar.pixels.white(sine.slow(8).range(0.1, 1).glow())               // breathe
// bar.pixels.white(mini('1 - - -').range(-15, 1).flash())           // pulse
// bar.pixels.white(mini('1 - 1 -').range(-15, 1).flash())           // double

// the walk above is a fade that passes through each pixel in turn. Its last
// number is how far apart the pixels run; lower the -7 for a wider band.
// bar.pixels.each(mini('1 - - - - - - -').fadeOut(2))               // chase with tails

// bar.pixels.rainbowChase({ cycles: 2, width: 0.14 })               // rainbow

// bar.pixels.pixelGrid([[1,0,0,0], [1,0,0,0], [1,0,0,0], [1,0,0,0], [0,0,1,0]]).hold() // half red, half blue

// bar.pixels.pixelGrid([[1,0,0,0], [0,0,1,0]]).repeat()             // red/blue tile
// bar.pixels.pixelGrid([[1,0,0,0], [0,1,0,0], [0,0,1,0]]).mirror()  // r/g/b symmetry
// bar.pixels.pixelGrid([[1,1,0,0]]).hold()                          // yellow hold

// movement (stack on top of any pixel effect)
// bar.direction(0.5); bar.speed(0)                                  // centre
// bar.direction(0); bar.speed(0)                                    // left
// bar.direction(1); bar.speed(0)                                    // right
// bar.direction(sine.slow(8)); bar.speed(0.6)                       // sweep
// bar.direction(saw.slow(6)); bar.speed(0.8)                        // spin
// bar.direction(sine.slow(1).range(0.4, 0.6)); bar.speed(0.5)       // wobble
// bar.speed(0)                                                      // freeze
`,
  },
  {
    id: 'light-show',
    label: 'a set that plays itself',
    blurb: 'Four looks on pars, moving heads and a strip, changing every eight bars.',
    kind: 'longer',
    code: lightShowCode,
  },
  {
    id: 'showcase',
    label: 'showcase',
    blurb: 'A full set for a 124 BPM track: moving bars, Atomics, pars and the page as a light, played live.',
    kind: 'longer',
    code: showcaseCode,
  },
];

/** Look up an example by id. Returns undefined for unknown ids so callers
 *  (a stale menu entry, a hand-edited link) can fail visibly instead of
 *  silently loading the wrong scene. */
export function getExample(id: string): Example | undefined {
  return EXAMPLES.find((e) => e.id === id);
}

/** The bundled scene this text is an untouched copy of, if it is one. */
export function exampleWithCode(code: string): Example | undefined {
  return EXAMPLES.find((e) => e.code === code);
}
