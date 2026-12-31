# Contributed fixtures

One JSON file per fixture, bundled into the app beside the
[light library](library/README.md), which holds two thousand more from the Open
Fixture Library and QLC+. Look there first: a light that is in it does not need
a file here. Contributions are welcome: open a PR adding your
file here, and it goes through the automated validator and a human review.

## File format

```jsonc
{
  "goboFixture": 1,              // schema version; always 1 today
  "id": "your-fixture-id",       // unique id: a-z, 0-9 and -, not starting with -
  "def": {
    "name": "Human-readable name",
    "manufacturer": "Maker",
    "type": "generic",           // or dimmer / rgb / rgba / rgbw /
                                  //    moving-head / strobe
    "channelCount": 38,
    "channels": [
      { "offset": 0, "name": "dim",    "type": "intensity" },
      { "offset": 1, "name": "strobe", "type": "strobe"    },
      { "offset": 2, "name": "pixels",
        "type": "strip",
        "pixelCount": 8,
        "pixelLayout": "rgbw"     // or "rgb" or "mono"
      }
      // … one entry per DMX channel
    ]
  }
}
```

`lumenFixture`, the version field's name before the project was renamed, is
accepted as a deprecated alias, so fixture files exported by older builds
still import. Write `goboFixture` in anything new, and
don't set both.

Channel `type` is one of `intensity`, `color`, `position`, `strobe`,
`control`, `generic`, `strip`. The built-in ids (`dim`, `rgb`, `rgbw`,
`rgba`, `dim-rgb`, `dim-rgbw`, `moving-head-basic`, `moving-head-spot`,
`strobe`) can't be reused; the validator will reject a PR that tries.
Their pre-0.2 `generic-*` spellings (and `strobe-basic`) still resolve to the
built-ins, so the validator rejects those too. Pick a manufacturer-and-model
id.

Name the master dimmer `dim`. A `uv`, `amber` or `white` channel is read as
one more lamp whichever of `intensity` or `color` it is typed. A `position`
channel with a partner named after it, `pan` and `panFine`, is driven as one
16-bit value. A shutter or strobe channel that blocks the light at 0 takes
`"open"`, the DMX value (1-255) that lets it through: gobo sends it when the
light is up and the scene leaves the shutter alone. A head with `cyan`, `magenta` and `yellow` and no red, green or
blue is read as colour flags, where 0 is out of the beam.

Two channels cannot share an offset. A strip covers every channel of every
pixel, so an 8-pixel `rgbw` strip at offset 2 runs to offset 33 and the next
channel goes at 34 or later.

## Exporting from the app

Define it in the editor with `defineFixture('your-id', {…})`, run it, then
use the **fixtures** tab's *share* (opens a pre-filled PR) or *export*
(downloads `your-id.gobo-fixture.json`, which you rename to
`your-id.json`; the validator rejects any other filename). Full
contribution flow in [`../CONTRIBUTING.md`](../CONTRIBUTING.md).

## Limits

Enforced by the validator on every PR:

| Field | Limit |
|---|---|
| `id` | 1-64 chars, `[a-z0-9][a-z0-9-]*`, no collision with built-ins |
| `name` | 1-128 chars |
| `manufacturer` | 1-64 chars |
| `channelCount` | 1-512 |
| `channels` array | ≤ 128 entries |
| Channel `name` | 1-32 chars |
| Strip `pixelCount` | 1-512 |
| Total strip DMX channels | ≤ 512 |
| Channel `slots` | ≤ 256 per channel |
| Channel `open` | 1-255, not on a strip |

Unknown fields are rejected at every level, and string fields must be strings.
