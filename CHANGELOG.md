# Changelog

All notable changes to gobo are recorded here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.12.1] - 2027-01-02

Tested on simulated lights and a simulated USB box, not on real ones. A USB box that runs
on a slow serial line may hold its last look if the tab closes while the lights are on, so
press stop before closing.

### Fixed

- **The lights keep their full rate while the tab is hidden.** On a Mac, putting
  another tab in front of gobo cut the output from 40 frames a second to about five.
  A hidden tab now holds a silent audio output open while a scene is sending to lights,
  which stops the browser slowing it down. The desktop app was not affected.
- **A long set no longer slows down.** The longer a scene had been running, the more
  each frame could cost. At 120 BPM a strip of 150 pixels dropped to about nine frames
  a second an hour and fifty minutes in, and again later on. Frames now cost the same
  however long the set has run, and less than half of what they did at the start.
- **Docs search knows more words.** Blink, faster, IP address, LED strip, warm white and others
  find the entry that does it.
- **The question before closing is there from the first second** of a run, in the app and in a tab.
- **The Mac app's menu says gobo.** About, Hide and Quit had its internal name, gobo-desktop.
- **Edit > Redo works in the app.** Only its keys did.
- **A page with nothing moving uses less of the computer.** It redrew levels, colours and the tempo
  many times a second with nothing changing.
- **Large pixel rigs start at once.** Running a chase over 1,360 pixels held the page, and
  the lights, for about two seconds. It takes a few hundredths of a second.
- **A chase with fades over a large pixel rig keeps its full rate.** Over 1,360 pixels it
  ran at about 18 frames a second.
- **The lights come back about two seconds after the connector does.** After an outage of more
  than half a minute the page could take another half minute to notice. It now tries
  every two seconds while a scene sends through the connector or the outputs panel is
  open. `td()` does the same.
- **`open` and `close` fade.** Used as a level they stayed at 0 or full, then jumped.
- **Clearer errors for common slips.** Curly quotes, a missing quote, `#ff0000` or an
  address without quotes, `001`, a light's name without quotes, a light used before it is
  made, a count of 0 or 0.5, a stray pair of brackets and a mistyped fixture name each say
  what to type, with the line.
- About thirty statements in the docs did not match what gobo does. `flash()` hits once a
  bar and `flash(4)` on every beat, `.echoWith()` repeats without fading, `.solo()` goes on
  the last line, and the connector's first terminal window has to stay open until you next
  log in.
- Smaller fixes: amber and gold glow in their own colour in the sim, a white colour swatch
  can be seen on a white theme, and Enter in the tempo box goes back to the code.
- An output kept from an earlier run says so when it is not reached, and the notice about
  the connector closes when the scene changes to an output that does not need it.
- **Stop works when a scene freezes the app.** A loop that never ends held the lights
  on the last look, and stop did nothing. Now `ctrl+.` ends the scene, the lights go
  dark within about a second, and the editor restarts with your code. Any other key or
  click brings up a question after about 15 seconds.
- **A USB box no longer keeps a crashed page's look.** gobo darkens the box when it
  connects to it, and the last frame has room to leave whole when the page closes.
- **The app refuses the microphone, the camera, location and reading the clipboard.**
  Scenes could use them without a question. The app also no longer fetches pages from
  other `http:` addresses for a scene.
- The connector quits when its terminal is closed. It could stay running and use more
  and more memory.
- A scene is saved before it runs, so one that freezes the page is not lost.

## [0.12.0] - 2026-12-26

### Added

- **Usage data, with a switch.** The website now sends anonymous counts of what gets
  used and what goes wrong, with no cookie and no ID. The app sends nothing unless you
  turn it on, and the connector never does. Nobody in the EU, the EEA or the UK is
  counted. Your code, names you made up and network addresses are never sent. Turn it
  off, or add details, under **usage data** in the settings. Do Not Track turns it off
  too. Everything that is sent is on the
  [privacy page](https://gobolive.cc/docs/privacy/).

## [0.11.0] - 2026-12-26

### Added

- **Six starter scenes** for common rigs: one light, a row of pars, two moving heads,
  a strobe and blinders, pixel bars and LED tape. Each has a few looks ready to pick.
  Open the closest one, put in your own lights and addresses, and play.
- **Two advanced scenes.** LED wall patches 432 pixels over three universes with one
  loop, and its waves cross every panel. Build and drop is a sixteen-bar sequence
  that runs itself on 22 lights.
- The scenes tab has four lists: starter scenes, advanced, one idea each and longer
  scenes.
- `group()` takes a list, so lights collected in a loop go in as they are:
  `group(pars)`.
- **Help for people new to lights**: what DMX, address, mode, universe and node mean,
  what a first real light needs, what to ask a venue, and what the lights do if
  something crashes. In the docs and in the questions page.
- `Cmd+Enter` runs the scene on a Mac, next to `Ctrl+Enter`.
- A scene that picks its own looks marks the one it is on in the cue bar.
- Removing a recent scene can be undone.
- A fixture search with many results has a button for the rest.

### Changed

- **`.each()` runs from the first light to the last**, and `.eachXY()` from left to
  right and top to bottom, as the docs always said. They ran the other way. A
  negative spread, `.each(pattern, -1)`, brings the old direction back.
- **A moving head the scene never points sits in the middle** of its pan and tilt. It
  used to go to the end of its travel.
- **A tapped or typed tempo stays** through every run and change of look, until the
  number in the code changes. The next run used to put the old one back.
- The strobe channels of 27 library lights are opened when the light is dimmed up.
  Their files call the closed position "off", so they stayed dark.
- `.eachXY()` on a big grid takes a half to a fifth of the time per frame, and big
  pixel grids are drawn with less work.
- Lights made in a loop are labelled as the code names them, such as `pars[3]`.
- An error takes two lines in the status bar, so what to change is not cut off.
- The app's outputs page is written for the app. It no longer talks about a connector
  or what a web page may do.
- The showcase opens brighter.

### Fixed

- `all(mul(…))` left a light at full when its pattern used `.across()`, `.jux()`,
  `.fan()`, `.gain()` or `.echo()`. A master at 0 now puts every light out.
- Fades after `.across()` and `.jux()` keep the tail of the step before.
- `.across()`, `.jux()` and `.fan()` work along a single strip.
- A light whose shutter is shut is drawn dark.
- The first ten minutes: two of its rhythms were steady light, not hits.
- Typing works straight away after closing the panel.
- Long lines no longer slide over the line numbers.
- The card over a drawn light fits on the screen, and shows pan and tilt.
- A warning about an output that was never reached goes away with the scene that
  asked for it.
- Adding four lights called "pars" names them `par1` to `par4`.

## [0.10.0] - 2026-12-26

### Added

- **2,271 real lights** by make and model, in 7,592 modes from 210 makers. Search
  the fixtures tab for what is printed on yours and press the number of channels
  set on its menu, or start typing inside `fixture(1, '')`. They come from the Open
  Fixture Library and QLC+.
- **Import a fixture file.** GDTF, QLC+ (.qxf) and Open Fixture Library files, as
  well as gobo's own. Use the button on the fixtures tab, or drop one on the page.
- **Find Art-Net nodes.** A button on the outputs page lists the nodes on your
  network with their universes, and writes the `artnet()` line for each. It needs
  this version of the app or connector.
- **Tempo from the keyboard.** `Alt+T` taps and `Alt+S` syncs, both from inside the
  code.
- **Shutters open by themselves.** A light whose shutter is shut at 0 gives light
  when it is dimmed up, unless the scene runs the shutter. A definition of your own
  says where with `open`.
- **Colour wheels take a colour.** `.color(red)` on a head with a wheel picks the
  nearest slot, so one line can colour a mixed row, and the drawn light shows it.

### Changed

- **Two tabs on one rig no longer fight.** The one run last has the lights, and the
  other says so. Stopping either one darkens the rig. Two computers on one
  connector work the same way.
- **Closing a tab that is lighting a rig asks first**, and so does the app.
- **Every theme can be read on a dim screen.** Labels, panel text and code in the
  docs were too faint in many of them.
- **The Mac app is signed and checked by Apple.** It opens without a trip to
  System Settings. If you have 0.9.0, download it again.

### Fixed

- A light with several heads moves the right one: each `pan` is paired with the
  fine channel of the same number.

## [0.9.0] - 2026-12-26

### Added

- **An app for Mac and Windows**, at [gobolive.cc/download](https://gobolive.cc/download/).
  It is the editor in its own window. It sends Art-Net, sACN and OSC straight out
  of the network port and works without the internet. If the connector is already
  running, the app sends through it and takes over if it stops.
- **Pads.** `pad(36)` is lit while a MIDI pad is held, fades out with `{ fade: 2 }`
  and becomes a switch with `{ toggle: true }`. `pads(36, 37)` is the one hit
  last, so a row of pads can choose a look in `cue()`.
- **MIDI fills itself in.** Leave the cursor inside `midi()` or `pad()` and touch
  the control. The outputs page lists every one you have touched, with its level.
- **One search** at the top of the panel, over the functions, fixtures, scenes,
  outputs and settings.
- **Font and panel position** in settings. Four fonts come with gobo and work
  offline, one of them made for easier reading. The panel opens from the right,
  the left or the bottom.
- **sACN by the network you choose.** `sacn(1, 100, '2.0.0.10')` goes out of the
  port that address is on, for a computer with wifi and a lighting cable.

### Changed

- **Scenes have their own tab** in the panel, next to the docs. The docs fit on
  one row of tabs, and long pages start with a list of their sections.
- **The code makes room for the panel** on a wide window, so the ends of the
  lines stay in view.
- **MIDI turns on by itself** when a scene that uses it runs.
- **`midi(74)` listens on every channel** unless you name one. It was channel 1.
  Write `midi(74, { channel: 1 })` for that.

## [0.8.0] - 2026-12-26

### Added

- **Settings chain.** `wash.color('red').dim('1 - 1 -')` works on one line, as in
  Strudel, on fixtures, strips and groups. One setting to a line still works.
- **`.dim()` on every light.** On an rgb par, a strip or a screen it scales the
  colour, whether the colour comes before it or after. It was an error on a
  light with no dimmer, and a group skipped those lights: `rig.dim(0.5)` now
  dims all of them.
- **`hue()`** is the colour wheel as a value: `wash.color(hue(saw.slow(8)))` goes
  round once in eight bars, and `strip.each(hue(saw.slow(4)))` is a rainbow
  along a strip.
- **`'x - x -'` is on and off**, as in a drum pattern.
- **Eleven more colour names**: coral, peach, gold, lime, mint, teal, sky,
  indigo, violet, lavender and rose. A scene can still use those words for its
  own lights.
- **Follow a MIDI clock.** The lights take their tempo and beat from a DJ mixer,
  Ableton, a drum machine or a Strudel tab. Turn it on under inputs in the
  outputs panel. If the clock stops, gobo carries on at the last tempo.
- **Works offline.** A browser that has opened gobo before opens it again with
  no internet, docs included. With a connection it is always the newest one, and
  the status bar says when a new version is ready for the next refresh.
- **Docs on the site**, at [gobolive.cc/docs](https://gobolive.cc/docs/): your
  first ten minutes, questions, TouchDesigner and the whole reference. A scene in
  them opens in gobo with one click.
- **My rig.** Patch your lights once, on the fixtures tab, and every scene can
  use them by name. A button copies them out of the scene in the editor. A scene
  with lights of its own still gets the addresses it asks for, and a share link
  carries the lights it uses.
- **Recent scenes.** The last forty scenes you ran or replaced are listed on the
  docs panel's examples tab, and one click opens one. Opening another scene no
  longer asks about the one it replaces, because it is in the list.
- **A slider writes its number into the code** when you let go, as Strudel's
  does, so a saved or shared scene comes back at the level you left.
- **Nine short scenes that teach one idea each**, on the docs panel's examples
  tab: rhythm, colours in time, fades, a chase, a pixel strip, a pixel grid,
  moving heads, looks, and a scene that needs no lights. Every commented line
  in them can be swapped in and changes the light.
- **A set that plays itself.** `gobolive.cc/#example=light-show` runs four looks
  on pars, heads and a strip, changing every eight bars.
- **Add to scene.** A docs example has a button that puts it in the scene, with
  any light it needs patched at a free address. It runs when you run it.
- **Solo a line** with `S$:`, as in Strudel. The other lines dim in the editor
  and the status bar says a solo is on.
- **`register()` takes arguments**, and a list of names.
- **More of Strudel's vocabulary**: `stepcat`, `timeCat`, `squeeze`, `randL`,
  `binary`, `zip`, `morph`, `setCps`, `setCpm`, `setbpm`, and `off`, `echo`,
  `mask`, `when`, `zoom`, `within` and others as changes inside `.every()`.
- **Every group setter a member has**: `rig.strobe('1 0')`, `rig.zoom(0.5)` and
  `rig.solo()`.
- **`.temp()` takes a pattern**: `wash.temp('<2700 6500>')`.
- **16-bit pan and tilt.** `.pan()` and `.tilt()` drive the fine channels of a
  head that has them. A fine channel the scene sets itself is left alone.
- **Four library fixtures**: a 4-channel dimmer pack, a 6-channel RGBWA+UV par,
  an 8-pixel RGB bar and a fogger.
- **The connector reports its own problems** on the status bar, the outputs
  panel and the log: a refused send, a bad setting, two universes on one sACN
  number, or an address that is this computer's own.
- **First visit.** A few lines where the lights go say what gobo is and which
  key to press. They are gone after the first run.
- **About and privacy** sections in the docs, with the version, the licence, the
  source of this version and the notices for every package gobo ships.
- **Scene files are back.** `Ctrl+S` saves the scene to a `.js` file, `Ctrl+O`
  (`Cmd+O` on a Mac) opens one, and a file dropped on the page opens too. Chrome
  and Edge ask where the first time and write to the same file
  after that. The same two are on the docs panel's examples tab, with **new
  scene** above them.
- **"loading a scene" in settings** picks what the lights do when another scene
  goes in the editor: stay on the last one, start a bundled example straight
  away, or stop first.
- **Links to the docs**: `#docs=fixtures` opens a tab, `#docs=fadeOut` looks up
  a word.
- **A button per universe** on the level strip.
- The computer is asked to stay awake while a scene runs.
- **`smooth()` glides from step to step**: levels, a head's position, and one
  colour into the next, as in `wash.color(smooth('<red blue amber>'))`.
- **`open` and `close`** are a ramp that happens once, for a build before a drop.
  `.flux()` is `.jux()` with the halves trading places every bar.
- **Strudel 1.3.0 is the pattern engine**, and more of its names work: `isquare`,
  `invert`, `per`, `stackLeft`, `chooseWith`, `isobite`, `base`, `print` and the
  rest that make sense for a light.
- **Alt+W and Alt+Q jump between blocks**, as in Strudel. Ctrl+Shift+Z is redo on
  Windows too.
- **`// @title Night drive`** at the top of a scene names the browser tab, and
  suggests the file name, as Strudel's does.
- **"tab key indents"** in settings, off to begin with.
- Pasting a scene that uses Strudel's `midin()`, `gamepad()`, motion or Hydra
  says what gobo has for the job.

### Changed

- Editing the `start` of a named slider moves its handle at the next run. It
  used to be ignored once the name had been seen.
- MIDI is offered in Firefox, which has had it since version 108.
- **Opening another scene leaves the lights on.** The last scene runs until you
  run the new one, as in Strudel, and the status bar says so. It used to stop
  the rig, which put the stage in the dark. A scene from a link or a file still
  never runs by itself.
- **Changing the output moves the show.** The old output goes dark and is let
  go. It used to hold its last look. A run that names no output keeps the one it
  has.
- **Stop sends a blackout on every press**, and one pressed while the connection
  is down is sent when it returns.
- **Stop leaves moving heads pointing where they are.** It used to send zeros to
  pan and tilt too, so every head swung round as it went dark. Closing the tab,
  stopping the connector and changing the output do the same. It works for heads
  patched with `fixture()`; a pan set with `ch()` is a channel like any other.
- **Stopping the connector darkens the rig first.**
  Closing a tab darkens what that tab was lighting, even with another open.
- **The live outline follows many more patterns**: those inside `stack()`,
  `cat()`, `.mul()`, `.range()`, `.pick([…])` and `.fill()`, and in backticks. A
  pattern the editor cannot place has no outline.
- **The tempo takes decimals**, and halve and double no longer round. A missed
  tap counts as two beats.
- **A group level reaches lights with no dimmer**, and takes white, amber and uv
  down with the colour. A scene that set white on such a par by hand will see
  the level apply to it too.
- **The language tour** gives waveforms, fades and looks a light each, so
  swapping a line in is visible. An untouched copy of an older bundled scene
  counts as your own work after this update, so it is kept in recent scenes.
- The browser's confirm boxes are a dialog in the page. The old ones froze the
  lights while they were open.
- Muted text and errors in the default theme have more contrast.
- Running the connector or building gobo from source needs Node 22.12 or later.
- "add to rig" on the fixtures tab is **add to scene**, which is what it does. My
  rig is the box above it.
- A scene whose output drops out says it is not getting through.
- **Hex colours work inside a pattern**: `wash.color('<#ff6600 #0044ff>')`. A
  misspelt colour that waits for a later bar, `'<red blue tomatto>'`, is an error
  when you run it. It used to be a dark step when its turn came.
- **Errors answer more of what people type**: `wash.gain()`, `wash.on()`,
  `wash.hue()`, `color('black')`, `color('rgb(255, 0, 0)')` (which ran and went
  dark), `rgb(1, 0, 0)`, `bpm()`, `cc()`, `import` and a fixture written
  `dimrgb`.
- **A colour in quotes works everywhere a bare one does**: `.pixel(0, 'red')`,
  `.row()`, `.column()`, `.pixelXY()` and `.each('#ff0000')` ran and stayed dark.
- `slider('mood', { start: 0.3 })` takes its options without a range, and
  `strip.chase(red).viz('strip')` draws the chase.

### Removed

- **The desktop app.** gobo is a website. For Art-Net, sACN and OSC, add the
  connector to it, or run `npm start` from a checkout, which does what the app
  did in a browser tab. An installed copy keeps working and gets no more
  updates.

### Fixed

- **USB: unplugging the interface shows at once, and plugging it back in carries
  on** with no click. Disconnecting from the panel sends a dark frame first.
- **Ctrl+enter pressed while gobo is still loading runs the scene** once it has.
  The press used to be refused, which a slow computer made easy to meet.
- **The send rate is the one you picked.** 44 Hz used to average about 31.
- **The show stays on the beat after a stall** of up to three seconds.
- **A slow receiver gets the newest frame.** It used to work through a queue, and
  a blackout waited at the end of it.
- **A run that fails leaves the playing scene whole**: sliders, colour wheels and
  look buttons went dead with it before.
- **Editing while a scene runs no longer breaks a look or block run.** Looks keep
  the edits that have not been run yet, and an error points at the right line.
- **A refresh keeps what you typed since the last run**, an old tab no longer
  writes over newer work from another, and a browser that will not store the
  scene says so.
- **An example you opened is still there after a refresh**, and so is one that
  came in a link. Until it was edited, a refresh put the opening scene back.
- **Share links made on this machine point at gobolive.cc.**
- **Holding the stop key counts as one press.** In freeze mode the repeats
  blacked the rig out.
- **A pattern that fails while it plays is reported** against its channel. It
  used to go dark in silence.
- **Clearer errors**: a mistake in a pattern's text is one sentence, a name
  declared twice says which line, and a mistyped method suggests ones the light
  has.
- **`.chase().down()` and `.pixelGrid().repeat()` no longer warn** that a channel
  was set twice, and neither do `.solo()` and `.off()` after a look.
- **`bar.pixels.solo()` keeps the bar lit.** It blacked out the whole rig.
- **CMY heads mix colours the right way round.**
- A wheel slot at DMX value 1 is sent as 1, not 255.
- A fixture whose channels overlap is refused, naming both.
- An amber, white or uv channel is no longer taken for the master dimmer.
- The sim draws amber, uv, warm, cold and CMY lights in their own colour.
- Sliders, swatches and meters stay with their line as you type.
- Formatting keeps what you type while it works.
- Search results in the docs for scenes and panels can be clicked.
- The hints name the right keys when "block on ctrl+enter" is on.
- **Undo goes back to a scene you replaced**, however much you have typed since.
  It used to forget after about a hundred edits.
- **The docs examples do what they say.** Several left a light simply on, one
  failed, and the TouchDesigner recipe for `td()` named an operator that cannot
  accept a connection. It uses the Web Server DAT now.
- **Opening a scene no longer blacks out a rig that stop had left holding a
  look.** It counted as the second press of stop.
- **A look button cannot start a scene that is no longer in the editor.** After
  opening another scene, it ran the old one.
- **USB: stop leaves moving heads pointing where they are on any universe.** With
  a scene that was not on universe 0, the lamp went out and the heads swung.
- **sACN no longer flashes black after a scene moves between universe 0 and the
  base universe**, which go out as the same one.
- **A failed run no longer changes a `register()` the playing scene uses.**
- **Looks chosen by a pattern match their buttons.** A channel a look leaves
  alone keeps what the scene set around the looks; it went dark before.
  `hush()` inside a look darkens that look and not the whole scene, and a
  `cue()` inside a look stays inside it.
- **`midi()` works inside a pattern**, as in `midi(7).mul(0.5)`.
- **Narrowing a slider's range takes effect on the run**, not when the handle is
  next moved.
- **`all()` with a change that gives nothing back is an error.** It darkened the
  rig in silence.
- **A `Set`, a list or a function of your own keeps the text you give it.** The
  live outline could turn it into a pattern, and the scene ran wrong.
- Ctrl+enter in the find bar runs the scene. In the replace box it used to
  replace a match.
- "Add to scene" on the outputs panel no longer replaces other code on the same
  line as the output.
- The instructions for starting the connector stay open while you read them.
- Art-Net universes above 32767 are refused. They arrived as another universe.
- The connector ignores a message it cannot read, where one kind could stop it.


## [0.7.5] - 2026-09-27

### Added

- **Short links to the bundled scenes.** `gobolive.cc/#example=showcase` opens
  the showcase, and the same works for every example (`hello`, `small-rig`,
  `starter`, `four-color-bar`). It asks first if the editor holds unsaved work,
  and an unknown name says so.
- **The showcase is a bundled example**, on the docs panel's examples tab,
  read from `demos/showcase.js` so there is one copy of it.

### Removed

- **The connector no longer accepts pages from `nicholaspjm.github.io`.** The
  app moved to gobolive.cc in 0.5.3 and the old address redirects there.

## [0.7.4] - 2026-09-27

### Changed

- **Minimal view hides the status bar and the editor's scrollbar too.** The
  status bar comes back while the pointer is on the bottom edge, and by itself
  when a run fails, so an error is never hidden. A new setting, hide status
  bar, turns this off. The code still scrolls with the wheel and keys.

### Fixed

- **A share link that cannot be read says so.** A link cut short or changed
  in copying used to do nothing, leaving the scene already in the editor on
  screen as if it were the one linked. The status bar now says the link could
  not be read and that the scene in the editor is untouched.

## [0.7.3] - 2026-09-27

### Added

- **The page as a light.** `screen(1, { background: true })` paints the area
  behind the code in that light's colour, so in minimal view the laptop or a
  projected screen is a fixture in the rig. It takes over from the black
  background setting while the scene runs, and the code keeps a dark shadow
  to stay readable.

### Changed

- **The showcase plays live by default.** `demos/showcase.js` now drives the
  two Four-Colour Moving Bars (with movement), the Atomics, the pars and the
  page background, as four layers muted and unmuted by hand, with each
  section's lines written out to swap in. The seven looks are still there,
  off, for anyone who prefers picking sections with keys.

## [0.7.2] - 2026-09-27

### Added

- **A showcase scene**, `demos/showcase.js`: 16 pixel bars, 4 Atomics, 5 pars
  and two screen lights, as a set of seven looks for a 124 BPM track, with
  muted layers to bring in live and an autopilot arrangement.

### Changed

- **Large pixel rigs run inside a frame.** Each frame's time is rounded to an
  exact binary fraction, which Strudel converts to its time format about ten
  times faster than an arbitrary decimal, and a pattern that several channels
  share (a pixel's level over its colour, the look a cue pattern chooses) is
  read once per frame. A cue pattern over a full rig went from about 54 ms a
  frame to 2 ms, and a 128-pixel chase over a colour stays under a few ms.

## [0.7.1] - 2026-09-27

### Added

- **`.log()`** writes each step's value to the log tab as it starts, once per
  step, as it does in Strudel.

### Changed

- **Strudel's sound controls say they do nothing here.** `.s()`, `.note()`,
  `.lpf()`, `.room()` and the rest are accepted, and the run's status now says
  they shape sound and change nothing on a light.
- **Pasted `await samples(…)` explains itself**, with its line: a scene runs
  straight through and loads fixtures, not samples.
- A missing method on a quoted pattern names the method as written
  (`a pattern has no .pianoroll()`) rather than the editor's internal rewrite,
  and suggests the nearest pattern method.
- `.each()` and `.eachXY()` take a spread written as a quoted number (`'2'`).
- Status badges, docs section tags and fixture tags are tinted rather than
  outlined, matching the borderless controls.
- Strudel is written with a capital S everywhere: docs, hover help, messages
  and comments.

## [0.7.0] - 2026-09-27

### Added

- **39 themes, in five groups.** Alongside gobo's own thirteen: basics (a
  plain light theme, solar dark and light, fjord, lavender gel, sodium lamp,
  neon sign, haze), monochrome (grey, paper, green and amber phosphor, cyanotype, sepia, and red night, which keeps a
  booth's night vision), accessibility (high contrast dark and light at 7:1,
  colour-blind safe dark, light and tritan, no blue light, low glare) and
  performance (a dim booth theme for a dark room, pure black, projector,
  daylight). The new ones are generated from a few choices each, with every
  colour tuned to a contrast target, and a test holds every theme, old and
  new, to 4.5:1. Two of the originals missed it on their muted text (glow
  tape, safelight) and are fixed.
- **gobo starts from the computer's accessibility settings.** With reduce
  motion on, gobo starts with its animations off; with increase contrast on,
  it starts on the high-contrast theme, light or dark to match. A choice made
  in settings overrides them.
- **A black background setting**, under the theme: the page on true black
  under any dark theme, all the time rather than only in minimal view.
  Lights drawn on screen keep their own colours.
- **Strudel's `.color()` on a pattern colours its steps.** `'1 0.5'.color('red blue')`
  handed to a light is a full red then a half blue, where it was white.
- **Fade lengths can be patterns**, as Strudel's envelope lengths are:
  `.fadeOut('<0.5 2>')` gives a short tail one bar and a long one the next,
  each step reading its own.
- **`.clip()` and `.legato()` set how long each step stays lit.** In Strudel
  they are how long a note sounds; for a light, `'1*8'.clip(0.25)` is eight
  short flashes, and a `.fadeOut()` after it starts where the flash ends.

### Changed

- **Plainer labels and writing throughout.** Settings sections are style,
  editor, running, monitoring and minimal view, with short setting labels
  (active line, line wrapping, block on ctrl+enter, live outlines). Docs
  headings are plain names (stopping, live outlines, looks, screen light),
  and the docs, hover help, messages, README and code comments were edited
  to state things directly. Lighting and live-coding terms are unchanged.

- **A pattern on a line of its own is pointed out.** In Strudel `'1 0'.fast(2)`
  on its own line plays; here it reaches no light, so the status bar now says
  which line and how to hand it to one. The docs' examples that were bare
  fragments now show a light too.
- Scrollbars and dropdown lists follow the theme, dark on a dark theme and
  light on a light one, where they were always the browser's light default.
- Fades are back to their earlier speed on long strips: the second look at
  a continuous signal is only taken when the pattern has one.

## [0.6.0] - 2026-09-27

### Added

gobo now reads the way Strudel does, and Strudel's ideas about sound are
ported to light rather than borrowed as words: a note's envelope is a step's
fade, a stereo position is a place along the rig, a scale is a palette, the
global transform is a grand master, and a labelled block is a look.

- **A quoted string is a pattern everywhere, as in strudel.** A chain can
  start on one (`'1 0'.fast(2)`, `"1 - - -".fadeOut(2)`), and a string works
  wherever Strudel takes a pattern (`.fast('<1 2>')`, `stack('1 0', '0 1')`)
  and anywhere a level or a colour is taken: `wash.dim('1 - 1 -')`,
  `wash.color('<red blue>')`, `sine.struct('1 - 1 1')`. `wash.color('red')`
  works where it used to be an error, and a word that is not a colour is
  still named on the run. A string's own methods (`'a b'.split(' ')`) are left
  alone.
- **Strudel code runs as written in more places.** Signals work without
  brackets (`sine.slow(4)`, as Strudel writes them, as well as `sine()`),
  Alt+Enter and Alt+. run and stop as they do in Strudel, `.velocity()` folds
  into the level like `gain`, Strudel's underscore spellings of the visuals
  gobo shares with it (`._scope()`, `._punchcard()`, `._spiral()`) draw gobo's,
  and `seq`, `arrange`, `xfade`, `mouseX`/`mouseY` and the bipolar signals are
  bound. Strudel's words for sound (`s`, `note`, `n`, `._pianoroll()`) are
  answered in lighting terms rather than aliased: a light has levels, not
  notes, so the error says what the lighting form is.
- **Changes as values**, the way Strudel curries them: `.every(4, fast(2))`,
  `.chunk(4, mul(0.2))`, `.off(0.25, mul(0.4))`, `register('punch', range(-4,
  1))`. fast, slow, early, late, rev, mul, add, range and the rest are bound
  at the top level. gobo's lighting changes are values too
  (`.every(2, fadeOut(2))`, `all(fadeOut(1))`, `across`, `jux`, `settle`,
  `adsr`), and more of Strudel's curried changes are bound: every, struct,
  chunk, sometimes, often, rarely, euclid, swingBy, superimpose, inside,
  outside, firstOf, lastOf and others.
- **Fades, `.jux()` and `.across()` work on colour patterns**:
  `'red - - -'.fadeOut(2)` fades a colour out after each step, and
  `group.color(seq(red, blue).jux(rev))` runs the colours one way on the left
  half of the rig and the other way on the right.
- **`arrange` and `polymeter` take quoted patterns**, as the other pattern
  functions do.
- **Hex colours** where a colour is taken: `wash.color('#ff8800')`.
- **`true` reads as on**, where a level is taken.
- **Looks are named blocks, and an underscore mutes**, as Strudel writes them:
  `verse: { wash.color(blue) }`, `cue(verse, chorus)`, and `_verse:` or `_$:`
  keeps a block or a line in view without running it. The older object form
  still works.
- **Fades per step.** `.fadeIn(beats)` brings each step of a pattern up,
  `.fadeOut(beats)` lets it keep glowing after the step ends, and
  `.settle(beats, level)` drops each hit to a held level, or to nothing, which
  makes every step a flash. A chase gets its tail: `rig.each('1 - - -'
  .fadeOut(2))`. This is Strudel's note envelope ported to light, so
  Strudel's own `.attack()`, `.decay()`, `.sustain()`, `.release()` and
  `.adsr('a:d:s:r')` now do the same thing in seconds, where they used to
  attach a setting no light read.
- **`each(pattern)`**: every light in a group, or pixel on a strip, runs the
  pattern a step later than the one before, as a desk's phase spread, so
  `rig.each(sine)` is a wave along the rig and `rig.each('1 - - -'
  .fadeOut(2))` a chase with tails, with no function to write. `eachXY(pattern,
  across, down)` does the same over a grid.
- **A colour chase is `.each()` of colours**: `pars.each('<red amber blue>')`
  puts each colour on the lights a step apart, and
  `strip.each(saw.slow(4).mul(3).palette(warm))` rolls a palette along a strip.
- **A chase over a colour keeps the colour.** On a colour strip or a par with
  no dimmer, `strip.color(red)` then `strip.each('1 - - -'.fadeOut(2))`
  is a red chase, as on a desk where colour and intensity are separate. It
  used to come out white, with a note that the red had been overwritten. With
  no colour set, a level is still white.
- **`.across(position)` places a step across a group**: 0 is the first light
  in the group, 1 the last, and a position between two is shared between them.
  `rig.dim('1*8'.across(saw))` walks one light along the rig;
  `.across(rand)` scatters. It is Strudel's stereo `.pan()` with the lights as
  the speakers, and a pasted `.pan()` does the same (on a moving head, `.pan()`
  is still the head's pan channel).
- **`.fan(width)` spreads a group out around a value**, as a desk fans a row
  of heads from a centre: `heads.pan(sine.slow(8).range(0.3, 0.7).fan(0.4))`.
  Groups gained `.pan()` and `.tilt()` for it. On a dimmer it grades brightness
  along the rig.
- **`.jux(change)` splits the rig**: across a group the left half runs the
  pattern and the right half the changed copy, so `rig.dim('1 - - -'
  .jux(rev))` mirrors a chase across the room. Strudel's jux did not survive a
  plain level; this is its right speaker as the right half of the lights.
- **`.palette(colours)`**: numbers pick colours, 0 the first, wrapping past the
  end and blending between two, so `'<0 1 2>'.palette(warm)` steps
  through a palette a bar at a time and `saw.slow(8).mul(3).palette(warm)`
  sweeps through it. Strudel's `.scale()` picks notes; a lighting palette is
  the scale a look picks from.
- **`all(change)` is a grand master.** Strudel's all() changes every pattern
  playing; here it changes every channel that makes light, after the rest of
  the scene, so `all(mul(slider(1)))` puts the whole rig's brightness on one
  fader. A fixture with a master dimmer has only that scaled, one without has
  its colour scaled, and pan, tilt and wheels are never touched. Raw `ch()`
  writes no fixture owns count as dimmers.
- **Sliders are patterns, and take Strudel's form.** `slider(0.8)` starts a
  fader at 0.8 (min, max and step can follow), named "slider 1", "slider 2" in
  order, with its handle on its own line. Named sliders still work. Either
  kind now chains (`.range()`, `.mul()`) and can be handed to a method, so
  `.fast(slider(1, 1, 8))` puts a strobe's rate on a fader.
- **Look names are marked and muted code is dimmed** in the editor, from the
  same reading of the source that runs it, so what is grey is exactly what is
  skipped.
- **Autocomplete for the kind of light** inside `fixture(1, '…')`: every fixture
  gobo knows, with its size, so `par-rgbw-7ch` is picked rather than spelled.
- **A word in a pattern where a level belongs is reported.** `'1 x 1'`, or
  a colour name in a pattern handed to `.dim()`, left that step dark with
  nothing said; the status bar now names the word and the channel.
- **Patch a rig from the fixtures tab.** Every fixture has "add to rig": say how
  many, the address set on the first one, the universe and a name, and it
  writes one `const par1 = fixture(…)` line per light, stepped by the fixture's
  channel count, plus a group over them. The address starts at the first
  channel the scene is not already using, names never clash with the scene's
  own or with gobo's, and the lines are shown before they go in. It writes
  code and nothing else: ctrl+enter still runs it.
- **The desktop app says when a newer gobo is out.** It asks GitHub at most
  twice a day, and when there is a newer release it puts one link in the top
  bar, "0.5.4 is out", that opens the download page. It never downloads or
  installs anything itself, and once the link is followed it is not offered
  again for that version.

### Changed

- In the desktop app and a local `npm start`, the outputs panel no longer
  talks about a connector beside the page: the sender is the gobo that served
  it, and the panel says so.
- The log panel leaves out Strudel's own load banner, which gobo repeats in
  its own words a line later.
- Borderless buttons get a focus ring when reached from the keyboard.
- The widgets beside the code (colour swatches, meters, strips, waves and the
  colour picker's swatch) lose their borders, as the buttons did: the tinted
  ground sets them apart.

### Fixed

- **Clearer errors** for a change chained after a setter, `.scale()` (which
  points to `.palette()`), a one-line label written where a look block was
  meant, and `cue(cat(...))`. A cue pattern that names a look the file does
  not have now warns.
- Ctrl+Enter runs the scene when an inline slider has focus.
- Escape closes the nearest thing first (autocomplete, search, a form) and the
  panel only after that.
- An unnamed slider keeps the position it was dragged to when lines above it
  change.
- The connector download links fetch the file directly.
- "Connect your lights" on the welcome page opens the live outputs panel.
- Wheel slot names with spaces (`'light blue'`) work.
- **Alt+1…9 picks a look on a Mac.** It read the character the key types, and
  option+1 types ¡, so the shortcut did nothing on macOS.
- **`setcps()` and `setcpm()` no longer change the tempo of a scene that then
  fails.** They skipped the run's all-or-nothing change.
- The art-net check no longer calls `255.255.255.255`, the all-networks
  broadcast, a network this computer is not on.

## [0.5.3] - 2026-09-26

> **gobo has moved to [gobolive.cc](https://gobolive.cc/).** The old address
> redirects there. This connector accepts pages from both; older ones only
> know the old address, so a downloaded connector updates itself to this one,
> and a Homebrew copy wants `brew upgrade gobo-connector`. Share links from the
> old address still open. A scene only autosaved in the browser does not come
> across, because browsers keep that per address.

### Added

- **The outputs panel says where to send Art-Net.** The connector tells the page
  which networks this computer is on, and the `artnet()` card lists the line that
  reaches every node on each, with a button that writes it into the scene. The
  card, and the status line after a run, now say when a scene sends to this
  computer only, to this computer's own address, or to a network it is not on.
  Each of those used to run clean and light nothing.
- **"add to scene" on every output card**, which writes that output's call into
  the scene, replacing the scene's own output line if it has one. It does not
  run it: ctrl+enter still does.
- **Syntax errors say which line**, and the line a failed run names is tinted
  until it is edited or a run succeeds.
- **"Did you mean…?"** for a misspelt function or method: `sinee`, `wash.colr`,
  `sine().slwo`.
- **The sim labels each light with its name in the scene** (`wash`, `strb`)
  where the address is written as numbers, rather than its kind.
- **A "four pars and a strobe" example**: a small real rig with built-in fixture
  types only.
- **`usb()` and `td()` in autocomplete and hover help.**
- **`--help` for the connector.**

### Changed

- **Zen mode is now minimal view**, and what it hides is a hover away rather
  than gone: the top bar slides back in at the top edge of the window, and the
  sim and level strip rise from the status bar. alt+m and a click on the mark
  still toggle it, and the settings that choose what it hides are unchanged.
- **Buttons are their text or icon, with no border round them.** Colour still
  says hover, on and done.

### Fixed

- `rig.color('red')` on a group now says colours go without quotes, as a single
  fixture already did, instead of asking for r, g and b.
- `fixture('rgb', 1)` and `fixture(1)` say what is wrong with them instead of
  reporting an unknown fixture called "1" or "undefined".
- `setBPM('140')` sets 140 rather than being ignored.
- Declaring a colour's name, as in `const amber = slider('amber')`, no longer
  suggests calling `amber(…)`. The docs example that did exactly that is renamed.
- The "language tour" and "four-colour bar" examples say to swap their alternate
  lines in rather than uncomment them, since uncommenting left them overwritten,
  and three movement lines in the bar demo had half their code commented out.
- Autocomplete no longer offers `ctrl+shift+enter` as code to insert.
- README: the keyboard shortcuts table was split by a paragraph; latency and mock
  logging figures were stale. The TouchDesigner guide gave universe 1 for `ch()`
  and only mentioned `npm run dev`.

## [0.5.2] - 2026-09-26

> **Replace your connector one last time.** From this version it replaces
> itself when a release comes out, so this is the last download by hand. A
> Homebrew copy is still updated with `brew upgrade gobo-connector`.

### Added

- **The connector keeps itself up to date.** When a release comes out, the
  downloaded connector fetches the file for its system, refuses it unless its
  size and SHA-256 match what GitHub published, runs it once to check it starts
  and is the version it claims, and swaps it in. It only does that once nothing
  has been connected for 90 seconds, so it never restarts under a show; the
  outputs tab tells someone waiting on it to close gobo for a couple of
  minutes. `--no-update` turns it off. Homebrew, npm and the desktop app are
  left to update the way they already do.
- **`npx gobo-connector@latest`.** The connector is published to npm by the
  release workflow, with provenance, through npm's trusted publishing, so no npm
  token is kept in the repository. Started that way it waits for the app and
  points at it, like the download, without adding a login item.
- **`--version`** prints the connector's version and stops.

## [0.5.1] - 2026-09-26

### Fixed

- **gobo works on a phone.** The top bar overflowed and clipped, so share, zen
  and the menu, and with it the docs, the settings and the log, were off the end
  of the screen. On a narrow screen the tempo nudges, the cycle bar and the
  connection light's words now give way instead, and tap tempo too on the
  smallest phones. Run, stop and the tempo stay, which is what makes a phone
  usable at all with no ctrl+enter to press.
- **The desktop app's icon** was still the four-pointed spark that the new mark
  replaced in 0.5.0. It is the four-bar ramp now, the same as the tab icon.
- **The link preview** a chat app shows for the site was a screenshot from
  August, with save, open and the old mark in it. It is the current app.

## [0.5.0] - 2026-09-26

> **The public beta.** gobo works end to end, the website needs nothing
> installed, and a network rig needs one download or `npm start`. It will still
> have rough edges; the log tab has a **report a problem** button that fills in
> your versions, and [Discussions](https://github.com/nicholaspjm/gobo-dmx-live-code/discussions)
> is open.
>
> **Replace your connector.** Every connector before this one listened on every
> network interface and took a WebSocket from any web page, so any site open in
> your browser, and anything on the same network, could drive your rig through
> it and repoint its output. This one answers this computer only, and only
> gobo's own pages. When the app finds an older connector it says so, and why.

### Security

- **The connector answers this computer, and gobo's own pages.** It listens on
  `127.0.0.1` and `::1` rather than every interface. A WebSocket is accepted
  from pages served from this computer, from the hosted app, and from any site
  named with `--allow-origin`, and refused from everywhere else with a `403`
  and one line in its log saying why. Every request's `Host` must be an address
  or `localhost`, which is the defence against DNS rebinding, where a page on an
  attacker's name points that name at your machine and then talks to "its own"
  origin. `--lan`, or `GOBO_LAN=1`, opens it to other devices on the network
  when you want that; web pages are still checked.
- **The dev server is on localhost too.** Vite listened on `0.0.0.0`, which put
  it and the source it serves on every network the machine joined.
  `GOBO_LAN=1 npm run dev` opens it and the connector together.
- **The app stopped telling people to `npx gobo-connector`.** The package is not
  on npm, so the instruction handed the name, and everyone who followed it, to
  whoever published it first.
- **Security reports work.** SECURITY.md sent them to private vulnerability
  reporting, which was switched off on the repository. It is on, and the policy
  is rewritten: it described a provenance banner, scene names and scene files
  that no longer exist, and a connector open to everything that no longer is.

### Added

- **Run and stop are buttons.** Both keys still work and are still how anyone
  does this mid-set; the buttons are for the hand already on the mouse. Run is
  never disabled, because re-running is the whole gesture of live coding. Stop
  carries the state instead, lit while there is something to stop, so the pair
  doubles as the answer to "is anything going out right now".

- **Twelve editor settings, from Strudel's list.** Line numbers, the
  active-line tint, bracket matching, auto-closing brackets, line wrapping,
  autocomplete, hover help, event highlighting, multiple cursors, block
  evaluation, a flash when a run lands, and a kill switch for every animation
  in the app. Each editor behaviour lives in its own CodeMirror compartment, so
  changing one does not rebuild the editor and take the undo history, the folds
  and the live decorations with it.

  Two from that list are deliberately absent. Tab indentation, because Tab
  already accepts a completion and, with the popup closed, is how a keyboard
  user leaves the editor. Syncing across browser tabs, because two tabs holding
  one scene is two schedulers writing the same DMX channels.

- **"ctrl+enter runs the block"** swaps the two evaluate chords, so the plain
  one takes the block around the cursor and the shifted one takes the whole
  document. Off by default: the document is the safer thing for the main chord
  to mean.

- **The app says when the browser is what blocks the connector.** Chrome now
  asks before a website may reach a program on your computer. Until you allow
  it, the hosted page's socket fails inside the browser before anything reaches
  the connector, which looks exactly like no connector at all, so the app used
  to offer a download to someone who had it running. It asks the browser
  instead, and the banner, the status bar and the outputs tab say which it is
  and what to do; allowing it reconnects straight away.

- **Report a problem.** A button in the log tab opens a bug report with the
  version, the route, the browser, the system and the output already filled
  in, and nothing that belongs to you: not the scene, not the log, not the
  output's address. The repository has issue forms for bugs and ideas, and
  Discussions for everything else.

- **`npm run record:demo`** re-records the README's GIF and screenshot from the
  current build, so the next one does not go stale for a release.

### Changed

- **Run it locally is the route for a network rig.** The README, the in-app
  docs and the outputs tab lead with it now: the desktop app, or `npm start`
  from a checkout, is one program that serves the app and sends the output,
  with nothing to connect and nothing for the browser to allow. The outputs tab
  offers the desktop download, which it had been claiming did not exist since
  the first one shipped, and Homebrew, whose formula has worked since 0.4.0.

- **The macOS app is signed ad hoc.** Without a certificate it was not signed
  at all, and on Apple Silicon a downloaded copy was reported as damaged, with
  Move to Trash as the only offer. Now it is from an unidentified developer,
  which System Settings will open; the README and the release notes say where.

- **Themes work out their own contrast.** The surface, border, line highlight
  and code background of each of the thirteen themes are derived from its
  background and text colours rather than picked by hand, and the gutter is set
  apart by that contrast instead of a border line.

- **The mark is a beam edge.** Four block characters stepping from solid to
  nearly nothing, in the editor's own font, with the same four steps as the tab
  icon. On a narrow window the word goes first and the ramp after it, and
  clicking it is one way into zen mode.

- **The reference and the outputs tab say less.** Both were cut down to what a
  reader needs at the moment they open them.

- **One panel with tabs, instead of five panels with five buttons.** The
  reference, the fixtures, the log, the outputs and the settings are one
  sliding panel behind one button now. Each used to carry its own close button,
  its own Escape handler and its own copy of "shut the other four first, or
  they stack"; mutual exclusion stopped being a rule every panel had to
  remember and became what a tab strip already is. The connection light still
  opens it straight to outputs, and a clickable error still opens it on the log.

- **The fixture library is the "fixtures" tab.** The old name said where the
  definitions were kept. The new one says what they are.

- **The performance view is zen mode**, which is what Strudel calls it, so
  someone arriving from there does not have to discover gobo's own word for the
  same thing. Three ways in: `Alt+M`, the button, and clicking the mark at the
  top left. The five settings behind it were renamed with it and are adopted
  from their old spelling on read, so a changed one is not silently reset.

- **Copy and share are one button.** The difference between them is a
  distinction about storage, which is not something to make anyone read a top
  bar to work out. `share` builds the link, puts it on the clipboard and opens
  a dialog saying so; copying the scene as plain text is a second button
  inside, where there is room to say what it is for.

- **A scene has no name.** It had one, editable in the top bar and carried in
  share links, and it named nothing: there is one working buffer, it is the
  document on screen, and no second one exists for a name to tell it apart
  from. Links written by 0.4.x carry a name and still open; it is read past.

### Removed

- **Save and open.** 0.4.0 had both, as buttons and as `Ctrl+S`. A scene is text,
  and the place to keep text is wherever you already keep it: **share** puts a
  link carrying the whole scene on the clipboard, and **copy the code instead**,
  in the same dialog, puts the text there. The unsaved-work dot went with them,
  since with no file to compare against it would be lit on every buffer.

### Fixed

- **"x.y is not a function" now says what to write.** Three different mistakes
  arrive as that one message and the engine's version names the variable and
  the method and stops there, which is the half the scene already knows. A
  factory called as an object (`screen.flash()`) is told it needs its brackets;
  a gobo function used as a method is sent into a setter; `.dim()` and
  `.white()` on a colour strip name the call that does work. Neither is quietly
  aliased onto `.mono()`, because `.dim(0.5)` on a fixture with a dimmer leaves
  the colour alone and a strip has no colour to leave alone — the alias would
  turn a blue wash white and report success.

- **The editor's Ctrl+Enter binding was dead code.** A capture-phase listener
  on the document handles that chord so the key works when focus is outside the
  editor, and it called `stopPropagation` without first checking where focus
  was. Ctrl+Shift+Enter had that check; Ctrl+Enter did not, because until there
  was a setting both paths did the same thing and nothing could tell them
  apart.

- **The outputs tab offered a download of the program serving it.** A page from
  `npm start` or the desktop app no longer offers the connector it is already
  running.

- **The docs had drifted from the code.** Homebrew was described as not working
  when it did, and its own caveats promised a login item that the connector
  deliberately never makes under Homebrew. The send rate was given as 30 / 60 /
  120 Hz, default 60, when it is 25 / 30 / 40 / 44, default 40. Reconnection was
  "every 2 s" when it backs off to thirty. A too-long link was answered with
  "send a saved `.js` file". Each one now says what the app does.

## [0.4.0] - 2026-09-19

> **The first published release.** 0.2.0 and 0.3.0 were tagged or written up but
> never built: the releases page has been empty the whole time, while the README
> has told anyone without a checkout to download the connector from it. This tag
> is the one that actually produces those binaries, for macOS, Linux and Windows.
>
> **Two breaking changes**, both in the section below: `ch()`, `dim()` and `rgb()`
> now write universe 0 rather than universe 1, and an out-of-range channel address
> is refused rather than silently dropped.


> **A blackout that did not black out.** `.off()` walked six hardcoded channel
> names, so a blinder whose bulbs are called warm/cold matched none of them: both
> stayed lit and the call reported success. Which channels emit light is now
> derived from the fixture rather than from a list.
>
> **A channel write that could not work used to look like one that did.**
> `wash.red()` stored nothing, read as 0, and left the status bar green, so the
> light was off and the tool said the scene was running. Naming a channel and no
> level now means full, and a value that is not a number or a pattern stops the
> evaluation with the channel named.

### Added

- **`Ctrl+Shift+Enter` runs only the edits you pointed at.** `Ctrl+Enter` commits
  the whole buffer, which is usually right and occasionally the worst thing the
  tool can do: nudge a level in the look that is lit and the half-written look you
  were drafting for the next song goes live with it, silently, as long as it
  parses. The new gesture takes the document that is currently running and applies
  only the edits inside your selection — or, with nothing selected, inside the run
  of non-blank lines around the cursor, which in a performance file is one look.

  The useful half is that a broken line elsewhere stops blocking you. The document
  is compiled as one unit, so a half-typed line anywhere refuses the whole run and
  you cannot touch the look that is up until the one you are drafting parses.

  Explicitly **not** a seamlessness feature, whatever `d1..d9` suggests: a
  whole-document run is already invisible on the rig, because an evaluation never
  resets the clock and every control keeps its position. And the engine is never
  handed a fragment — what gets compiled is always a complete document, so the
  channel map is still replaced whole, patching still happens once, brightness is
  still inferred across the whole rig, and `hush()` still means blackout. Lines
  edited since the running version carry a quiet rule on their inside edge, because
  once the buffer and the rig can differ you have to be able to see where.

- **Strudel's `pick` family, which mostly worked and nobody could have known.**
  `.pick()`, `.pickmod()`, `.pickSqueeze()` and the rest choose between whole
  patterns using a pattern of indices — the live-coding way to move between looks,
  where the switch is written into the pattern rather than performed on a button.
  The methods were already on the prototype and simply undocumented; the standalone
  forms are now passed through too, under Strudel's own names. `pick` itself could
  not come through: gobo took it for the colour wheel first, so the bare function is
  gobo's picker and the method is Strudel's chooser.

- **`cue({ verse, chorus })`: change which look is live without typing.** One
  file is one performance and a look inside it is a function you wrote, and the
  only way to call a different one was to edit the call line — not something to
  be doing one-handed mid-show. `cue()` offers a set of looks and runs whichever
  is selected; each gets a numbered chip under the editor, `alt+1..9` picks one,
  and a MIDI **program change** picks one from hardware, that being the message
  desks and pad controllers already send for "recall". Notes are still not
  handled, because a note asks whether it latches and for how long and program
  change asks nothing.

  The mechanism is worth stating: which function runs is decided when the file
  is evaluated, so a fader can ride a level *inside* the live look but can never
  select the look. Picking a cue therefore **runs the file again** with that one
  selected — which is not a seam, because a run stages the whole scene and swaps
  it in at a tick boundary, so the rig holds the previous look until the new one
  is complete. A look that throws changes nothing: the rig stays as it was and
  the selection returns to what is actually lit, so the bar, the rig and the next
  run agree. The selection outlives a run the way a slider's position does.

- **The token that is lighting something is outlined while it fires.** With
  sound you hear which step is playing; with light your eyes are on the rig, so
  a string that looked wrong left you counting tokens to work out which one
  fired. Every mini-notation token that actually reached a channel above zero is
  now outlined in the editor, on every tick, with no call to opt in. A rest and a
  zero stay plain, so a string that lights nothing looks like one. Only plain
  quoted literals written straight into `mini(…)` are read — a string built from
  a variable or carrying an escape is left alone and simply gets no outline,
  because the scene is worth more than the decoration.

- **`midi(cc)`: a fader box driving the rig.** The one input gobo had none of.
  Everything a scene could react to came from the clock or from a control drawn
  in the editor, so riding a level during a show meant dragging a slider on the
  same screen the code is on. `midi(74)` is continuous controller 74 on channel
  1, read live at query time the way `slider()` is, so the fader moves the light
  on the next tick rather than on the next run. Values arrive 0..127 and are
  handed on as 0..1. Kept per channel as well as per number, because two boxes
  commonly send the same CC; and an untouched controller reads as its `start`
  rather than zero, so a scene does not come up black waiting for every fader to
  be wiggled. Turned on under inputs in the outputs panel, which then names each
  controller as you move it — how you find out what your box sends without its
  manual.

- **A log you can read without devtools, and a text size.** `console.log()` from
  a scene, and anything that went wrong while a pattern ran, went only to
  devtools — half the screen you are working in, at a gig, in the dark. The log
  panel keeps the last few hundred lines with timestamps, collapsing an identical
  repeat into a count rather than a thousand rows. It wraps the console rather
  than replacing it, so devtools is exactly as useful as it was. Editor text size
  is adjustable in settings, for a laptop on a road case.

- **The address bar carries the scene that ran.** A permalink is updated in place
  as you run, so the tab can be bookmarked or sent mid-session without stopping
  to press share.

- **`.mono(v)`, `.temp(k)` and `.solo()`, on every kind of light.** `.mono()` is
  brightness that works anywhere: `.dim()` is a channel setter and exists only
  where the definition has a dimmer, so a bare RGB par — whose brightness lives
  in its colour — answered `par.dim is not a function`. `.mono()` drives
  whatever the light uses to make light to one level, and takes a pattern, so
  `par.mono(pulse(4))` breathes. `.temp()` is white in Kelvin, the way lighting
  says it: 3200 tungsten, 5600 daylight. `.solo()` darkens every other light the
  run patched and leaves this one alone; running the scene again restores the
  look.

- **`.color()` on a strip.** The same call as `.fill()`, under the word every
  other light here answers to: a par takes `.color(red)`, a group takes
  `.color(red)`, and a strip took only `.fill()`, so a scene had to remember
  which kind of light it was addressing. Both spellings stay and both are the
  same function. A mono strip gains neither, having no colour to set.
- **The colour types admit what the code always accepted.** `.fill()` and
  `.chase()` took a palette long before their declarations did, and
  `group.color()` did not admit even a single colour though it spread whole
  palettes, so a scene that ran correctly failed to typecheck. One shared
  `ColorRunArgs` now describes every spelling, in one place.
- **An omitted value means full.** `wash.red()`, `spot.dim()`, `ch(5)`,
  `bar.pixels.fill()`: the shortest way to bring something up is to name it.
  Works on every setter, on `.color()` and `.fill()` (full white), and on the
  low-level `ch()` / `uni()` / `dim()` / `rgb()`.
- **`group(...)`.** Fixtures, strips and a fixture's `.pixels` addressed as one,
  answering the same verbs a single fixture does. `group(washA, washB,
  bar.pixels).each(p => sine().early(p).slow(4))` runs one phase ramp across a
  mixed rig in written order, which could not be written at any length before: a
  strip had `each()`, a bar's pixels had `each()`, and pars had neither. A
  fixture counts as one element however many channels it has, and a strip counts
  one per pixel, so pass the fixture to move it as a unit and its `.pixels` to
  move the pixels. Nested groups flatten. A role only some members have is
  applied to those; a role no member has throws, since it would otherwise be a
  silent no-op.
- **A single-value `.each()` means brightness, expressed however the element
  can.** A fixture with a dimmer moves the dimmer and keeps its colour, one
  without drives r/g/b together, and a pixel does the same. A fade across a mixed
  rig therefore does not repaint the look.
- **About thirty operators documented that already worked and were invisible.**
  `struct`, `mask`, `segment`, `every`, `iter`, `chunk`, `rev`, `palindrome`,
  `ply`, `linger`, `late` / `early`, `rangex`, a backwards `range`, `add` / `mul`
  taking patterns, `superimpose`, `off`, `echoWith`, `euclid`, `euclidRot`,
  `degradeBy`, `sometimesBy`, `swingBy`, `@` weight, `!` replicate, and `{}`
  polymeter. Every example in the reference panel was run against the engine
  before being written down.
- **How to write something longer than a bar**, which was the gap behind most of
  the above. A mini string is one cycle however it is typed, so a backtick string
  laid out eight tokens to a line and chained `.slow(8)` gives one bar per line.
  That is byte-identical to `cat()` of the same bars and far easier to read.
- **Strips can be grids.** A pixel wash is usually a rectangle, and addressing
  one meant hand-writing `i % 12` and `Math.floor(i / 12)` in every scene. Pass
  `columns` to `rgbStrip` / `rgbwStrip`, or declare it on a fixture's strip
  channel so the shape travels with the fixture, and the strip gains `width`,
  `height`, `pixelXY`, `row`, `column` and `eachXY`. A plain strip is the same
  model with a single row, so nothing needed a special case. A width that does
  not divide the pixel count is refused at patch time, since the ragged row
  would put every position after it on the wrong pixel.
- **`serpentine`**, for a matrix folded out of one strip so its odd rows run
  backwards. Nothing in the channel count reveals this, so the fixture declares
  it; without it every other row is mirrored and it only shows on the hardware.
- **Named slots on selector channels.** A moving head picks colour, gobo and
  prism by driving one channel into a documented range, so scenes read
  `set('color', 37)` with the manual open beside them. A channel can now declare
  `slots`, and the setter takes a name: `head.color('red')`, `head.gobo('dots')`.
  A range aims at its middle, because hardware often treats a boundary as
  belonging to the neighbouring slot. Patterns of names work too, so a wheel can
  step per bar. `head.slots('color')` lists them.

- **A run says which line it failed on, and stops losing half its message.** An
  error reported what went wrong and never where, which is the whole answer in a
  twenty-line scene and the start of a search in a file holding a show. Runtime
  errors now carry the line; a line that cannot be trusted is not reported at
  all. The status bar is one line and clips, so a failed run also writes the
  full text to the log, carries it on hover, and can be clicked to open the log.
  A successful run's warnings reach the bar too — they previously went to the
  console and nowhere anyone was looking.

- **A name gobo already uses explains itself.** `const strobe = () => {}` failed
  with a bare redeclaration error. It now says that `strobe(…)` is callable in
  any scene, suggests a rename for both things a scene wants that word for (a
  light and a look), and notes that `const` and `let` clash where a `function`
  declaration does not.

- **The editor can find, fold and complete a performance file.** There was no
  find at all — `Ctrl+F` fell through to the browser's, which only searches the
  lines currently rendered. There was no folding either, though the theme had
  styled the fold gutter since it was written. And the completion list knew
  every name gobo ships and every light declared, but nothing about the
  functions the scene itself declares, which in a performance file are the
  looks.

- **A channel set more than once says so.** Last write wins and still does —
  two calls to one channel are two assignments, and a silent max would be
  stranger in JavaScript than a silent overwrite. But calling `verse()` then
  `chorus()` meant every channel they shared came out as whatever the later one
  said, the earlier look silently gone, under a green status bar. A run now
  names those channels, by the light patched over them and its address.

- **`.flash()` and `.glow()` decorate the line they were written on.** They were
  placed by counting — the nth `.glow(` in the text got the nth registration —
  which holds only while every call site in the buffer ran. In a file where looks
  are functions and one of them is called it never does: a `.glow()` inside a look
  that did not run is a call site the scan sees and the run never made, so with
  `chorus` live its decoration was drawn on `verse`'s line. Each call now carries
  the offset it was written at, the same way the live-token outlines do, and both
  tags are applied in one pass so every offset still refers to the original
  document. A call that cannot be tagged falls back to counting, which is what a
  scene evaluated outside the editor wants.

- **A share link pasted into a tab that already has gobo open now opens.** It
  changed only the hash, which is a same-document navigation: nothing reloaded, so
  the handler that reads a shared scene never ran. The scene did not arrive, the
  address bar kept a payload nobody read, and nothing said why — and pasting a link
  into the tab you are already in is an ordinary way to open one.

- **Declining a shared scene no longer destroys the link.** The payload was stripped
  from the address bar *before* the question was asked, so saying no once threw away
  the only copy of someone else's scene the page had, and "keep my work, save it
  first, then open the link" was not something you could do. The link is now left
  where it is unless the scene is actually taken.

- **A channel address that cannot exist is refused instead of dropped.** `ch(5100, 1)`
  — a typo for 510 — reported a running scene and lit nothing: out-of-range writes
  were accepted and then discarded when the frame was built. Every fixture and strip
  constructor already refused an address it could not fit, so the bare calls were the
  anomaly. `ch()`, `dim()`, `uni()` and `rgb()` now check what they were given and
  name the call. `rgb()` checks its whole span, having previously written what fitted
  and swallowed the rest — so `rgb(511, …)` lit red and green and dropped blue, which
  is not the colour that was asked for. The tick-time guard that used to be the only
  protection stays as a backstop.

- **The panic key now always has a way to black out.** With the stop action set
  to `freeze last frame` — a real thing to want, since stopping the code at a gig
  should not black the stage — `Ctrl+.` left **no key at all** that could darken a
  rig: the clock is stopped so nothing rewrites the channels, and `hush()` needs a
  scene to run before it can be reached. Pressing the key again now clears
  everything whatever the setting says, and the status line offers it while there
  is still something lit.

- **Autosave off no longer means your work is never saved.** It skipped the
  debounced write, skipped the write on the way out, and pointed at a `Ctrl+S`
  that is compiled out with scene files — so the one moment work could be lost for
  good was the one moment it cost nothing to write it. The buffer is now written
  when the tab closes whatever the setting, and the setting's own description says
  what it actually does.

- **A USB run says which universes are not reaching the box.** A DMX line carries
  one universe, and it is easy to drive two by accident because `fixture()` patches
  universe 0 while `ch()`, `dim()` and `rgb()` write universe 1 — so a scene using
  both has two without ever naming one, and half of it silently never leaves the
  machine. The run now names what is being dropped and why. The README row about
  this was wrong in both halves and has been corrected.

- **`cue(looks, selector)`: the switch can be written, not only pressed.** `cue()`
  decided the look when the file was evaluated, so the only ways in were a chip, a
  key or a MIDI button — which made it, near enough, the bar of pre-written looks
  with a selector that live coding defines itself against. A second argument now
  takes a pattern of names or indices, or a live control, and is read **every
  frame**: `cue({ verse, chorus }, mini('<verse chorus chorus verse>'))` moves
  between looks as part of the pattern, without the document being evaluated again.

  Every look is captured into a map of its own, and each channel any of them drives
  gets one value that resolves whichever look the selector names. A channel a look
  does not touch reads zero while that look is up, so this is switching rather than
  layering — the same rule as running the file with a different look called. What
  reaches the engine is ordinary channel values, so the commit, the rollback and the
  panic verbs are untouched.

  A scene choosing its own look has no one look that is up, so the bar says **chosen
  by the scene** and the chips become a cast list rather than buttons. A number is
  an index and wraps; a fader between looks is declared with its range, as
  `slider('look', 0, 2, { step: 1 })`.

- **BREAKING: `ch()`, `dim()` and `rgb()` now write universe 0, not universe 1.**
  The fixture family has always defaulted to universe 0 and the channel family to
  universe 1, so a scene that patched a fixture *and* wrote a raw channel drove two
  universes without ever naming one. The visualizer follows the lowest and a USB
  interface carries a single universe, so half of such a scene could silently never
  leave the machine. One default now, for every call.

  **What changes on the wire.** A scene built only from `ch()` / `dim()` / `rgb()`
  moves from universe 1 to universe 0. On **sACN** nothing moves: E1.31 reserves 0,
  so the connector already remaps scene universe 0 onto the sACN base, and that
  remap was written for exactly this split. On **Art-Net** and **OSC** those scenes
  land one universe lower than before — Art-Net universe 0, OSC `/gobo/0/…`. Scenes
  that name a universe, and every scene built from fixtures, are unaffected. Saved
  share links carry their source verbatim, so an old link built from `ch()` will
  target the new universe when it is opened; `uni(1, …)` restores the old address
  explicitly.

### Changed

- **`.color()` reads a channel name the way `.off()` and `.full()` always did.**
  It compared names to the literals `red`, `green`, `blue` and `white`, while
  the emitter calls read a name through the same normaliser that lowercases it,
  drops separators and drops a trailing number. So one definition answered one
  call and refused the other: a fixture wired `Red_1` / `Green_1` / `Blue_1` lit
  under `.full()` and threw under `.color()`, reporting that it had no red,
  green or blue channels while naming those three in the message. The initials
  `r`, `g`, `b` and `w` are accepted too, but only on a channel declared
  `type: 'color'`, because `g` is as likely to be a gobo wheel as it is green.
  `.off()` and `.full()` read that same rule, so whatever `.color()` can paint a
  blackout can darken. Widening one reader and not the other is how this
  asymmetry arrived; doing it again in the other direction would have left an
  `r`/`g`/`b` fixture lit straight through a blackout.
- **A run of colours spreads across a fixture that has pixels to spread it
  over.** `wash.color(warm)` and `wash.color(red, blue)` used to be refused on
  the reasoning that one light is one position, whether that light is a par or
  48 pixels behaving as one. The pixels won the argument: `.fill()` on the strip
  underneath had spread a run across them all along, so the fixture answered one
  word and not the other. A par is still one position and still refuses, naming
  `warm[0]` and `cat(...warm).slow(4)` as before.

- **Layered patterns merge highest-takes-precedence**, the same as a lighting
  desk. `tick()` read the first value on a channel and dropped the rest, so
  `stack()`, a comma inside `mini()`, `superimpose()` and `off()` silently
  discarded every layer after the first: `stack(0.25, 0.75)` put 64 on the wire.
  Adding a layer can now raise a channel but never darken one. The reference
  panel claimed the *last* value won, which was wrong in the other direction.
- **A value that is not a number or a pattern is rejected with the channel
  named.** A quoted number, a signal that was never called (`sine` rather than
  `sine()`), `null`, `NaN`, `±Infinity`: all stored fine and read as 0 on every
  tick. The message says what arrived and what to write instead. The evaluation
  is transactional, so the rig keeps running the scene it already had.
- **A colour is written whole or not at all.** `rgb(1, 0.5)` used to set green
  and blue to 0; it now says it needs all three, or none for full white. Same for
  `.color()` and `.fill()`.
- **What counts as a light-emitting channel** comes from the fixture's own
  declaration: `type: 'intensity'`, or a name matching a colour role, with that
  role list widened well past red/green/blue/white/amber/dim to cover warm, cold,
  uv, lime, cyan, magenta and the rest, numbered variants included. A warm/cold
  blinder now answers `.off()` and `.full()`.
- **A channel carrying slots never counts as emitting**, so `.off()` and
  `.full()` leave a colour wheel exactly where it is, the way they already leave
  pan and tilt. A blackout no longer spins the wheel to whatever sits at 255.
- **`.off()`, `.full()` and `.color()` throw when they would apply to nothing**
  rather than returning quietly. That silence is what let the blinder bug live.

## [0.3.0] - 2026-08-17

> **Licence: MIT → AGPL-3.0-or-later.** The app bundles `@strudel/core`, which is
> AGPL, so MIT was never a valid description of the distributed app. The connector
> (`packages/bridge`) stays MIT.
>
> **Upgrade from 0.2.0 for the blackout alone.** A closed tab used to leave the rig
> lit on its last look. The bridge now sends one zero frame per live universe when
> the last client disconnects.
>
> **Two of the six outputs work in a plain browser.** `usb()` drives an Enttec style
> box over WebSerial (Chrome or Edge, one universe), and `td()` hands frames to
> TouchDesigner, which sends the Art-Net itself. `artnet()`, `sacn()`, `osc()` and
> `mock()` leave as UDP packets, which a page cannot send, so they need the
> connector or the desktop build. OSC is not the install-free option it looks like:
> it is the same kind of packet as Art-Net.

### Added

- **Desktop build** (`packages/desktop`) running the bridge inside the app and
  serving the UI from it, so `artnet()`, `sacn()`, `osc()` and `mock()` work with
  nothing else installed and the page's WebSocket is same origin. `contextIsolation`
  on, `nodeIntegration` off, sandbox on, navigation confined to the app's own
  origin, and a frozen `{ desktop, version }` as the only thing crossing into the
  page. Build and run it from a checkout with `npm run desktop`, or take an
  installer from the release page: `.exe` on Windows, `.dmg` on macOS,
  `.AppImage` on Linux, built on a tag by the release workflow. None of them is
  signed, so Windows SmartScreen and macOS Gatekeeper warn on first run.
- **A run whose output nothing is listening for now says so on that run.**
  `artnet()`, `sacn()`, `osc()` and `mock()` with no connector on the machine
  used to run clean and light nothing, and the only sign was a status line some
  seconds later saying the target was never reached, which reads as a fault in
  the rig. `evalCode` now returns a `warning` beside the successful result,
  naming the cause and the fix, and logs it to the console. The scene still runs:
  the patterns are live and only the wire is silent.
- **Four fixtures in the public library.** `fixtures/` shipped with nothing in it
  in 0.2.0. It now holds `par-rgbw-7ch`, `moving-head-wash-14ch` (16-bit
  pan/tilt), `strobe-4ch` and `pixel-bar-rgbw-8` (eight RGBW pixels across 34
  channels). They are bundled at build time and registered on startup, so
  `fixture(1, 'par-rgbw-7ch')` resolves without opening the library panel.
- **Outputs panel.** The connection light in the top bar is now a button that opens
  a list of all six outputs, each with what it is and whether it can carry light
  right now. A lock badge appears beside it while the scene's chosen output needs a
  program that is not running.
- **One table for output capability**, `packages/ui/src/outputs.ts`. The top bar,
  the panel and the connector prompt all read their answers from it, so no second
  place can disagree about what works where.
- **Two install routes for the connector** that skip the SmartScreen warning the
  downloaded exe raises: `npx gobo-connector` for anyone with Node (14.7 kB of
  JavaScript rather than 87 MB of bundled runtime), and `winget install
  nicholaspjm.gobo` on Windows 11. `npm run winget` writes the three manifests,
  hashing the bytes of the published release. Both routes work once the package is
  published to npm and the manifests are accepted into `microsoft/winget-pkgs`.
- **Art-Net node discovery in `npm run doctor`.** It sends an ArtPoll and reports
  every node that answers, with its name and the universes it listens on, since
  "the addresses are right but nothing arrives" is usually a universe mismatch.

### Changed

- **Licence is now AGPL-3.0-or-later**, replacing MIT, because the app bundles
  `@strudel/core` and a work containing it cannot be distributed under MIT terms.
  Section 13 also covers running a modified version as a network service, which is
  the relevant case for a browser tool. `packages/bridge` stays MIT: it imports no
  Strudel and depends only on `ws`, so other lighting projects can reuse it. Added
  GOVERNANCE.md recording that there is no contributor licence agreement and will
  not be one.
- **Default send rate is 40 Hz**, was 60. DMX512 carries at most about 44 frames a
  second, so 60 asked the wire for more than it can pass. The options are now
  25 / 30 / 40 / 44, and a stored 60 migrates to 40, a stored 120 to 44.
- **The connector banner no longer offers the download to people who have one.**
  Once a bridge has connected in this browser, the banner says the connector is not
  running and that it normally starts itself at login, rather than selling a file
  they already installed.

### Fixed

- **The rig blacks out when the app disconnects.** A closed tab, a crashed browser
  or a shut laptop lid ends the WebSocket without a final frame, and DMX receivers
  hold their last value indefinitely. The bridge now tracks which universes have
  carried data and sends one zero frame each when the last client goes.
- The connector prompt fired before the WebSocket had a chance, so pressing
  `Ctrl+Enter` as the page loaded told a working setup that nothing was listening.
  There is now a 2.5s grace period, cancelled if the bridge turns up during it.
- `onStatusChange` and `onUsbStatusChange` each held one callback rather than a
  list, so registering a second listener silently replaced the first and the top-bar
  connection dot stopped updating. Both are Sets now.
- `td()` pointed at anything other than localhost from an https page threw out of
  `evalCode` rather than returning a failed result. The mixed-content check ran
  at flush time, in the `finally` that runs after the scene has been committed,
  so the caller got no error to show and a half-configured scene was already
  live. The check now runs when the call is staged, which makes it an ordinary
  scene error that rolls back with the rest of the run.
- The README licence badge still read MIT after the relicence.

## [0.2.0] - 2026-08-12

> **Renamed: lumen → gobo.** The project, the workspace packages (`@gobo/core`,
> `@gobo/bridge`, `@gobo/ui`), the repository and the hosted app all changed name.
> The hosted build now lives at https://nicholaspjm.github.io/gobo-dmx-live-code/.
> Three consequences:
>
> - **OSC addresses are now `/gobo/<universe>/<channel>`**, not `/lumen/…`. Any OSC
>   receiver matching the old prefix, a TouchDesigner patch included, goes quiet until
>   it is repointed. See [docs/touchdesigner.md](docs/touchdesigner.md).
> - **The sACN source name is now `gobo`.** Receivers that identify or filter senders
>   by source name need updating. Nothing else about the wire format moved.
> - **Fixtures and settings saved in your browser migrate automatically.** On first
>   load the app adopts anything stored under the old `lumen-fixtures-v1` and
>   `lumen-settings-v1` localStorage keys and rewrites it under `gobo-*`. Fixture
>   files you exported earlier still import: the old `lumenFixture` schema field is
>   accepted as a deprecated alias alongside `goboFixture`. Saved *scenes* are not
>   adopted, because the scene model changed in this release; they are offered as
>   file downloads instead (see below).

First public release. There was never a published 0.1.0. Everything below landed during pre-0.2 development, and the commit-level detail for that period is in git.

### Added

- **Pattern engine.** `sine()`, `cosine()`, `square()`, `saw()`, `rand()` built on [@strudel/core](https://strudel.cc), with the usual chain methods (`.slow` / `.fast` / `.range` / `.add` / `.mul` / `.early` / `.late`). Patterns are sampled once per tick and written straight into DMX buffers. If Strudel fails to load, evaluation is refused with a clear message rather than degrading to approximate waveforms.
- **Mini-notation sequencing.** `mini()` / `m()` from `@strudel/mini`, plus `sequence()`, `cat()`, `stack()`. Write a drum grid per channel (`spot.white(mini('1 - - 1'))`) instead of hand-rolling envelopes.
- **`register(name, fn)`.** Define custom chain methods from editor code. They attach to the Pattern prototype and survive `.slow()` / `.fast()` / `.add()` chains.
- **Fixture system.** `fixture(startChannel, id, universe)` returns one setter per named channel. Built-in profiles: `dim`, `rgb`, `rgbw`, `rgba`, `dim-rgb`, `dim-rgbw`, `moving-head-basic`, `moving-head-spot`, `strobe`. `defineFixture(id, def)` declares custom profiles inline.
- **Standard fixture API.** `.color(r, g, b[, w])`, `.off()` and `.full()` on every instance, built-in or custom. `.color()` skips channels the fixture lacks, so one line works across rgb / rgbw / dim-rgbw / moving heads; `.off()` zeroes light-emitting channels only, leaving pan / tilt / gobo aim intact. `.set(name, value)` and `.channels()` complete the generic surface.
- **Pixel strips.** `rgbStrip()` and `rgbwStrip()` primitives, or a `{ type: 'strip', pixelCount, pixelLayout }` channel embedded inside a `defineFixture()` profile. Per-pixel helpers: `.fill()`, `.pixel(i, …)` (monochrome or full colour), `.each((phase, i, count) => …)`, `.pixelGrid([[…], […]])` with `.repeat()` / `.hold()` / `.mirror()` fill modes, and a built-in `.rainbowChase()`.
- **Low-level DMX.** `ch()`, `uni()`, `dim()`, `rgb()` address raw channels. 512 channels per universe, any number of universes.
- **One working scene, autosaved.** The editor holds a single document, written to localStorage on a short debounce (switchable under **autosave** in settings), so a refresh or a crash costs nothing. Click the name in the top bar to rename it; a dot appears while the buffer holds changes that are not in a file. A brand-new browser is seeded from the first bundled example.
- **Scene files.** **save** writes the scene to a `.js` file (`Ctrl+S`); **open** reads one back. The file is the code and nothing else. A scene is JavaScript, so keeping it as JavaScript means it opens with syntax highlighting in any editor and diffs line by line, instead of being escaped into a JSON string. The name comes from the filename, the save time from the file's own timestamp. `.txt` files and the `.gobo` files earlier builds wrote open too: the choice is made on content rather than on the extension, so a renamed file still lands correctly.
- **Share links.** **share** copies a URL whose fragment carries the entire scene: JSON, deflated through the browser's native `CompressionStream`, base64url-encoded. There is no server and no registered id, so a link cannot expire or 404, and the fragment is never sent in an HTTP request. Long scenes make long links; the status bar reports the character count and warns past the point where chat clients and mail gateways start truncating. A link carries the code and the name only, not fixtures or settings.
- **Examples menu.** The three bundled demos (starter demo, `ultratronics 11`, four-colour bar demo) live in source as read-only content and load into the working buffer on request. `ultratronics 11` is a live-performance template built around real onset and section analysis of the track.
- **Guards on anything that replaces the buffer.** Opening a file, loading an example and following a share link all land stopped, waiting for `Ctrl+Enter`, and all prompt first when the buffer holds changes that were never saved to a file.
- **Provenance banner for shared scenes.** Scene code is not sandboxed, so a scene that arrived in a link never auto-runs. A banner states where it came from and what running it grants, until the user runs it or dismisses it. See [SECURITY.md](SECURITY.md#share-links-carry-someone-elses-code-into-your-browser).
- **Fixture library panel.** Four tiers in one list: built-in profiles, public fixtures bundled from `fixtures/*.json` at build time, fixtures saved to the browser, and session-only ones declared by `defineFixture()`. Import and export as JSON; a share button opens a pre-filled GitHub new-file URL, so proposing a fixture for the public library is one click.
- **Fixture validation.** Every fixture coming in from a file or the bundle runs through a strict validator, which rejects id collisions with built-ins, out-of-range sizes, unknown schema keys and unsafe characters. CI runs the same validator on any PR touching `fixtures/`.
- **Inline visualizations.** `.viz('color' | 'wave' | 'meter' | 'strip')` on a fixture or strip drops a live widget at the end of the source line, and `.flash()` / `.glow()` / `.wave()` decorate any pattern in place. Both are opt-in per call and driven from the scheduler tick, so they stay phase-locked with output.
- **Fixture simulator.** A panel rebuilt after every eval from the fixtures the scene declares, rendering RGB/RGBW globes, dimmer globes and pixel strips. Hover tooltips show name, type, universe, channel range and live values. Fixtures with `pan` / `tilt` / `direction` channels get a small XY indicator tracking their position.
- **Docs and hover help.** A tabbed reference panel (welcome / patterns / fixtures / viz / output / reference) with ranked search, plus hover tooltips giving signature, description and example for any gobo identifier. Autocomplete and hover help are generated from the same help source, and the editor highlights gobo commands and fixture-bound identifiers semantically.
- **Settings and themes.** Sliding settings panel with theme, stop action (blackout or freeze), autosave, format-on-run, inline viz, sim tooltips and send rate (30 / 60 / 120 Hz). Thirteen themes: `tungsten`, `moonbox`, `greenroom`, `blacklight`, `bastardAmber`, `blackout`, `glowtape`, `safelight`, `patchbay`, `cyclorama`, `surprisePink`, `worklight`, `followspot`. They swap instantly because the editor and canvas read CSS variables. The names come from stage lighting: a moonbox is the cold fixture hung to fake moonlight, bastard amber and surprise pink are real Rosco gels, glow tape is the photoluminescent strip on a stage edge. A theme chosen before the rename is migrated to its new id, so nobody's setting resets.
- **Semantic syntax highlighting.** The editor colours 24 categories of token rather than two. A fixture being declared reads differently from the same fixture being driven, colour setters carry a hint of their own channel's hue, and editor-only decorations (`.viz` / `.flash`) are italic and quiet because they change nothing on the rig. Output calls (`artnet()` / `sacn()` / `osc()`) are the loudest thing in the buffer, since they decide where light physically goes. Every colour is held at 4.5:1 contrast or better against its theme's background.
- **Output paths.** A Node bridge on `ws://localhost:3001` fans DMX out over Art-Net, sACN (E1.31), OSC, or a mock console logger. `artnet()`, `sacn()`, `osc()` and `mock()` reconfigure it at runtime from editor code. OSC sends `/gobo/<universe>/<channel>` with one float in 0-1, which an OSC In CHOP picks up directly for TouchDesigner work.
- **Editor keybindings.** `Ctrl+Enter` eval, `Ctrl+.` stop, `Ctrl+Space` as a second stop alias that preempts autocomplete, `Ctrl+S` save the scene to a file, `Ctrl+Shift+F` format via a lazily loaded Prettier. Tap tempo on the `T` key or the topbar button; the BPM readout is click-to-edit.
- **512-bar canvas visualizer** at ~30 fps with smoothing, themed from the same variables as the rest of the UI, and a GitHub Pages workflow that publishes the UI on every push to `main`.

### Changed

- Art-Net is the default output and universe `0` is the default universe, matching Art-Net and TouchDesigner convention. `fixture()`, `rgbStrip()` and `rgbwStrip()` all take an explicit universe argument, and the inline viz and sim panel read per-universe buffers.
- Fixture ids dropped the `generic-` prefix (`generic-rgbw` → `rgbw`). The old ids still resolve through an alias map, so existing scenes keep working. `moving-head-spot`'s `color` channel was renamed to `colorWheel`, freeing `.color()` for the generic helper.
- The scheduler runs off a Web Worker clock rather than a main-thread timer, and advances cycle position from elapsed wall-clock time. Output keeps flowing while the tab is backgrounded, and the send throttle is a time-based interval driven by the send-rate setting rather than a fixed tick count.
- `pixelGrid()` takes an array of rows (one inner array per pixel) instead of a flat channel array. Missing channels default to 0.
- **The multi-scene dropdown is gone, replaced by one working buffer plus files.** There is no scene list, no save-as, no rename-in-a-menu, no delete, no protected `default` and no reset-to-seed. The demo scenes are no longer seeded into storage as saved scenes; they are read from source through the **examples** menu. Scenes you saved under the old model are offered as `.js` downloads through a one-time notice, one button each plus a "download all" that spaces the files out so the browser does not block them. **The old storage is left completely intact.** `gobo-scenes-v1` (or its `lumen-scenes-v1` predecessor) is read to build that list and nothing more; `gobo-active-scene-v1` and `gobo-scene-meta-v1` are not touched at all. None of them is written, deleted or cleaned up, including after the notice is dismissed. The new buffer keeps its own keys (`gobo-buffer-*`). `Ctrl+Shift+S`, previously save-as, is no longer bound; with no other scenes to save as, it falls through to the browser.
- Loading a scene never auto-runs it. Opening a file, loading an example and following a share link all stop output and wait for `Ctrl+Enter`.
- An audio-reactivity module (mic and file input, band splitting, beat detection) exists in `packages/core/src/audio.ts` but is not wired into the eval sandbox or the UI in this release. The scheduler retains the external clock hook it used.

### Fixed

- **sACN output was non-conformant and dead by default.** `fixture()`, `rgbStrip()` and `rgbwStrip()` default to universe 0, which E1.31 reserves, so conformant receivers dropped every packet. Scene universe 0 is now remapped to a legal wire universe (the base set by `sacn(base)`, default 1); every other scene universe goes out unchanged, so `ch()`/`dim()`/`rgb()` and any explicit `uni()` still land where they always did. The base is validated against the legal 1-63999 range, and a base that collides with a directly-used scene universe warns rather than silently interleaving two scenes onto one wire universe.
- `sacn(universe, priority)`'s first argument was stored, printed in the log, then ignored by the sender, so the bridge confirmed a universe it was not using. It now sets the base universe described above, and the log states the actual mapping.
- sACN sequence numbers were counted process-wide instead of per universe, contrary to E1.31 §6.2.5. With more than one universe live, receivers discarded frames as out-of-order. Each universe now carries its own counter.
- A failed evaluation blacked out the rig. `evalCode` cleared all state before it knew the code even parsed, so a stray paren drove every channel to zero, and the going-dark logic pushed that blackout to real hardware. Evaluation is now transactional: the code is compiled first, channel writes are staged, and a failure leaves the previous scene running untouched. Output-switching calls (`artnet()` / `sacn()` / `osc()` / `mock()`) and `setBPM()` are held with it, so a scene that switches output and then throws no longer strands the bridge somewhere the running scene never asked for.
- A single throwing pattern froze the whole rig. `register()` bodies run lazily at query time, and one throw aborted the frame after the buffers had been zeroed: no frame sent, rig latched on its last look, status bar still showing a green check. Each channel is now resolved independently. A failing channel goes dark, every other channel keeps running, and the status bar reports which channel is failing and keeps reporting it.
- `setBPM(NaN)`, reachable from a typo like `setBPM(base * undefinedVar)`, permanently poisoned the clock, and correcting the BPM afterwards did not recover it. Non-finite values are now rejected, and the tick self-heals if the cycle position is ever left non-finite by any route.
- The bridge had no error handlers at all: a typo'd host in `osc()`, a port already in use, or a client vanishing mid-frame killed the process. Every socket and server now handles errors, send failures are explained in plain language and rate-limited, and a dropped frame no longer takes down the process.
- An unrecognised output mode (a typo like `artnett` in the config file or a runtime call) silently routed everything to console logging while printing a confirmation. Invalid modes are now rejected loudly, naming the bad value and the valid set, and a bad runtime message keeps the current working output rather than taking it away mid-show.
- `fixture()` accepted a patch that ran past channel 512 or started below 1, silently dropping the overflow. It now rejects the patch and says which fixture overran and by how much, matching the guard the strip helpers already had.
- Art-Net packets were silently dropped by nodes, because the OpCode was written in the wrong byte order (`0x5000` is low-byte-first). Corrected, so hardware accepts ArtDmx frames.
- A universe going dark left the rig stuck on its last value: the send path skipped any all-zero buffer, so commenting out the last pattern cleared the sim but never told the receiver. A universe that was live and is now all-zero gets one trailing zero-frame, which latches Art-Net, sACN and OSC receivers off and makes stop-with-blackout clear hardware. Idle universes are still skipped.
- OSC output now sends zero-value updates when channels turn off, instead of leaving receivers on the last non-zero value.
- BPM drifted under load and varied with display refresh rate, because the old `setInterval` scheduler advanced cycle position by a fixed amount per tick. Cycle position is now derived from elapsed time, so 60, 120 and 144 Hz displays all keep accurate tempo.
- `mini()` and `m()` threw "mini is not a function"; they live in `@strudel/mini`, not `@strudel/core`. The package is now a core dependency, imported on demand, with a whitespace-splitting shim as a fail-soft fallback.
- Pattern decorations forced a layout reflow on every tick to restart their keyframes, which jittered output enough to visibly flicker physical Art-Net fixtures. The tick handler no longer touches layout.
- The bridge WebSocket tried `ws://<pagehost>:3001` when the UI was served from a public host, which never resolved. It now uses the page host only for localhost and private LAN ranges and falls back to loopback otherwise, so the hosted demo can drive a locally running bridge.
- The sim panel was hard-coded to one scene's channel layout and showed ghost fixtures after a scene switch. It is now rebuilt from the fixtures registered during the last eval. Its "off" state also reads the theme background instead of a hardcoded colour, so blackout looks dark on every theme.
- The `ultratronics 11` template called `spot.dim()` on an RGBW fixture that has no dimmer channel, throwing on every run. The instrument palette was remapped onto discrete colour channels. The fixed version is the one in the **examples** menu; a copy you saved under the old scene model still holds the broken call, so re-load the example if you kept one.

[0.12.1]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.12.1
[0.12.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.12.0
[0.11.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.11.0
[0.10.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.10.0
[0.9.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.9.0
[0.8.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.8.0
[0.7.5]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.7.5
[0.7.4]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.7.4
[0.7.3]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.7.3
[0.7.2]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.7.2
[0.7.1]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.7.1
[0.7.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.7.0
[0.6.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.6.0
[0.5.3]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.5.3
[0.5.2]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.5.2
[0.5.1]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.5.1
[0.5.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.5.0
[0.4.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.4.0
[0.3.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.3.0
[0.2.0]: https://github.com/nicholaspjm/gobo-dmx-live-code/releases/tag/v0.2.0
