# gobo

**Live-code DMX lighting in your browser.**

> **Public beta.** It works end to end and it still has rough edges. When you find one,
> [report it](https://github.com/nicholaspjm/gobo-dmx-live-code/issues/new/choose): the
> **report a problem** button in the app's log tab fills in your versions for you.

Write pattern code, watch it on a 512-channel visualizer, and send it to real hardware over a USB DMX interface, TouchDesigner, Art-Net or sACN.

The pattern engine is [@strudel/core](https://strudel.cc): the same waveform and cycle syntax used for live-coding music, wired up to DMX universes instead of audio.

[![Licence: AGPL v3](https://img.shields.io/badge/Licence-AGPL%20v3-blue.svg)](LICENSE)

![A scene running in gobo and edited live: the strip's amber chase is changed to cyan and re-run with ctrl+enter, and the sim follows](docs/media/demo.gif)

---

## Hosted version

**[Open gobo in your browser](https://gobolive.cc/)**. No install required.

New to it? [Your first ten minutes](docs/first-ten-minutes.md) goes from one light to two looks. There are [answers to common questions](docs/faq.md), and [every word gobo knows](https://gobolive.cc/docs/reference/) on one page.

> The web version runs the full editor and visualizer. A USB DMX interface and TouchDesigner are driven from the page with nothing installed; Art-Net, sACN and OSC need [the app for Mac or Windows](https://gobolive.cc/download/), or the connector running beside the page. All of them are below.

---

## What it does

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

---

## Ways to run

gobo is a web page, and for most of what it does the page is all you need. Network lighting
is the exception: Art-Net, sACN and OSC leave as UDP packets, which no browser lets a web page
send, so something native has to run on your computer.

|  | The website | The app | The website + connector | From a checkout |
|---|---|---|---|---|
| Install | nothing | Mac or Windows app | one small program that runs in the background | Node, then `npm start` |
| Editor, sim, share links | ✓ | ✓ | ✓ | ✓ |
| USB DMX box, TouchDesigner | ✓ | ✓ | ✓ | ✓ |
| Art-Net, sACN, OSC | | ✓ | ✓ | ✓ |
| The browser asks permission | | never | once, in Chrome | never |

For a network rig, get the app. The website opens without the internet too, in a browser that
has opened it before.

### The app

**[Download it for Mac or Windows](https://gobolive.cc/download/)**. It is the same editor in its
own window, and it sends Art-Net, sACN and OSC straight out of the network port. That page has the
steps for the first time you open it. On a
computer where the connector is already running, the app sends through it.

### The website

Open the [live link](https://gobolive.cc/) and start coding. The
editor, visualizer, fixture sim and share links need no output at all, and two outputs reach
real fixtures from the page as it stands:

| Call | What it drives | Conditions |
|------|----------------|------------|
| `usb()` | A USB DMX box plugged into this computer, the Enttec DMX USB Pro type. Open the outputs tab from the connection light and pick **usb** to choose the box, then call `usb()` | Chrome or Edge, one universe. A serial port is something a browser is allowed to open |
| `td()` | TouchDesigner, over a WebSocket. TD receives every frame and puts Art-Net on the network for you | TouchDesigner already open on the same machine |

### Website and connector

This is the way to stay in the browser, and the way to reach a network on Linux. The connector sends what the hosted page gives it. Download the one for your system from
[Releases](https://github.com/nicholaspjm/gobo-dmx-live-code/releases/latest) and run it once. It
sets itself to start when you log in, and `--uninstall` undoes that. If you move the file, run it
once from its new place and the login item follows. Then open the app and press
`ctrl+enter`.

The first time, it runs in a terminal window: leave that open until you next log in. After that it
has no window. To stop it, end `gobo-connector` in Activity Monitor or
Task Manager, or run `pkill -f gobo-connector` on macOS or Linux. A Homebrew copy is stopped with
`brew services stop gobo-connector`.

The connector updates itself (0.5.2 and later). While no page is connected it looks for a new
release, downloads it, checks it against the checksum GitHub publishes, and switches over, so a
show is never interrupted. `--no-update` turns that off. A Homebrew copy is updated with
`brew upgrade gobo-connector` instead.

On an Apple Silicon Mac or x86_64 Linux, Homebrew installs it without the first-run warning,
because what it installs is not marked as downloaded:

```bash
brew tap nicholaspjm/gobo https://github.com/nicholaspjm/gobo-dmx-live-code
brew install nicholaspjm/gobo/gobo-connector
brew services start gobo-connector
```

With Node installed, `npx gobo-connector@latest` runs the latest one without installing
anything. It runs until you close the terminal, and nothing starts at login.

Chrome asks before a website may reach a program on your computer, and the connector is one.
When it asks about gobo, allow it. If you blocked it, the outputs tab in the app says so;
change it from the icon beside the address, under local network access. Running gobo from a
checkout avoids the prompt, because the browser does not ask when a page served from your own computer
connects to it.

The connector listens on `localhost:3001` and answers only gobo's own pages, so another website
open in the same browser cannot drive your rig through it. A copy of gobo hosted somewhere else,
a fork for instance, needs `--allow-origin https://that.site` when the connector starts.

From a checkout, `npm run autostart` starts the connector at login instead, so from then on
the hosted page connects without you starting anything. It is a per-user login item, needs no
administrator rights, and `npm run autostart -- --remove` undoes it. On Linux, run the
`systemctl` line it prints as well.

### Run it from a checkout

One command serves the app and sends the output from the same process, on
http://localhost:3001, and opens a browser on it:

```bash
git clone https://github.com/nicholaspjm/gobo-dmx-live-code.git
cd gobo-dmx-live-code
npm install
npm start
```

It needs no internet once installed, so this is the one to take to a venue. The page talks to it
over a same-origin WebSocket, so there is no second process to start and the browser never asks
for permission. The app runs on an Intel Mac. The connector does not, so there
use the app or this route.

Use `npm run dev` while working on gobo itself: Vite on http://localhost:3000 with hot reload,
and the connector alongside it.

### Unsigned downloads

The Mac app is signed and checked by Apple. The connector and the Windows app are not signed, so
your system will say it cannot check who made them.

- **macOS connector:** open it once and let it be refused, then go to System Settings, Privacy &
  Security, and choose Open Anyway. A browser download also loses its execute bit, so
  `chmod +x gobo-connector-macos` first; if Open Anyway does not appear for it,
  `xattr -d com.apple.quarantine gobo-connector-macos` clears the flag the browser set. Or use
  Homebrew, above.
- **Windows:** SmartScreen says "Windows protected your PC". Choose More info, then Run anyway.
- **Linux:** `chmod +x` the file, then run it.

If you would rather not run an unsigned binary at all, `npm start` from a checkout is the same
program, built from source you can read.

### Phones and tablets

To use gobo from another device on the same network, start it with `--lan`; otherwise the
connector and the dev server answer only this computer:

```bash
npm start -- --lan
```

or, for development, `GOBO_LAN=1 npm run dev`, which opens up both. Then open
`http://<this computer's address>:3001` on the other device (`:3000` for dev). Only do this on
a network you trust: web pages are still checked, but any program on that network can connect
and drive the rig. [SECURITY.md](SECURITY.md#connector-access)
has the detail.

### Diagnostics and startup mode

When nothing reaches the rig, run `npm run doctor`. It checks each link in the chain and reports
what it measured, including a mistake that fails silently: sending to your own machine's IP. It also lists the networks
this computer is on, so you can check the node is on one of them.

`packages/bridge/bridge.config.json` sets the connector's startup output. It ships in `artnet`
mode pointed at `127.0.0.1`, which only reaches software on the same machine. Edit the host
to your subnet broadcast or a node's IP for real hardware:

```json
{ "mode": "artnet", "artnet": { "host": "192.168.1.255", "port": 6454 } }
```

Supported modes: `artnet`, `sacn`, `osc`, `mock`. Calling `artnet()` / `sacn()` / `osc()` /
`mock()` from editor code overrides this at runtime (see [DMX output configuration](#dmx-output-configuration)).

---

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

---

## Scenes and links

There is one working scene, with no name. It autosaves to the browser as you type (debounced at
~0.5 s), so a refresh, a crash or a closed laptop loses nothing; switch that off under
**autosave** in settings, and it is saved when you run it and when the tab closes. With gobo open
in two tabs, the one edited last is what a refresh brings back.

**share** in the top bar copies a link carrying the entire scene and shows you what it copied
(details below). The same dialog can give you the code as plain text instead, for a scene too long
to paste as a link.

The bundled scenes are on the panel's **scenes** tab, in four lists. **Starter scenes** are common
rigs with a few looks ready to pick: one light, a row of pars, two moving heads, a strobe and
blinders, pixel bars, LED tape, and four pars with a strobe. Open the closest one and put in your
own lights and addresses. **Advanced** has two bigger ones, patched by loops: an LED wall of 432
pixels, and a build and drop that runs itself on 22 lights. **One idea each** has ten short ones:
a rhythm in quotes, colours in time, fades, a chase, a pixel strip, a pixel grid, moving heads, looks
and cues, a scene that needs no lights at all, and the two lines gobo opens with. **Longer scenes** has
*language tour* (most of the language in one file), *one custom fixture*, *a set that plays itself*
and *showcase* (a set to perform against a 124 BPM track). Most are files in `demos/`. Each has a
short link of its own, such as `https://gobolive.cc/#example=light-show`; the last word is the
scene's id in `packages/ui/src/examples.ts`. The docs have links too:
`https://gobolive.cc/#docs=fixtures` opens that tab, and any other word, `#docs=fadeOut`, is looked up.

> **Some scenes flash.** The showcase, the drop in the self-playing set, *a strobe and two blinders*
> and any strobe pattern can flash fast enough to trigger seizures in people with photosensitive
> epilepsy. Warn an audience before you use them.

### Files

`Ctrl+S` saves the scene to a `.js` file. `Ctrl+O` (`Cmd+O` on a Mac) opens one, and so does
dropping it on the page. **new scene**, **open a file** and **save to a file** are also at the top
of the scenes tab. The file is the code and nothing else, so any text editor highlights it,
git diffs it line by line, and pasting it into gobo does the same as opening it. A scene that lives
only in this browser cannot be carried to the laptop going to the gig, kept in git, or backed up.

Chrome and Edge ask what to call the file and where to put it the first time, and
`Ctrl+S` writes to the same file after that. It asks again if the file has been changed outside gobo,
and once you reload the page. **save to a file** always asks, for a second copy.
Other browsers download a new file each time, called `gobo-scene.js` or after the file or example the
scene came from.

A line at the top such as `// @title Night drive` names the browser tab, and suggests the file name.

### Changing scenes while the lights are on

Putting another scene in the editor does not touch the rig. The last scene runs until you press
`Ctrl+Enter` on the new one, and the status bar says so. The same goes for **new scene**, which makes
it a way to write the next one during a set. The looks on the cue bar are still the running scene's,
and stop still stops it.

**loading a scene** in settings has the two other choices: start a bundled example straight away, as
Strudel does, or stop the lights first. A scene from a link or a file never starts by itself.

gobo asks before it replaces a scene you have edited since you last saved it to a file, and undo
brings the old one back until you reload.

### Share links

**share** copies a URL of the form `https://gobolive.cc/#s1=<the whole scene>`. From
`npm start` or another address on your own network, the link still points at gobolive.cc,
since nobody else can open yours; a copy hosted at a public address links to itself. The scene
is in the link: JSON, deflated with the browser's own `CompressionStream`, then base64url-encoded
into the fragment. If the clipboard is unavailable (an insecure context, or a browser that
refuses), the link is shown in a dialog to copy by hand. There is no server, so a link cannot
expire, 404, or be revoked. A URL fragment is never sent in an HTTP request, so even the host
serving gobo never sees your code.

The trade-off is length. Deflate gets typical scene source to around a third of its size and
base64 adds about a third back, so a 2 kB scene lands near 900 characters of link. Browsers
handle far longer URLs, but chat apps, mail gateways and QR codes start truncating somewhere
past 2000 characters. gobo reports the character count when it copies and warns when a link
crosses that mark. For a big set, use **copy the code instead** in the same dialog and send that.

A link carries the code and nothing else. Saved fixtures, settings and themes stay in your
browser, so a scene relying on a fixture you imported needs its `defineFixture()` call in the
scene itself to work on someone else's machine.

> **A shared link is someone else's code, and scene code is not sandboxed.** Opening one and
> pressing `Ctrl+Enter` runs it on your machine. A shared scene never runs by itself, and asks
> before it replaces what you had. Read it before you run it. The same goes for a scene file
> somebody sends you.
> [SECURITY.md](SECURITY.md#share-links-carry-someone-elses-code-into-your-browser) has the
> detail.

### Old named scenes

Earlier builds kept several named scenes in a top-bar dropdown. If you have any, a one-time
notice lists them with a download button each, so you can turn them into `.js` files. The old
storage is left exactly as it was: dismissing the notice deletes nothing, and neither does
anything else in this version.

---

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `Ctrl+Enter`, `Alt+Enter` or `Cmd+Enter` | Evaluate the whole document |
| `Ctrl+.` or `Alt+.` | Stop. Blackout by default, with moving heads left pointing where they are; `freeze` if set that way in settings. A second press blacks out either way |
| `Ctrl+Space` | Stop, as an alias that also preempts the autocomplete popup |
| `Ctrl+Shift+Enter` | Evaluate only the edits inside the selection, or the block around the cursor |
| `Ctrl+S` | Save the scene to a file. `Cmd+S` as well |
| `Ctrl+O` | Open a scene from a file. `Cmd+O` on a Mac |
| `Alt+W` / `Alt+Q` | Jump to the next block, or the one before: a look, a `$:` line, a function |
| `Ctrl+Shift+F` | Format the buffer |
| `Alt+1`…`Alt+9` | Pick that look, when the scene calls `cue()` |
| `T` | Tap tempo (ignored while typing in the editor or any input) |
| `Alt+T` | Tap tempo without leaving the code |
| `Alt+S` | Put the bar back to one |
| `Alt+M` | Minimal view: tuck away the top bar, sim panel, level strip and status bar. Point at the top edge for the bar, or the bottom edge for the rest. Clicking the mark does the same |

On a Mac, `Cmd` works in place of `Ctrl` for running, stopping and running a block.

Turning on **block on ctrl+enter** in settings swaps `Ctrl+Enter` and `Ctrl+Shift+Enter`
over, so the plain chord takes the block and the shifted one takes the document.

---

## Architecture

```
packages/
  core/     Clock worker, scheduler, pattern eval, DMX state, WS client, fixtures
  bridge/   Node WebSocket server → Art-Net / sACN / OSC / mock UDP
  ui/       Vite frontend: CodeMirror editor, visualizer, sim panel, docs
  desktop/  Electron app: the frontend and the bridge in one window
```

Data flow, one tick:

```
Clock (Web Worker, 60 Hz, setInterval)
   │  postMessage("tick")
   ▼
Scheduler (main thread)
   • advance cyclePos by (bpm / 60 / 4) * dt      (gaps over 3 s count as 100 ms)
   • fire per-tick callbacks
   ▼
DMX.tick(cyclePos)
   • zero every universe buffer
   • for each channel def: pattern.queryArc(cyclePos, cyclePos + ε)
   • clamp 0-1, scale to 0-255, write Uint8Array(512)
   ▼
Visualizer (rAF, 30 fps, read-only snapshot)   +   WS sender (wall-clock throttled)
                                                        │
                                                        ▼
                                                     Connector
                                                        │
                                                        ▼
                                             UDP: Art-Net / sACN / OSC
```

### Engine

- The clock lives in a Web Worker. Its code is part of the bundle ([clockWorker.ts](packages/core/src/clockWorker.ts)), so a run fetches nothing. A `setInterval(16)` in it posts `"tick"` messages to the main thread. The browser's limit on a hidden page's timers does not apply to a worker's ([scheduler.ts](packages/core/src/scheduler.ts)).
- The cycle position advances by `(bpm / 60) / 4` cycles per second (4 beats per cycle). A gap of up to 3 s between ticks counts in full, so the show is still on the beat after a dialog or a long GC pause. A longer one, such as the machine sleeping, counts as 100 ms, so the phase doesn't leap ([scheduler.ts](packages/core/src/scheduler.ts)). An external clock provider (audio playhead) can override `cyclePos`; nothing installs one in this release.
- Pattern evaluation uses [@strudel/core](https://strudel.cc) as the pattern engine. `sine`, `saw`, mini-notation, `.slow / .fast / .add / .range / .early / .late` are Strudel patterns. Each tick, every registered channel calls `pattern.queryArc(cyclePos, cyclePos + ε)` to sample the value at that moment ([dmx.ts](packages/core/src/dmx.ts)). The gobo-specific chain methods `.flash / .glow / .wave` are added by monkey-patching `Pattern.prototype`; user code can add its own with `register(name, change)`, as in `register('punch', range(-4, 1))` ([eval.ts](packages/core/src/eval.ts)). If Strudel fails to load, evaluation is disabled and the status bar says why; reload the page to retry. There is no fallback waveform mode.
- Live eval is not sandboxed. User code runs via `new Function(...)` in strict mode with a curated globals object (DMX API, fixture API, Strudel waveforms, `Math`, `console`). Those names shadow the page's globals without removing them, and the code runs in the page's own realm. That keeps hot swaps fast and gives no protection against hostile code ([eval.ts](packages/core/src/eval.ts), and [SECURITY.md](SECURITY.md)).
- Universe state is a `Map<number, Uint8Array(512)>`, zeroed and rewritten every tick, so a scene swap is atomic at the tick boundary ([dmx.ts](packages/core/src/dmx.ts)).

### Runtime behaviour

- Hidden tabs: the clock is in a worker, and the visualizer's rAF loop never drives DMX. Chrome on a Mac also lowers a hidden page's priority, which cut the output to about five frames a second, so while the tab is hidden and a scene is sending to lights the page holds a silent audio output open to keep its rate ([keep-pace.ts](packages/ui/src/keep-pace.ts)).
- Hot swap: a run builds its scene to one side and swaps it in only once all of it has evaluated. A run that fails leaves the scene that was playing as it was, and one that succeeds reaches the wire whole on the next tick ([dmx.ts](packages/core/src/dmx.ts)).
- Send rate: each frame is timed from when the previous one was due, not from the tick that sent it, so the average is the rate you picked even though the clock ticks every 16 ms (default 40 Hz; 25 / 30 / 40 / 44 in settings, since DMX itself carries about 44 frames a second). A slow render tick does not back up the send queue ([send-pacer.ts](packages/core/src/send-pacer.ts), [settings.ts](packages/ui/src/settings.ts)).
- Going dark: idle all-zero universes are skipped to save UDP bandwidth. When a universe goes from live to all-zero, the page sends one trailing zero-frame so downstream fixtures latch off; Art-Net and sACN receivers otherwise hold the last value indefinitely ([websocket.ts](packages/core/src/websocket.ts)). Stop sends zeros to every universe the page has lit, each time it is pressed, except on the channels that aim a moving head, which keep their value so it does not swing round. The page tells the connector which those are, so a closed tab or a stopped connector leaves the heads alone too. The connector sends a dark frame three times over 120 ms, because UDP does not retransmit ([frames.ts](packages/bridge/src/frames.ts)).
- Leaving nothing lit: when a page closes, crashes or drops off the network, the connector darkens the universes that page was lighting and no other page is. A page frozen by its scene is still connected, so its look is held until the page is closed. In the desktop app the stop keys close it ([frozen.ts](packages/desktop/src/frozen.ts)). It does the same when it is stopped (ctrl+C, a closed terminal, logging out). Changing the output darkens the old target first. Ending the process from Task Manager or with `kill -9` gives it no chance to.
- Holding a look: when frames stop but the page is still connected, as with `freeze`, the connector sends the last one again about once a second on Art-Net and sACN, so a receiver does not take the source for lost. On sACN it does the same for a dark universe for half a minute.
- Changing output: a run that names a different output darkens the old one and stops feeding it. A run that names none keeps the output it had ([eval.ts](packages/core/src/eval.ts)).
- Slow receivers: when a connector or a `td()` receiver stops reading, the page holds frames back and sends the newest one once it catches up. A blackout does not wait.
- Staying awake: while a scene runs the page asks the browser to keep the screen on ([wake-lock.ts](packages/ui/src/wake-lock.ts)). A hidden tab cannot hold that lock, and closing the lid still sleeps a laptop.
- Per-tick errors: a broken pattern's error is caught, the clock keeps running, and that channel outputs zero until you fix it ([scheduler.ts](packages/core/src/scheduler.ts)).
- Connector reconnect: two seconds after a close, doubling to a thirty-second ceiling, and back to two the moment a scene picks an output that needs it. Frames are dropped while disconnected, but a stop is kept and sent when the connection returns ([websocket.ts](packages/core/src/websocket.ts)).
- Latency floor: one clock tick (~16 ms) + up to one send interval (25 ms at the default 40 Hz) + WS hop + UDP hop. The connector adds no buffering: each incoming WS message triggers an immediate UDP send, with no coalescing ([bridge/index.ts](packages/bridge/src/index.ts)).
- Inline pattern widgets hook the same `onTick` the DMX loop uses rather than a separate rAF, so their visuals stay phase-locked with the lights ([inline-viz.ts](packages/ui/src/inline-viz.ts)). The 512-bar visualizer runs its own rAF loop over a read-only snapshot with light exponential smoothing, so the on-screen strip never contends with the DMX path ([visualizer.ts](packages/ui/src/visualizer.ts)).

### Output protocols

One WebSocket frame in, one UDP send out per universe. Wire cadence matches whatever the browser sends, apart from the repeats described above.

| Mode | Packet | Transport | Notes |
|------|--------|-----------|-------|
| Art-Net | 530-byte ArtDmx (`OpOutput 0x5000`) | UDP to the configured host, port 6454; unicast or a broadcast address, your choice | Full 512-channel payload each frame; sequence 0, so receivers do not reorder |
| sACN (E1.31) | 638-byte E1.31 packet | UDP multicast `239.255.<hi>.<lo>`, port 5568 | Random CID per connector process, source name `gobo`; a sequence counter per universe. Scene universe 0 goes out on the base universe, the first argument of `sacn()`; the others go out as numbered. Streams are ended with the terminated flag when the output changes or the connector stops |
| OSC | `/gobo/<uni>/<ch>` float | UDP unicast | Only channels that are non-zero, plus one zero per channel transitioning off. A blackout repeats those zeros twice |
| Mock | n/a | n/a | Logs the non-zero channels about once a second (every `mock.logIntervalFrames` frames) |

### Fixtures

A fixture profile is an ordered list of `{offset, name, type}` channel descriptors ([fixtures.ts](packages/core/src/fixtures.ts)). `fixture(start, id)` returns an object where each channel name becomes a setter that writes to `start + offset` on the target universe. Generic helpers `.color(…) / .off() / .full()` walk the light-emitting channels of whatever fixture you gave them, so the same call works on `rgb`, `rgbw`, `dim-rgbw`, or a moving head ([fixtures.ts](packages/core/src/fixtures.ts)). A channel counts as a colour when it is named `red`/`green`/`blue`/`white` in any case and with any trailing number, or spelled `r`/`g`/`b`/`w` and declared `type: 'color'`. `.color()` takes one colour, several, or an array of them: a run spreads across whatever pixels the fixture has, and a single-position fixture like a par says so rather than dropping the rest. Pixel strips (`rgbStrip`, `rgbwStrip`) lay out N × 3 or N × 4 contiguous channels and answer `.color(…)` and `.fill(…)` alike, plus `.pixel(i, …)`, `.pixelGrid([…])`, `.each(pattern)`, `.rainbowChase(…)`. Roll your own with `defineFixture(id, def)`.

`group(...)` puts fixtures, strips and a fixture's `.pixels` behind the same setters, so one line covers a mixed rig. A fixture counts as one element however many channels it has and a strip counts one per pixel, which is what `.each(pattern)` walks: `group(washA, washB, bar.pixels).each(sine.slow(4), 4)` runs the wave on every element a step later than the last, one phase ramp across the lot, in the order written. A role only some members have is applied to those; a role no member has throws rather than doing nothing.

Every channel write goes through one function ([dmx.ts](packages/core/src/dmx.ts)), which is where the value contract lives. An omitted value means full, so `wash.red()` is red on. A quoted string is mini-notation, as in Strudel. Anything else that is not a finite number or a pattern is rejected with the channel named: a function that was never called, `null`, `NaN`. Storing them would read as 0 on every tick, and the scene would run green with the light off.

---

## DMX output configuration

Set the output from your code, at the top of the editor. Switching modes while running reconfigures the connector:

```js
usb()                      // USB DMX box on this computer, nothing installed
// td('localhost', 9980)   // TouchDesigner Web Server DAT, nothing installed
// artnet('2.0.0.100')     // Art-Net: node IP to unicast, or a broadcast address
// sacn(1, 100)            // sACN E1.31: second arg is priority
// osc('127.0.0.1', 9000)  // OSC: /gobo/<uni>/<ch> floats
// mock()                  // console log, printed by the connector
```

`usb()` and `td()` are driven by the page itself, so they work in a plain browser. `artnet()`,
`sacn()`, `osc()` and `mock()` go through the connector, the only part that speaks UDP, so they
need it running: `npm start`, or the connector on its own. `npm run dev` starts the connector with
the UI, `npm run dev:bridge` alone. `bridge.config.json` sets the startup default; these calls
override it at runtime.

---

## TouchDesigner

Two routes, and they differ in what has to be running:

- `td('localhost', 9980)` sends straight from the page to a Web Server DAT, with no connector
  involved. TD then puts Art-Net on the network itself. This one works from the hosted site with
  nothing installed, as long as TD is open on the same machine.
- `osc('127.0.0.1', 9000)` feeds an OSC In CHOP, one channel per driven DMX address. OSC is
  UDP, so this route goes through the connector like Art-Net does.

Full setup for both is in [docs/touchdesigner.md](docs/touchdesigner.md).

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| Nothing on the rig, dot reads `disconnected` | Connector not running, or the page can't reach `ws://<host>:3001` | `npm start`, or the connector. The page reconnects by itself |
| The outputs tab says the browser is blocking the connector | Chrome's local network access permission was refused for the hosted site | Allow it from the icon beside the address, or run gobo locally, where there is nothing to allow |
| Connector running, a copy of gobo hosted elsewhere will not connect | The connector answers only its own pages and the official hosted site, and says so in its log | Start it with `--allow-origin https://that.site` |
| Dot reads `connector`, rig still dark | Connector in the wrong mode. With no config file it starts in `mock` and only logs | Call `artnet(…)` / `sacn(…)` / `osc(…)` at the top of the scene and re-run; the connector prints a `config updated` line naming the new mode |
| Connector logs Art-Net sends, fixtures dark | Wrong destination. `artnet()` with no argument targets `127.0.0.1`, loopback only | Unicast the node (`artnet('2.0.0.100')`) or broadcast the subnet (`artnet('2.255.255.255')`); the connector logs the address it used |
| Visualizer flat but the rig responds, or the reverse | The scene is driving more than one universe. Every call defaults to universe 0, so something is naming another. The strip draws one universe at a time, with a button for each | Give the scene one universe, or point the interface at the one you want. On the connector every universe is sent, but a USB interface carries only one, and the run says which universes are not reaching it |
| Fixtures stay lit after `Ctrl+.` | Stop action is set to `freeze`, which holds the last frame by design (the default is `blackout`) | Set it back to `blackout` in settings. A blackout pressed while the connector is away is sent when it comes back. Closing the tab also darkens what it was lighting, whatever the stop action is |
| Rig stuck on its last colour after commenting a pattern out | The zero-frame sent when a universe goes dark was lost on the network | `Ctrl+.` sends zeros again, as often as you press it |
| Wrong fixtures respond, everything off by one | DMX is 1-based: `ch(1, …)` is channel 1, `fixture(start, id)` covers `start` … `start + channelCount - 1` | Check the fixture's address and channel count; address 1 is gobo's channel 1, not 0 |
| sACN lands on the wrong universe | Only scene universe 0 moves: it goes out on the base universe, the first argument of `sacn(base, priority)`, which is 1 unless you say otherwise. Every other universe goes to `239.255.<hi>.<lo>` as numbered | Set the base for a scene that names no universe, or name one with `uni()` or the fixture universe arg. A scene that uses both 0 and the base sends two looks to one universe, and they flicker; move one |
| On macOS, nothing arrives from the connector that starts at login | macOS has not allowed it onto the local network. A program started from a terminal is not asked, so `npm run doctor` can work while this does not | Allow gobo in System Settings, Privacy & Security, Local Network, then start it again |
| Hosted https page can't reach a connector on another machine | From `gobolive.cc` the page always dials `ws://localhost:3001`. Browsers allow loopback from https, but block `ws://` to any other host | Run the connector on the browser's machine, or run gobo on that machine with `npm start -- --lan` and open it at `http://<its address>:3001` |
| Nothing arrives in TouchDesigner | Connector still in Art-Net or mock mode, or the `OSC In CHOP` port doesn't match `osc(host, port)` | See [docs/touchdesigner.md](docs/touchdesigner.md); only channels you drive are transmitted |
| Stutter, or a saturated network | Send rate too high for the link | Drop **send rate** to 30 Hz in settings |
| A share link opens gobo but loads no scene | The link was truncated in transit. Chat apps and mail clients cut long URLs, and half a payload cannot be decoded | Re-send it as a link, not as text that wraps, or use **copy the code instead** in the share dialog and send the text |
| Opened a shared scene and nothing happens | A shared scene never runs by itself, because it is someone else's code | Read the code, then `Ctrl+Enter` |
| The lights do not match the code | Another scene was put in the editor and has not been run, so the last one is still playing. The status bar says so | `Ctrl+Enter` swaps the new one in, `Ctrl+.` stops the old one |

---

## Tech stack

- [TypeScript](https://www.typescriptlang.org/) + [Vite](https://vitejs.dev/)
- [@strudel/core](https://strudel.cc): cycle-based pattern engine
- [CodeMirror 6](https://codemirror.net/): code editor
- [ws](https://github.com/websockets/ws): WebSocket server in the connector (Node.js)
- ArtNet 4 / sACN E1.31: DMX protocol output

---

## Project

- [Report a problem](https://github.com/nicholaspjm/gobo-dmx-live-code/issues/new/choose), or the **report a problem** button in the app's log tab, which fills in your versions
- [Discussions](https://github.com/nicholaspjm/gobo-dmx-live-code/discussions): questions, ideas you want to talk through, and things you made
- [CHANGELOG.md](CHANGELOG.md): what landed in each release
- [CONTRIBUTING.md](CONTRIBUTING.md): dev setup, fixture contributions, PR expectations
- [SECURITY.md](SECURITY.md): threat model, what a share link hands you, why the eval is unguarded on purpose, and what the connector will and will not answer
- [fixtures/README.md](fixtures/README.md): public fixture file format

---

## Code signing policy

What is signed, by whom, and who approves a release: [code signing
policy](docs/code-signing.md).

## Privacy

The website sends anonymous counts of what gets used, with no cookie and no ID. The
app sends nothing unless you turn it on, and the connector and a copy you run yourself
never do. Nobody in the EU, the EEA or the UK is counted. Your code is never sent. The
[privacy policy](docs/privacy.md) lists every field and how to turn it off.

## Licence

gobo is AGPL-3.0-or-later: you can use, study, change and share it. A changed
version has to stay under the same terms, and section 13 extends that to running
it as a network service, so hosting a modified gobo means publishing your
changes. Nobody can release a closed-source version of it.

The licence is partly a choice and partly required: the app bundles
[@strudel/core](https://strudel.cc), which is AGPL, so the distributed app has
to be AGPL too. The app lists every package it ships, with its licence, under **about** in the
docs panel.

The connector under [`packages/bridge`](packages/bridge) is MIT. It contains
no AGPL code and depends only on `ws`, so other lighting projects can reuse it
freely.

There is no contributor licence agreement and there will not be one:
contributors keep their own copyright. See [GOVERNANCE.md](GOVERNANCE.md).
