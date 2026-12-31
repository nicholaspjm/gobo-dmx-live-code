# Contributing

gobo is open to contributions. Fixtures are the easiest and most useful place to
start. For anything else, open an issue first.

The app is AGPL-3.0-or-later, and a contribution to it is too. The connector
under `packages/bridge` is MIT, so it stays reusable by other lighting
projects. [GOVERNANCE.md](GOVERNANCE.md#why-agpl) says why it is split that way.

---

## Scope and invariants

gobo is a live-coding instrument that drives DMX. It is not a lighting desk with a
scripting tab. Every feature, name and affordance is judged against live-coding
practice first, and a change that reads as desk-thinking needs a much better
argument than one that reads as code-thinking.

In live coding the performance is writing and evaluating code. A bar of pre-written
looks to select between is pre-composed playback, which live coding defines itself
against. Prefer a pattern to a button.

A change that breaks one of these seven invariants is wrong, however useful it looks:

1. **A failed evaluation is a no-op on the wire.** Compile before touching live
   state. A mistyped paren is a status-bar message, never a blackout.
2. **The panic verbs are absolute.** `Ctrl+.`, `Ctrl+Space` and `hush()` clear
   every light. No ownership scheme, layer or merge may spare a channel from them.
   This alone rules out every additive or union commit. The two stop keys leave the
   channels that aim a moving head as they are, because those make no light and
   zeros would swing it round (`darkFrame()` in
   [dmx.ts](packages/core/src/dmx.ts)).
3. **Every lit channel traces to a line on screen.** Nothing may light a channel
   that no line on screen explains, and anything a line turns on must go off when
   that line is deleted. The one exception is putting another scene in the editor,
   which leaves the last one running until the new one is run, as Strudel does. The
   status bar says so for as long as that lasts. An error takes its place, other
   messages do for a few seconds, and minimal view hides the bar. My rig, on the
   fixtures tab, runs before every scene and is not on screen, so it may say what
   the lights are and never light one.
4. **An evaluation is atomic and phase-preserving.** The swap happens at a tick
   boundary and the clock is never reset by a run, so re-running unchanged code is
   invisible on the rig. Much of the design rests on this, so check it still
   holds before changing the eval path.
5. **What the performer set by hand survives a re-run; what the document declares
   does not.** Slider and picker positions, the cue selection, MIDI values and
   tempo persist. Channel definitions are rebuilt from scratch every time.
6. **Prefer a value read at query time over a reason to re-evaluate.** `slider()`,
   `midi()` and `pick()` are the model: the rig follows the hand without the
   document being run again.
7. **Warnings stay rare.** A guard that fires on the common case gets ignored, so
   no feature may make the overwrite note, or any other warning, routine.

Keep Strudel's vocabulary. gobo builds on `@strudel/core` and `@strudel/mini`, and a
pattern copied out of the Strudel docs should run here. Renaming one of their verbs
makes this a dialect; the passthrough list in `packages/core/src/eval.ts` enforces
that.

Desk affordances are allowed, since the person using this is often a lighting
operator at a gig who cannot stop the song. They sit beside the code-first path, never
as the only way to do something, and they should be labelled for what they are.

---

## Fixture contributions

Most lights are already in [the light library](fixtures/library/README.md), which is built
from the Open Fixture Library and QLC+. A fix to one of those belongs in the collection it
came from.

A light that is in neither goes in `fixtures/`, one JSON file each, bundled into the app at
build time. Once yours is merged, every gobo user can write `fixture(1, 'your-id')`
without defining anything.

Read [`fixtures/README.md`](fixtures/README.md) first. It is the format reference:
schema, channel types, and the limits the validator enforces.

The flow:

1. Define it in the editor with `defineFixture('your-id', {…})` and hit `Ctrl+Enter`.
2. Open the panel's **fixtures** tab. Your fixture is listed under *Defined this session*.
3. Click **share**. That opens a GitHub new-file page with `fixtures/your-id.json`
   pre-filled; *Propose change* forks the repo and opens the PR for you. By hand
   instead: **export** downloads `your-id.gobo-fixture.json`, which you rename to
   `your-id.json` before dropping it in `fixtures/`. The validator rejects any file
   whose name isn't `<id>.json`.
4. CI runs `scripts/validate-fixtures.mjs` on every PR touching `fixtures/`, the same
   validator the app uses at runtime. Run it yourself first with
   `npx tsx scripts/validate-fixtures.mjs`.
5. A human reviews after that, mostly checking the channel map against the real
   fixture's DMX mode. Link the manual or mode chart in the PR description.

Merging to `main` also triggers the Pages deploy, so an accepted fixture is live on
the hosted app a few minutes later.

---

## Dev setup

Clone, `npm install`, `npm run dev`. The [Ways to run gobo](docs/running.md#run-it-from-a-checkout)
has the commands. `npm run dev` starts both workspaces: the UI on
http://localhost:3000 (Vite) and the bridge on ws://localhost:3001 (`tsx watch`,
restarts on save). It needs Node 22.12 or
later; CI and the released connectors use the version in `.nvmrc`.

Both answer this computer only. To try it from a phone or tablet on the same
network, `GOBO_LAN=1 npm run dev` opens up both at once. A flag will not do it:
`npm run dev:bridge -- --lan` hands `--lan` to npm, which keeps it, and the
bridge starts loopback-only without saying so. The bridge also answers only
gobo's own pages; a page it refuses is named in its log, with the reason.

The rest of the scripts:

| Command | Does |
|---|---|
| `npm run dev:ui` / `npm run dev:bridge` | either half on its own |
| `npm run build` | UI production bundle → `dist/` (what Pages deploys) |
| `npm run preview` | serve that bundle locally |
| `npm run bump -- 0.6.0` | set the version in all eight places it is written (five package.json files, the lockfile, `APP_VERSION`, `CONNECTOR_VERSION`). No commit, no tag; the changelog section is still yours to write |
| `npm run record:demo` | re-record `docs/media/demo.gif` and `screenshot.png` from the current build, with headless Chrome and ffmpeg. Do it before a release that changes what the app looks like |
| `npm run bridge:build` / `npm run bridge:start` | compile the bridge with `tsc`, then run it from `dist` |
| `npm run bridge:selftest` | send a known ramp straight to the wire, bypassing browser and bridge; `--help` for options |
| `npm test` / `npm run test:watch` | types and vitest / vitest on its own |
| `npm run smoke` | open the build in headless Chrome, run a scene, and check the Art-Net that comes out. Build both halves first; needs port 3001 free |

Tests live next to the source they cover. The root `vitest.config.ts` scopes the
run to `packages/*/src/**/*.test.{ts,mts,js,mjs}`, so a test file anywhere else
won't be picked up. More is welcome, especially anything pinning the timing path.

Releasing, and undoing a bad release, is in [docs/releasing.md](docs/releasing.md).

---

## Project layout

```
packages/core/     clock worker, scheduler, pattern eval, DMX state, WS client, fixtures. No DOM.
packages/bridge/   Node WebSocket server → Art-Net / sACN / OSC / mock UDP. One frame in, one packet out, and it never leaves the rig lit when a page or the process goes.
packages/ui/       Vite frontend: CodeMirror editor, visualizer, sim panel, the tabbed side panel.
packages/desktop/  Electron app: the frontend and the bridge in one window.
```

---

## Code contributions

Open an issue before anything non-trivial. gobo has opinions about the timing
path especially, and it's cheaper to disagree in an issue than in a 600-line diff.

- One change per PR.
- No formatter or lint churn mixed with logic changes. The repo has no lint step and
  no shared config, so match the style of the file you're editing: 2-space indent,
  single quotes, semicolons, explicit return types on exported functions.
- TypeScript throughout. `npm run build` bundles with Vite and does not
  type-check the UI; run `npx tsc --noEmit -p packages/ui` for that.
  `npm run bridge:build` is plain `tsc`, so it does. Both clean, plus `npm test`,
  before you open the PR.
- If you change user-facing API surface (fixture methods, pattern chain methods,
  globals in the eval context), update `packages/ui/src/help-data.ts` in the same PR,
  since autocomplete and hover help both read from it, plus `docs.ts` where relevant.

---

## Testing hardware changes

Anything under `packages/bridge/src/`, `packages/core/src/websocket.ts`, or the send
throttle in the UI is the *wire path*: it can look correct in the visualizer and
still be wrong on the wire. The maintainer can't verify every interface and every
fixture, so say in the PR description what you tested against:

- Real hardware: name the node and protocol, e.g. "Enttec ODE Mk3, Art-Net
  unicast, 2 universes".
- No hardware: set `"mode": "mock"` in `packages/bridge/bridge.config.json` (or
  call `mock()` in the editor) and the bridge prints the non-zero channels about
  once a second, which confirms frames are produced and channels land where you
  expect. `npm run bridge:selftest` covers the other half: it emits a known ramp
  directly, so you can point a capture or a node at it without the browser in the
  picture.
- Packet layout changes: a Wireshark capture or the receiving node's own
  diagnostics, since only those show the bytes themselves.

---

## Commits

Imperative subject line, blank line, then a body explaining *why*; the diff already
says what. Area prefix when it helps scope the change:

```
Bridge: send one zero-frame when a universe goes dark

The send path skipped any universe whose entire buffer was zero, which
meant commenting out the last pattern on a fixture left the physical
rig stuck on its last value. …
```

Wrap the body around 72 columns. `git log` is the reference; match what's there.
