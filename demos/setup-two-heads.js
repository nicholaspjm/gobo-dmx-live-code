// two moving heads and four pars · a small mobile rig, four looks: alt+1 to alt+4
// pan and tilt go from 0 to 1, and 0.5 is the middle of the head's travel. If the
// heads point the wrong way, change the 0.5s and the ranges until they don't
setBPM(126)

const left = fixture(1, 'moving-head-wash-14ch')
const right = fixture(15, 'moving-head-wash-14ch')
const heads = group(left, right)

const par1 = fixture(29, 'par-rgbw-7ch')
const par2 = fixture(36, 'par-rgbw-7ch')
const par3 = fixture(43, 'par-rgbw-7ch')
const par4 = fixture(50, 'par-rgbw-7ch')
const pars = group(par1, par2, par3, par4)

warm: {
  pars.color([amber, red])
  pars.dim(sine.slow(4).range(0.3, 0.7).fan(0.3))
  heads.color(amber)
  heads.dim(0.5)
  heads.pan('0.5'.fan(0.2))                      // the two heads, a little apart
  heads.tilt(0.4)
}
sweep: {
  pars.color(blue)
  pars.each('1 - - -'.fadeOut(2))
  heads.color(cyan)
  heads.dim(1)
  heads.pan(sine.slow(4).range(0.35, 0.65).fan(0.3))
  heads.tilt(cosine.slow(8).range(0.3, 0.5))
}
cross: {
  pars.color('<magenta blue>')
  pars.dim('- 1 - 1'.settle(1))
  heads.color('<white magenta>')
  heads.dim('1 -'.fadeOut(1.5).jux(rev))         // one head, then the other
  heads.pan('<0.4 0.6 0.5 0.5>'.fan(0.25))       // a new position every bar
  heads.tilt('<0.35 0.45>')
}
drop: {
  pars.color('red blue')
  pars.dim('1 1 1 1'.settle(0.5))
  heads.color(white)
  heads.dim('1 - 1 -  1 - 1 1'.settle(0.4))
  heads.pan(sine.slow(2).range(0.4, 0.6))
  heads.tilt(saw.slow(4).range(0.6, 0.3))
}

cue(warm, sweep, cross, drop)

all(mul(slider(1)))                              // brightness, over every look
