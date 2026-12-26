// a band on a small stage · steady light on faces, colour behind
// a look for each part of a song: alt+1 to alt+5
setBPM(96)

const frontL = fixture(1, 'par-rgbw-7ch')        // these two point at the band
const frontR = fixture(8, 'par-rgbw-7ch')
const front = group(frontL, frontR)

const back1 = fixture(15, 'par-rgbw-7ch')        // these four are behind it
const back2 = fixture(22, 'par-rgbw-7ch')
const back3 = fixture(29, 'par-rgbw-7ch')
const back4 = fixture(36, 'par-rgbw-7ch')
const back = group(back1, back2, back3, back4)

front.temp(3200)                                 // warm white, whatever the look

between: {
  front.dim(0.25)
  back.color(blue)
  back.dim(0.3)
}
verse: {
  front.dim(0.6)
  back.color([blue, violet])
  back.dim(sine.slow(8).range(0.3, 0.6).fan(0.3))
}
chorus: {
  front.dim(0.85)
  back.color('<[amber red] [red amber]>')
  back.dim('1 1 1 1'.settle(1, 0.4))             // a push on each beat, never dark
}
solo: {
  frontL.dim(0.15)
  frontR.dim(1)                                  // swap the two for the other side
  back.color(magenta)
  back.each(sine.slow(4).range(0.1, 0.8), 4)
}
last: {
  front.dim(1)
  back.color(white)
  back.dim('1 - - -'.fadeOut(3))
}

cue(between, verse, chorus, solo, last)

all(mul(slider(1)))                              // brightness, over every look
