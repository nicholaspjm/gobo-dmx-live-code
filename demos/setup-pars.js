// a row of pars · six RGBW pars and four looks: alt+1 to alt+4
// these use 7 channels each, so the addresses go up in sevens. Lights that use 4
// go 1, 5, 9 and so on. The number is on the light's own menu, or in its manual
setBPM(124)

const par1 = fixture(1, 'par-rgbw-7ch')
const par2 = fixture(8, 'par-rgbw-7ch')
const par3 = fixture(15, 'par-rgbw-7ch')
const par4 = fixture(22, 'par-rgbw-7ch')
const par5 = fixture(29, 'par-rgbw-7ch')
const par6 = fixture(36, 'par-rgbw-7ch')
const pars = group(par1, par2, par3, par4, par5, par6)   // in order, left to right

const sunset = [magenta, red, orange, amber]

wash: {
  pars.color(sunset)                             // spread along the row
  pars.dim(sine.slow(4).range(0.25, 0.9).fan(0.6))
}
walk: {
  pars.color('<cyan blue>')
  pars.each('1 - - - - -'.fadeOut(2.5))          // six steps, one for each light
}
answer: {
  pars.color([blue, magenta])
  pars.dim('1 - 1 [- 1]'.settle(0.8).jux(rev))   // the two halves take turns
}
sparkle: {
  pars.color('0 1 2 3'.palette(sunset))
  pars.dim('1*8'.across(rand).fadeOut(1))        // each hit lands on another light
}

cue(wash, walk, answer, sparkle)

all(mul(slider(1)))                              // brightness, over every look
