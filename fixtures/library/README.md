# The light library

`lights.json` holds real lights by make and model: 2,271 of them in 7,592 modes,
from 210 makers. The fixtures tab searches it, and a scene patches one by its id:

```js
const spot = fixture(1, 'chauvet-intimidator-spot-375z-irc-15ch')
```

An id is the maker, the model and the number of channels, which is the mode set
on the light's own menu. A second mode with the same number of channels ends in
`-2`.

The definitions come from two open collections, converted to gobo's channel
names:

- [Open Fixture Library](https://github.com/OpenLightingProject/open-fixture-library),
  MIT, in `LICENSE-open-fixture-library.txt`
- [QLC+](https://github.com/mcallegari/qlcplus), Apache License 2.0, in
  `LICENSE-qlcplus.txt`

They were written by the people who own the lights and are checked for shape
here, not against the hardware. Try a light before a show.

## Updating it

The file is built and never edited by hand:

```bash
git clone --depth 1 https://github.com/OpenLightingProject/open-fixture-library ofl
git clone --depth 1 https://github.com/mcallegari/qlcplus qlcplus
npx tsx scripts/build-light-library.mjs ofl qlcplus
```

Scenes hold these ids, so the script stops when one would go away. A fix for one
light belongs in the collection it came from. A light that is in neither goes in
`fixtures/` as a file of its own.
