# Security policy

gobo is an operator tool, not a service. This file describes what it does and does not
defend against, so you can decide where it belongs on your network, and so a report you
send me is about a real bug rather than a documented design choice.

## Supported versions

| version | supported |
|---------|-----------|
| latest release | yes; fixes land here only |
| 0.5.0 and later | update to the latest release |
| < 0.5   | no. Connectors before 0.5.0 accept connections from any website and any machine on the network; replace yours |

There are no long-term or maintenance branches. If you're running something older than the
current tag, the fix is to update. A connector that is behind announces its version when the
app connects, and the outputs page says so, including when it is old enough to be open to
other websites.

## Threat model

gobo assumes one operator, on a machine they trust, on a network they trust: a laptop
running the editor and the connector, wired to a lighting rig or a dedicated Art-Net VLAN.
It is not multi-tenant, has no accounts and no roles, and nothing it stores is secret. The
only thing kept on a server is usage data, which holds no code and no addresses
(`docs/privacy.md`). Everything else lives in the browser (`localStorage`, under the `gobo-*-v1`
keys: the working scene buffer, the last forty scenes, saved fixtures, my rig, settings; the settings blob and the fixture
library adopt their pre-rename `lumen-*-v1` values on first load, and the old multi-scene
store `gobo-scenes-v1` is read but never written) and in a local Node process that speaks
unencrypted UDP to lighting hardware.

The hosted build on GitHub Pages is static. Your code never leaves your browser: the scene
travels in the URL fragment, which browsers do not send to the server. DMX only leaves the
machine through a process you started yourself, which is one of three things:

- the connector, a single program that sits beside the hosted page;
- `npm start`, which serves the app and sends the output from one process;
- the desktop app, which is `npm start` in a window.

All three are the same bridge (`packages/bridge`), listening on `localhost:3001`. Treat any
of them as a lighting console with a network port.

## Scene code privileges

`evalCode()` in `packages/core/src/eval.ts` compiles your editor buffer with `new Function()`
in strict mode and calls it with a curated set of arguments: the DMX and fixture API,
Strudel waveforms, `Math`, `console`. That list shadows global names without removing
them. The compiled function runs in the page's own realm, so scene code can reach
`globalThis`, `window`, `document`, `fetch`, `localStorage`, and every other global, patch
`Pattern.prototype` (which `register()` does deliberately, and which persists across
evaluations), or hang the tab with an infinite loop. There is no isolation boundary, no
timeout, and no allow-list of operations.

This is intentional: the tool exists to hot-swap your own code at tick boundaries. **Only run
scene code you trust**, and treat a scene from a stranger as an executable.

"Escaping the eval sandbox" is therefore not a vulnerability, because there is no sandbox
to escape. Reports demonstrating that user code can call `fetch` or reach `window` will be
closed with a link to this section.

The desktop app does not widen this. Its window runs with `contextIsolation`, `sandbox` and
no `nodeIntegration`, and the preload exposes one frozen object, `window.gobo`, holding a
flag and a version string (`packages/desktop/src/preload.cts`). Scene code there has no more
access than in a browser tab, and no access to Node.

There is no browser to ask permission in the app, so the app answers. MIDI, a USB box, copying,
saving a file, full screen and keeping the screen on are allowed, because gobo uses them.
Everything else is refused, the microphone, the camera, location and reading the clipboard
included (`packages/desktop/src/permissions.ts`). The page also cannot load plain `http:`
addresses other than its own.

## Share links carry someone else's code into your browser

The section above assumes the code in the editor is yours. Share links break that
assumption: a stranger chooses what ends up in your buffer, so they get their own threat
model. A scene file somebody sends you holds the same thing. You pick the file yourself, but
opening one is as good as opening their link, and it is treated the same way: it never runs
by itself.

### Threat

`share` encodes the whole scene into a URL fragment
(`packages/ui/src/share.ts`); opening that URL loads the scene into gobo. Since scene code
runs unsandboxed in the page's own realm, a scene you were sent and then ran is a program
you granted, at minimum:

- read and write access, via `localStorage`, to everything gobo has stored on that origin:
  your working scene, the last forty scenes, your fixture library, my rig, your settings;
- your output, through `artnet()` / `sacn()` / `osc()`, meaning it can repoint DMX at any
  host and port it likes, or drive the rig itself;
- the network, `fetch` included, from a page you trust.

On the hosted build every user shares one origin, so "this origin's storage" is your storage.
None of this needs a bug; it is what running the code does. Only reading the code tells a
malicious scene from a harmless one.

### Mitigations

In `handleArrival()` / `replaceBuffer()` in `packages/ui/src/main.ts`, `planLoad()` in
`scene-loading.ts`, and in `share.ts`:

- A scene from a link or a file never runs on arrival, whatever the "loading a scene" setting
  says; only an example picked in the docs panel can. Running it is a deliberate `Ctrl+Enter`
  or a press of the run button. The same holds for a link pasted into a tab that already has
  gobo open, which is handled on `hashchange`.
- What was running before keeps running, so what the lights do is still your own last scene.
  Picking a look, by button, key or MIDI, picks it from that scene and does not run the new
  one, and neither does a run that was still waiting for the formatter when the scene arrived.
- Your own work is not replaced without asking. If you have typed anything since the buffer
  was last replaced or saved to a file, you are asked to confirm before the shared scene takes
  its place.
  Saying no leaves both your buffer and the link where they were, so you can copy your work
  out first and then open the link.
- The decoder never executes the payload and never throws. It refuses anything that does
  not match one of its own payload formats, rejects a hash containing characters outside
  base64url, drains decompression incrementally and abandons it past 512 kB so a deflate
  bomb cannot exhaust the tab's memory, decodes UTF-8 in fatal mode, and requires the
  result to be an object whose `code` is a string. Every failure is "there is no share link
  here", and your own buffer is left alone. A link written before 0.5.0 also carries a scene
  `name`; it is skipped and never rendered, so no attacker-controlled text reaches the
  screen.
- The payload is removed from the address bar once it has been read, with
  `history.replaceState`, so a reload does not offer to replace the scene with itself.

### Residual risk of share links

- Reading the scene before running it is up to you. gobo does not analyse, lint, diff or
  restrict what a shared scene may call, because the eval
  boundary that would make such a check meaningful does not exist by design. Obfuscated or
  merely long code is code you have not read.
- Waiting to be run only delays a run: one habitual `Ctrl+Enter` runs it. There
  is no banner saying where the code came from; the confirm prompt is the only moment it is
  named as a shared scene.
- A shared scene persists once loaded. It is written into the working buffer
  immediately, so it survives a reload, and code you left unread yesterday looks like your
  own scene today.
- An untouched buffer is replaced without asking. The two-line example a new browser
  opens on, or an example you loaded and have not edited, is ours rather than yours, so a
  link replaces it directly. Nothing of yours is lost, but the editor's contents do change.
- A link is not signed. Nothing about it says who wrote the code, and wording in its
  comments is chosen by whoever built it.
- A link you create contains everything in your buffer: node IP addresses, venue
  details, comments you would not have published. Nothing leaves your browser when the link
  is made, but the link itself is the scene, and it is as shareable as any other text.
- Your address bar holds the scene too. After every successful run the page writes the running scene
  into its own URL fragment, so a bookmark or a restored tab brings it back. That means the
  scene is also in your browser history, in whatever syncs your history between devices,
  and on screen for anyone who sees the address bar. Scenes larger than about 60 kB of link
  are not written there.

## Connector access

Browsers do not apply same-origin rules to WebSockets, so a connector that accepted every
connection would let any page open in the operator's browser, and anything on the same
network, stream DMX at the rig and repoint the output. Connectors before 0.5.0 did that.
The connector makes three checks, all in
`packages/bridge/src/access.ts`, applied in `packages/bridge/src/listen.ts` before a request
or upgrade reaches anything else:

- Listening address: `127.0.0.1` and `::1`, and nothing else. Other machines cannot open
  a connection at all.
- WebSocket `Origin`, which a web page cannot forge. Accepted: pages served
  from this computer's loopback on any port (`npm start`, the desktop app, `npm run dev`,
  `vite preview`), the hosted app at `https://gobolive.cc`, and any origin named
  with `--allow-origin`. Refused: every other site, `null` (what a sandboxed iframe or a
  `file://` page sends, and what a hostile page can arrange for itself), browser extensions,
  and anything that is not an http(s) origin.
- `Host` header, on every HTTP request and upgrade. This is the DNS-rebinding
  defence. A page on a name the attacker controls can make that name resolve to `127.0.0.1`
  and then talk to "its own" origin, which passes any check that only compares `Origin` with
  `Host`. Here the host must be an IP literal, which cannot be rebound, or `localhost`.

A refused handshake gets a `403` and is logged once, with the reason.

### LAN mode

`--lan`, or `GOBO_LAN=1` in the environment, makes it listen on every
interface so a phone or tablet can open the app from the machine's LAN address. Web pages
are still checked the same way, with one addition: a page served by this machine at its LAN
address or its own host name is accepted. Any other site, and any DNS name that is not this
machine's, is still refused. Programs are not checked:
**in LAN mode anything on the network that is not a browser can connect and drive the rig**,
because there is no token and no TLS. Use it on a network you trust. `GOBO_LAN=1` opens the
Vite dev server to the network as well; without it that is loopback-only too.

### Residual risk of the connector

- No authentication: a program running on this computer can connect without an
  `Origin` header and is let through. Refusing it would protect nothing: a program already
  running here can send UDP to your rig itself.
- A fork that hosts its own build changes `HOSTED_APP` in
  `packages/bridge/src/index.ts`, or its users start the connector with `--allow-origin`.
  The former address, `nicholaspjm.github.io`, redirects to `gobolive.cc` and has not
  been accepted since 0.7.5.
- A scene you run can still repoint the output. That is the scene-privilege model above,
  reached through the page, not a way around the connector's checks.
- An accepted page learns this computer's network addresses. The connector's first
  message (0.5.3 and later) lists its IPv4 addresses, netmasks and broadcast addresses
  (`packages/bridge/src/networks.ts`), so the outputs panel can offer the `artnet()` line that
  reaches the rig and say when a scene sends somewhere this computer cannot reach. It goes
  only to a page that passed the checks above, and gobo keeps it in the page: it is not
  stored, and not included in a problem report. The connector also tells every such page
  where its output is going and what is wrong with it (`packages/bridge/src/status.ts`),
  which can include an address another page's scene chose.
- Browsers add their own gate for the hosted page. Chrome asks before a public website
  may reach programs on your computer. Allowing it for gobo applies to gobo's whole origin,
  every page there.

## Connector updates

The downloaded connector (0.5.2 and later) replaces itself when a new release comes
out (`packages/bridge/src/updater.ts`). It asks the GitHub API for this
repository's latest release when it starts and once a day, or once the last page
has gone if one is connected then. It downloads the file for its own system over
HTTPS, and refuses it unless its size and SHA-256 match what GitHub published
for that file. It then runs the new file once with
`--version` and refuses it unless it starts and names the expected version, and
only then renames it over itself. It swaps and restarts only once nothing has
been connected for 90 seconds, so it never restarts under a show.

It does not update a copy Homebrew installed (`brew upgrade` does that), a copy
run through npm, the connector inside the desktop app, or a run with
`--no-update`.

### Residual risk of updates

The checksum proves the file is the one GitHub is serving for
that release, not who put it there. Anyone who can publish a release on this
repository can put code on every connector that updates itself, which is the
same trust the first download asked for, now extended to every later one. There
is no signature independent of GitHub. If that is not a trade you want, start
the connector with `--no-update`, or run `npm start` from a checkout you have
read.

## Art-Net, sACN and OSC

Art-Net (UDP/6454, unicast or broadcast depending on the host you configure), sACN E1.31
(UDP/5568, multicast `239.255.<hi>.<lo>`) and OSC (UDP unicast) are cleartext protocols
with no authentication, no integrity check and no replay protection. Anything on the same
segment can watch your levels or inject its own; sACN's priority field is advisory and any
sender can claim any priority. gobo implements these protocols as specified, so it inherits
their properties, and the mitigation is network segmentation, as for any other lighting
controller.

## Unsigned installers

Everything on the releases page is built by the release workflow. The Mac app is signed with an
Apple Developer ID and notarised. The connector binaries and the Windows app are not signed by
an Apple or Microsoft certificate. macOS and Windows will say they cannot verify the developer the first time you open one, and
[Unsigned downloads](docs/running.md#unsigned-downloads) says how to proceed. Homebrew installs the connector without that step. If you would
rather not run an unsigned binary, `npm start` from a checkout is the same program built from
source you can read.

## What to report

Things that break an expectation gobo sets:

- Anything a merely-visited web page can do to gobo: opening a WebSocket to the
  connector from another origin, getting a DNS name past the `Host` check, writing to the
  scene or fixture store, getting code to persist into a scene, or otherwise acting inside
  the app's origin without the operator doing it.
- Anything that reaches the connector from another machine while it is not in LAN mode.
- A shared scene reaching evaluation without a deliberate keystroke, whether on load, on
  a reload, on a hash change, or as a side effect of any other action. Not auto-running is
  the only hard promise the share feature makes, so a way around it is the most serious bug
  this app can have.
- A share payload getting past the decoder: a hash that makes `decodeShareFromLocation`
  return something other than a string of code, or that hangs or exhausts the tab despite
  the size caps.
- Anything that writes to or clears `gobo-scenes-v1`, `gobo-active-scene-v1` or
  `gobo-scene-meta-v1`. Those keys hold scenes from the old multi-scene version and are
  deliberately read-only forever; for many users the browser is the only copy, so a write
  there destroys work that cannot be recovered.
- XSS in the UI: the fixtures page builds rows with `innerHTML` and escapes every
  fixture-supplied string through `escapeText` / `escapeAttr` (`packages/ui/src/library.ts`).
  A fixture id, name, manufacturer, or channel name that escapes that and executes is a bug.
  The same applies to the docs, the sim and the settings.
- Validator bypass: `validateFixture` (`packages/core/src/fixture-validator.ts`) is the
  gate for imported `.gobo-fixture.json` files and for the bundled public library. A def
  that passes it and then breaks something downstream is a bug: resource exhaustion past
  `FIXTURE_LIMITS`, shadowing a built-in, a hostile id reaching a filename or a URL.
- Anything that gets the connector to install a file that is not the published
  release asset for its system, that skips the size or checksum check, or that
  restarts it while a page is connected.
- Connector crashes or hangs: its only inbound surface is the HTTP/WS listener on 3001.
  Malformed JSON is caught per-message, but a request or message that kills the process,
  wedges it, or makes it emit traffic to a destination the operator never configured
  (without going through the documented `config` message) is a bug. A crash matters more
  here than usual: receivers hold their last frame, so the rig stays lit on it.
- Usage data carrying something `docs/privacy.md` says is never sent, or being sent when it
  was turned off.
- Dependency vulnerabilities with a plausible path here: `ws`, Vite, Strudel, Electron
  and their transitives. An advisory in a code path gobo never executes is still useful to
  hear about, at lower priority.

These are known properties of the design, not vulnerabilities: eval sandbox escapes; driving a
connector you started with `--lan` from another program on that network; driving it from a
program on your own computer; sniffing or spoofing DMX on the wire; scene code touching
browser storage or the network; a scene from a share link doing any of that *after you chose
to run it*; the length of a share link; unsigned installers; and scanner output with no
demonstrated impact.

## How to report

Open a private advisory:
https://github.com/nicholaspjm/gobo-dmx-live-code/security/advisories/new

Include the version or commit, what you did, what happened, and what you expected. A
minimal scene, fixture file, or WebSocket message that reproduces it helps more than a
description. If the issue is one of the accepted design properties above, a normal public
issue is fine and easier for everyone.

Expectations: this is a solo hobby project. Handling is best-effort, there is no SLA and no
bounty, and I may be on a job with no laptop for a week. I'll aim to acknowledge within
about two weeks, and I'd rather you hold public details until there's a fix or we've agreed
the behaviour is intended. Credit in the release notes if you want it.
