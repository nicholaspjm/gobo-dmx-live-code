# Backlog

Known gaps and closed decisions, so neither is rediscovered. Anything larger
belongs in [Issues](https://github.com/nicholaspjm/gobo-dmx-live-code/issues).

## Open

- **Minimal view is off again after a reload.** Persisting it needs a key in
  `Settings` and `DEFAULTS`.
- **Fixture tier labels are declared twice**, in `packages/ui/src/library.ts`
  and `packages/ui/src/docs.ts`. They agree today; export one and import it.
- **`trail` on `.chase()`** was tried and reverted.
- **`.fill()` returns nothing** while `.viz()` returns the light, so setters do
  not chain.
- **No eyedropper on the colour wheel.** It needs the EyeDropper API, which only
  Chromium has.
- **Method coverage.** The Pattern prototype has about 950 methods, of which
  some 60 matter for light. Nothing checks that those 60 are documented.

## Decided

- **`const warm = pick('warm')` says the name twice**, and stays that way. The
  string keys the stored colour, so a colour chosen during a show survives an
  edit. Keying by position in the source breaks when lines move, and the
  variable's name is not visible to the scene.
