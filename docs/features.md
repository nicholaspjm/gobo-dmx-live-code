# What gobo does

- `Ctrl+Enter` runs the code, and it takes effect on the next tick
- Strudel's own syntax: bare signals (`sine.slow(4)`), quoted mini-notation (`wash.dim('1 - 1 -')`), curried changes (`.every(4, fast(2))`), labelled blocks, and `_` to mute, with no JavaScript functions to write
- Strudel's music ideas ported to light: per-step fades (`.fadeIn`, `.settle`, `.fadeOut`, and Strudel's `.attack`/`.release` reading the same), palettes where Strudel has scales (`.palette(warm)`), a position across a group where it has stereo pan (`.across(saw)`), and looks you switch between where it has labelled patterns (`verse: { … }`, `cue(verse, chorus)`)
- One-line chases: `rig.each('1 - - -'.fadeOut(2))` runs a pattern on every light, each a step later
- 512 channels per universe, multiple universes via `uni()`
- A 512-bar channel strip and a fixture simulation, drawn at 30 fps
- Built-in fixture profiles for RGB, RGBW, moving heads and strobes, and custom definitions
- Pixel strips, `rgbStrip()` / `rgbwStrip()`, with per-pixel, grid and chase helpers
- Output to Art-Net 4, sACN (E1.31), OSC, a USB DMX interface over WebSerial with nothing installed, TouchDesigner directly, or mock
- One working scene, autosaved to the browser as you type, and a list of the last forty
- "My rig": your lights patched once, on the fixtures tab, for every scene to use
- Faders, knobs and pads on a MIDI controller: `midi(74)`, `pad(36)`, `pads(36, 37)`. Touch the control and its number fills itself in
- Tap tempo with `Alt+T` and sync with `Alt+S`, from inside the code
- Two tabs on one rig: the one run last has the lights, and the other says so
- Follows a MIDI clock from a DJ mixer, Ableton, a drum machine or a Strudel tab
- Opens with no internet in a browser that has opened it before
- A share link that holds the whole scene, with no server involved
- 23 bundled scenes, on the scenes tab: short ones to learn from, starters for common rigs, and a full set
- 2,271 real lights by make and model, from the [Open Fixture Library](https://github.com/OpenLightingProject/open-fixture-library) and [QLC+](https://github.com/mcallegari/qlcplus), searchable on the fixtures tab and in autocomplete. Imports GDTF, QLC+, Open Fixture Library and gobo files.
- Built-in, library, saved and session fixtures on one fixtures tab. The add to scene button on any of them writes the `fixture()` lines for as many as you own, at the next free address
- The outputs panel lists the networks your computer is on and writes the `artnet()` line that reaches them, finds the Art-Net nodes on them, and says when a scene sends somewhere the rig cannot hear
- Errors name their line and tint it, and a misspelt name gets a "did you mean"
- One panel behind the ☰ button (docs, scenes, fixtures, outputs, settings, log) with one search over all of it, plus hover help and autocomplete in the editor
- 39 themes in five groups: gobo's own thirteen, named after the lights they look like (`tungsten`, warm charcoal and terracotta, by default), plus basics, monochrome (including red night, which keeps a booth's night vision), accessibility (high contrast at 7:1, colour-blind safe, no blue light) and performance (a dim booth theme, projector, daylight). Every one holds text and syntax colours to at least 4.5:1, and a black background setting puts any dark theme on true black
- Semantic highlighting: fixtures, patterns, colour channels, movement, pixel methods and output config each get their own colour

## Pattern examples

```js
// Pulse channel 1 over 2 bars
ch(1, sine.slow(2))

// Fast strobe on channel 5
ch(5, square.fast(8))

// RGB fixture on channels 10-12
rgb(10, sine, 0, cosine.slow(3))

// Static value
ch(3, 200)
ch(7, 0.75)

// Set tempo
setBPM(140)

// A chase across 4 channels, each a quarter of a bar behind the last
ch(1, '1 - - -'.fadeOut(2))
ch(2, '- 1 - -'.fadeOut(2))
ch(3, '- - 1 -'.fadeOut(2))
ch(4, '- - - 1'.fadeOut(2))

// Named fixture access
fixture(1, 'rgb').red(sine)

// Multi-universe
uni(2, 1, sine.slow(4))
```
