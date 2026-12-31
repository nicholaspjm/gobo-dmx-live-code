# Ways to run gobo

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

## The app

**[Download it for Mac or Windows](https://gobolive.cc/download/)**. It is the same editor in its
own window, and it sends Art-Net, sACN and OSC straight out of the network port. That page has the
steps for the first time you open it. On a
computer where the connector is already running, the app sends through it.

## The website

Open the [live link](https://gobolive.cc/) and start coding. The
editor, visualizer, fixture sim and share links need no output at all, and two outputs reach
real fixtures from the page as it stands:

| Call | What it drives | Conditions |
|------|----------------|------------|
| `usb()` | A USB DMX box plugged into this computer, the Enttec DMX USB Pro type. Open the outputs tab from the connection light and pick **usb** to choose the box, then call `usb()` | Chrome or Edge, one universe. A serial port is something a browser is allowed to open |
| `td()` | TouchDesigner, over a WebSocket. TD receives every frame and puts Art-Net on the network for you | TouchDesigner already open on the same machine |

## Website and connector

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

## Run it from a checkout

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

## Unsigned downloads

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

## Phones and tablets

To use gobo from another device on the same network, start it with `--lan`; otherwise the
connector and the dev server answer only this computer:

```bash
npm start -- --lan
```

or, for development, `GOBO_LAN=1 npm run dev`, which opens up both. Then open
`http://<this computer's address>:3001` on the other device (`:3000` for dev). Only do this on
a network you trust: web pages are still checked, but any program on that network can connect
and drive the rig. [SECURITY.md](../SECURITY.md#connector-access)
has the detail.

## Diagnostics and startup mode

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

## TouchDesigner

Two routes, and they differ in what has to be running:

- `td('localhost', 9980)` sends straight from the page to a Web Server DAT, with no connector
  involved. TD then puts Art-Net on the network itself. This one works from the hosted site with
  nothing installed, as long as TD is open on the same machine.
- `osc('127.0.0.1', 9000)` feeds an OSC In CHOP, one channel per driven DMX address. OSC is
  UDP, so this route goes through the connector like Art-Net does.

Full setup for both is in [docs/touchdesigner.md](touchdesigner.md).
