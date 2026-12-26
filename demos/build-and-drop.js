// build and drop · sixteen bars that run themselves, on 22 lights
// ctrl+enter, then sync (alt+s) on the first beat of a phrase. Seven bars of
// build, one bar of almost nothing, eight bars of drop, and round again
// this scene strobes: warn your audience
setBPM(128)

// three loops patch the rig: how many, and how far apart their addresses are
const pars = [], heads = [], strobes = []
for (let i = 0; i < 12; i++) pars.push(fixture(1 + i * 7, 'par-rgbw-7ch'))
for (let i = 0; i < 6; i++) heads.push(fixture(101 + i * 14, 'moving-head-wash-14ch'))
for (let i = 0; i < 4; i++) strobes.push(fixture(201 + i * 4, 'strobe-4ch'))

const row = group(pars)
const beams = group(heads)
const bank = group(strobes)

build: {
  row.color('<red red red red orange orange amber white>')
  row.dim('1*4'.fast('<1 1 1 1 2 2 4 4>').clip(0.5).mul(saw.slow(8).range(0.4, 1)))   // doubles twice
  beams.color(white)
  beams.dim(saw.slow(8).range(0, 0.7))           // up over the whole build
  beams.pan('0.5'.fan(0.3))
  beams.tilt(saw.slow(8).range(0.7, 0.25))       // from the floor to the ceiling
  bank.dim('<- - - - - - 1*8 ->'.clip(0.5))     // only in the last bar of it
}
gap: {
  beams.color(blue)
  beams.dim(saw.range(0.15, 0))                  // the room goes dark and waits
  beams.pan(0.5)
  beams.tilt(0.25)
}
drop: {
  const turn = '<cyan cyan magenta magenta>'     // a new colour every two bars
  row.color(turn)
  row.each('1 - - -'.fadeOut(1.5), 2)            // two chases, half a row apart
  beams.color(turn)
  beams.dim('1 - 1 1  - 1 1 -'.settle(0.6).jux(rev))
  beams.pan('{0.3 0.5 0.7}%4'.fan(0.3))          // three places over four beats: it comes round every three bars
  beams.tilt(sine.range(0.25, 0.5).fan(0.5))
  bank.each('1 - - -'.settle(0.2).every(4, fast(4)))
}

cue(build, gap, drop, '<build@7 gap drop@8>')
all(mul(slider(1)))                              // one fader over everything
