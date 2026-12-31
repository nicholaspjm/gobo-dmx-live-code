# gobo → TouchDesigner

Drive TouchDesigner from gobo patterns. There are two ways in:

- **OSC**, through the connector. Every DMX channel arrives as a float in `[0, 1]`, one message
  per channel per frame. TouchDesigner can be on another computer. This is the first half of the
  page.
- **[Direct mode](#direct-mode)**, `td()`, from the browser with nothing to install.
  TouchDesigner has to be on the same computer.

## OSC route

```
browser (gobo)   ──ws://localhost:3001──▶  connector  ──UDP OSC──▶  TouchDesigner
```

OSC goes over UDP, which a web page is not allowed to send, so the connector has to be running.

## Setup

**1. Start a UDP sender on this computer.** Any of the routes in the
[README](../README.md#ways-to-run) does it: the desktop app, `npm start` from a checkout, or the
website with the connector running beside it (`npx gobo-connector@latest` is the quickest way to try it).

The connection light in gobo's top bar reads `connector ready` once it is up, or `no output chosen`
in the desktop app. Its outputs panel
says the same, and lists the networks this computer is on.

**2. Switch gobo to OSC.** Put this at the top of your scene and press `Ctrl+Enter`:

```js
osc('127.0.0.1', 9000)   // host = the machine running TouchDesigner
```

Host defaults to `127.0.0.1` and port to `9000`. If TD runs on another machine, pass its IP. The connector sends the UDP, so the address is relative to the machine the connector is on.

**3. Add an OSC In CHOP.** Create an `OSC In CHOP` and set its *Network Port* to the same port (`9000`). One channel appears per address that gobo has sent.

**4. Run a pattern.** Anything that writes a channel will show up:

```js
const wash = fixture(1, 'rgbw')
wash.red(sine.slow(4))
```

## Wire format

| | |
|---|---|
| Address | `/gobo/<universe>/<channel>`. Universe as written in your scene; channel 1-based (1-512) |
| Argument | one float, `value / 255`, so `0.0` to `1.0` |
| Transport | UDP unicast to the configured host/port |

Multiply by 255 in TD if you want the raw DMX byte back.

> **Renamed in 0.2.0.** The address prefix used to be `/lumen/`. A patch built against
> the old prefix will see its channels disappear from the `OSC In CHOP`; repoint any
> address-matching to `/gobo/…`.

## Notes

- Only active channels are sent. A channel is transmitted when it is non-zero, or when it was non-zero on the previous frame; that trailing frame is what pushes a channel back to `0.0`. Channels your scene never touches never appear in the CHOP at all, so an empty OSC In CHOP usually means nothing is being driven yet rather than a broken link.
- The universe number comes from your scene, not from the output call. `fixture()`, `rgbStrip()`, `rgbwStrip()`, `ch()` and `dim()` all default to universe `0`; `uni(n, ch, v)` writes whatever you ask for. That number lands in the OSC address.
- The connector logs its first OSC packet and every hundredth after that: `[bridge] OSC → 127.0.0.1:9000 uni0 (12 active ch, packet #100)`. If that line never appears, the browser is not reaching the connector. If it appears and TD stays empty, the problem is between the connector and TD (wrong host, wrong port, firewall).
- Firewall: sending to another machine needs an inbound UDP allow on that port on the TD host. Loopback (`127.0.0.1`) needs nothing.
- The send rate is capped by the `send rate` setting in gobo's settings: 25 / 30 / 40 / 44 Hz, default 40, since DMX itself carries about 44 frames a second. Drop it to 30 if you are pushing many channels over wireless.

## Art-Net instead of OSC

TouchDesigner's `DMX In CHOP` can take Art-Net directly, which keeps values as 0-255 integers, as a lighting network carries them:

```js
artnet('127.0.0.1')   // or the IP of the machine running TD
```

The connector sends one 530-byte ArtDmx packet per universe per frame on port 6454. Match the universe number in the DMX In CHOP to the universe your fixtures are on.

---

## Direct mode

`td()` opens a WebSocket from the browser straight to a TouchDesigner Web Server
DAT. The connector is not involved, so this works from https://gobolive.cc/ on
any machine that already has TouchDesigner open. TouchDesigner receives the
levels and puts Art-Net on the wire.

```js
td('localhost', 9980)
```

> **Constraint:** a page served over https may only open an insecure
> WebSocket to `localhost` or `127.0.0.1`. Browsers block every other host as
> mixed content. So TouchDesigner has to be on the same machine as the browser,
> or gobo has to be served over http. gobo says so if you name another host.

### TouchDesigner setup

It has to be the *Web Server* DAT. The WebSocket DAT is a client: it connects out
to a server, and a browser cannot connect to it.

**1. Script CHOP.** Create `universe0` (CHOP, Script). It comes with a callbacks
DAT; replace the text in it with:

```python
def onCook(scriptOp):
    # The number at the end of this operator's name is the gobo universe.
    levels = parent().fetch('gobo', {}).get(str(scriptOp.digits), [0] * 512)
    scriptOp.clear()
    for i, level in enumerate(levels):
        scriptOp.appendChan(f'c{i + 1}')[0] = level
    return
```

It gives 512 channels, `c1` to `c512`, each from 0 to 255. For a second universe,
copy the operator and call it `universe1`.

**2. Text DAT.** Create `code_text` (DAT, Text) and leave it empty. gobo sends the
running code to it, so you can put the code on screen. Skip this if you don't want it.

**3. Web Server DAT.** Create `webserver1` (DAT, Web Server), set *Port* to `9980`,
and replace the text in its callbacks DAT with:

```python
import json

def onWebSocketReceiveText(webServerDAT, client, data):
    message = json.loads(data)
    if message.get('type') == 'dmx':
        # A universe that is dark and unchanged is left out of a frame, so keep
        # what is already held for it.
        held = parent().fetch('gobo', {})
        held.update(message['universes'])
        parent().store('gobo', held)
        for universe in message['universes']:
            chop = op(f'universe{universe}')
            if chop:
                chop.cook(force=True)
    elif message.get('type') == 'code' and op('code_text'):
        op('code_text').text = message.get('text', '')
    return

def onHTTPRequest(webServerDAT, request, response):
    response['statusCode'] = 200
    response['statusReason'] = 'OK'
    response['data'] = 'gobo'
    return response

def onWebSocketOpen(webServerDAT, client, uri):
    return

def onWebSocketClose(webServerDAT, client):
    # The page has gone. Go dark, as the connector does.
    held = {u: [0] * 512 for u in parent().fetch('gobo', {})}
    parent().store('gobo', held)
    for universe in held:
        chop = op(f'universe{universe}')
        if chop:
            chop.cook(force=True)
    return
```

Turn *Active* on. Run a scene with `td()` in it, and `universe0` follows the lights.

**4. Art-Net out.** Connect `universe0` to a DMX Out CHOP. Set *Interface* to
`Art-Net`, *Format* to `Packet Per Sample`, *Network Address* to your node and
*Universe* to the one the node listens on. Use one DMX Out for each universe. This
step puts light on the rig.

### Choosing a mode

| | `td()` direct | `osc()` or `artnet()` via the connector |
|---|---|---|
| gobo process needed | none | the connector |
| Works from the hosted site | yes, with TD on the same machine | yes, with a local connector |
| Receiver | TouchDesigner only | TD, any OSC app, or Art-Net hardware |
| Values arrive as | 0 to 255 in a Script CHOP | OSC floats, or DMX on the wire |
