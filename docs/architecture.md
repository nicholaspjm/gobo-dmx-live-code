# How gobo works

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

## Engine

- The clock lives in a Web Worker. Its code is part of the bundle ([clockWorker.ts](../packages/core/src/clockWorker.ts)), so a run fetches nothing. A `setInterval(16)` in it posts `"tick"` messages to the main thread. The browser's limit on a hidden page's timers does not apply to a worker's ([scheduler.ts](../packages/core/src/scheduler.ts)).
- The cycle position advances by `(bpm / 60) / 4` cycles per second (4 beats per cycle). A gap of up to 3 s between ticks counts in full, so the show is still on the beat after a dialog or a long GC pause. A longer one, such as the machine sleeping, counts as 100 ms, so the phase doesn't leap ([scheduler.ts](../packages/core/src/scheduler.ts)). An external clock provider (audio playhead) can override `cyclePos`; nothing installs one in this release.
- Pattern evaluation uses [@strudel/core](https://strudel.cc) as the pattern engine. `sine`, `saw`, mini-notation, `.slow / .fast / .add / .range / .early / .late` are Strudel patterns. Each tick, every registered channel calls `pattern.queryArc(cyclePos, cyclePos + ε)` to sample the value at that moment ([dmx.ts](../packages/core/src/dmx.ts)). The gobo-specific chain methods `.flash / .glow / .wave` are added by monkey-patching `Pattern.prototype`; user code can add its own with `register(name, change)`, as in `register('punch', range(-4, 1))` ([eval.ts](../packages/core/src/eval.ts)). If Strudel fails to load, evaluation is disabled and the status bar says why; reload the page to retry. There is no fallback waveform mode.
- Live eval is not sandboxed. User code runs via `new Function(...)` in strict mode with a curated globals object (DMX API, fixture API, Strudel waveforms, `Math`, `console`). Those names shadow the page's globals without removing them, and the code runs in the page's own realm. That keeps hot swaps fast and gives no protection against hostile code ([eval.ts](../packages/core/src/eval.ts), and [SECURITY.md](../SECURITY.md)).
- Universe state is a `Map<number, Uint8Array(512)>`, zeroed and rewritten every tick, so a scene swap is atomic at the tick boundary ([dmx.ts](../packages/core/src/dmx.ts)).

## Runtime behaviour

- Hidden tabs: the clock is in a worker, and the visualizer's rAF loop never drives DMX. Chrome on a Mac also lowers a hidden page's priority, which cut the output to about five frames a second, so while the tab is hidden and a scene is sending to lights the page holds a silent audio output open to keep its rate ([keep-pace.ts](../packages/ui/src/keep-pace.ts)).
- Hot swap: a run builds its scene to one side and swaps it in only once all of it has evaluated. A run that fails leaves the scene that was playing as it was, and one that succeeds reaches the wire whole on the next tick ([dmx.ts](../packages/core/src/dmx.ts)).
- Send rate: each frame is timed from when the previous one was due, not from the tick that sent it, so the average is the rate you picked even though the clock ticks every 16 ms (default 40 Hz; 25 / 30 / 40 / 44 in settings, since DMX itself carries about 44 frames a second). A slow render tick does not back up the send queue ([send-pacer.ts](../packages/core/src/send-pacer.ts), [settings.ts](../packages/ui/src/settings.ts)).
- Going dark: idle all-zero universes are skipped to save UDP bandwidth. When a universe goes from live to all-zero, the page sends one trailing zero-frame so downstream fixtures latch off; Art-Net and sACN receivers otherwise hold the last value indefinitely ([websocket.ts](../packages/core/src/websocket.ts)). Stop sends zeros to every universe the page has lit, each time it is pressed, except on the channels that aim a moving head, which keep their value so it does not swing round. The page tells the connector which those are, so a closed tab or a stopped connector leaves the heads alone too. The connector sends a dark frame three times over 120 ms, because UDP does not retransmit ([frames.ts](../packages/bridge/src/frames.ts)).
- Leaving nothing lit: when a page closes, crashes or drops off the network, the connector darkens the universes that page was lighting and no other page is. A page frozen by its scene is still connected, so its look is held until the page is closed. In the desktop app the stop keys close it ([frozen.ts](../packages/desktop/src/frozen.ts)). It does the same when it is stopped (ctrl+C, a closed terminal, logging out). Changing the output darkens the old target first. Ending the process from Task Manager or with `kill -9` gives it no chance to.
- Holding a look: when frames stop but the page is still connected, as with `freeze`, the connector sends the last one again about once a second on Art-Net and sACN, so a receiver does not take the source for lost. On sACN it does the same for a dark universe for half a minute.
- Changing output: a run that names a different output darkens the old one and stops feeding it. A run that names none keeps the output it had ([eval.ts](../packages/core/src/eval.ts)).
- Slow receivers: when a connector or a `td()` receiver stops reading, the page holds frames back and sends the newest one once it catches up. A blackout does not wait.
- Staying awake: while a scene runs the page asks the browser to keep the screen on ([wake-lock.ts](../packages/ui/src/wake-lock.ts)). A hidden tab cannot hold that lock, and closing the lid still sleeps a laptop.
- Per-tick errors: a broken pattern's error is caught, the clock keeps running, and that channel outputs zero until you fix it ([scheduler.ts](../packages/core/src/scheduler.ts)).
- Connector reconnect: two seconds after a close, doubling to a thirty-second ceiling, and back to two the moment a scene picks an output that needs it. Frames are dropped while disconnected, but a stop is kept and sent when the connection returns ([websocket.ts](../packages/core/src/websocket.ts)).
- Latency floor: one clock tick (~16 ms) + up to one send interval (25 ms at the default 40 Hz) + WS hop + UDP hop. The connector adds no buffering: each incoming WS message triggers an immediate UDP send, with no coalescing ([bridge/index.ts](../packages/bridge/src/index.ts)).
- Inline pattern widgets hook the same `onTick` the DMX loop uses rather than a separate rAF, so their visuals stay phase-locked with the lights ([inline-viz.ts](../packages/ui/src/inline-viz.ts)). The 512-bar visualizer runs its own rAF loop over a read-only snapshot with light exponential smoothing, so the on-screen strip never contends with the DMX path ([visualizer.ts](../packages/ui/src/visualizer.ts)).

## Output protocols

One WebSocket frame in, one UDP send out per universe. Wire cadence matches whatever the browser sends, apart from the repeats described above.

| Mode | Packet | Transport | Notes |
|------|--------|-----------|-------|
| Art-Net | 530-byte ArtDmx (`OpOutput 0x5000`) | UDP to the configured host, port 6454; unicast or a broadcast address, your choice | Full 512-channel payload each frame; sequence 0, so receivers do not reorder |
| sACN (E1.31) | 638-byte E1.31 packet | UDP multicast `239.255.<hi>.<lo>`, port 5568 | Random CID per connector process, source name `gobo`; a sequence counter per universe. Scene universe 0 goes out on the base universe, the first argument of `sacn()`; the others go out as numbered. Streams are ended with the terminated flag when the output changes or the connector stops |
| OSC | `/gobo/<uni>/<ch>` float | UDP unicast | Only channels that are non-zero, plus one zero per channel transitioning off. A blackout repeats those zeros twice |
| Mock | n/a | n/a | Logs the non-zero channels about once a second (every `mock.logIntervalFrames` frames) |

## Fixtures

A fixture profile is an ordered list of `{offset, name, type}` channel descriptors ([fixtures.ts](../packages/core/src/fixtures.ts)). `fixture(start, id)` returns an object where each channel name becomes a setter that writes to `start + offset` on the target universe. Generic helpers `.color(…) / .off() / .full()` walk the light-emitting channels of whatever fixture you gave them, so the same call works on `rgb`, `rgbw`, `dim-rgbw`, or a moving head ([fixtures.ts](../packages/core/src/fixtures.ts)). A channel counts as a colour when it is named `red`/`green`/`blue`/`white` in any case and with any trailing number, or spelled `r`/`g`/`b`/`w` and declared `type: 'color'`. `.color()` takes one colour, several, or an array of them: a run spreads across whatever pixels the fixture has, and a single-position fixture like a par says so rather than dropping the rest. Pixel strips (`rgbStrip`, `rgbwStrip`) lay out N × 3 or N × 4 contiguous channels and answer `.color(…)` and `.fill(…)` alike, plus `.pixel(i, …)`, `.pixelGrid([…])`, `.each(pattern)`, `.rainbowChase(…)`. Roll your own with `defineFixture(id, def)`.

`group(...)` puts fixtures, strips and a fixture's `.pixels` behind the same setters, so one line covers a mixed rig. A fixture counts as one element however many channels it has and a strip counts one per pixel, which is what `.each(pattern)` walks: `group(washA, washB, bar.pixels).each(sine.slow(4), 4)` runs the wave on every element a step later than the last, one phase ramp across the lot, in the order written. A role only some members have is applied to those; a role no member has throws rather than doing nothing.

Every channel write goes through one function ([dmx.ts](../packages/core/src/dmx.ts)), which is where the value contract lives. An omitted value means full, so `wash.red()` is red on. A quoted string is mini-notation, as in Strudel. Anything else that is not a finite number or a pattern is rejected with the channel named: a function that was never called, `null`, `NaN`. Storing them would read as 0 on every tick, and the scene would run green with the light off.

## Tech stack

- [TypeScript](https://www.typescriptlang.org/) + [Vite](https://vitejs.dev/)
- [@strudel/core](https://strudel.cc): cycle-based pattern engine
- [CodeMirror 6](https://codemirror.net/): code editor
- [ws](https://github.com/websockets/ws): WebSocket server in the connector (Node.js)
- ArtNet 4 / sACN E1.31: DMX protocol output
