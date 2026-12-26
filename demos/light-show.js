// a set that plays itself · four pars, two moving heads and a pixel strip
// ctrl+enter, then watch: eight bars of each look, round and round. To follow a
// track, set its tempo here, press tap on the beat (alt+t), and sync on the one (alt+s).
setBPM(124)

const par1 = fixture(1, 'dim-rgbw')
const par2 = fixture(6, 'dim-rgbw')
const par3 = fixture(11, 'dim-rgbw')
const par4 = fixture(16, 'dim-rgbw')
const pars = group(par1, par2, par3, par4)

const left = fixture(21, 'moving-head-basic')
const right = fixture(29, 'moving-head-basic')
const heads = group(left, right)

const strip = rgbStrip(41, 32)

const hot = pick('hot', { start: magenta })      // click the swatch to change it live
const dusk = [magenta, red, orange]

glow: {
  pars.color(dusk)
  pars.dim(sine.slow(4).range(0.3, 1).fan(0.5))
  strip.color(dusk)
  strip.each(sine.slow(4).range(0.05, 1), 16)
  heads.color(amber)
  heads.dim(0.6)
  heads.pan(sine.slow(8).range(0.35, 0.65).fan(0.3))
  heads.tilt(0.4)
}
walk: {
  pars.color('<cyan blue>')
  pars.each('1 - - -'.fadeOut(2))
  strip.chase([blue, cyan], { cycles: 2, width: 0.3 })
  heads.color(cyan)
  heads.dim('1 -'.fadeOut(1).jux(rev))
  heads.pan('<0.3 0.7>'.fan(0.2))
  heads.tilt(cosine.slow(4).range(0.3, 0.5))
}
lift: {
  pars.color('0 1 2 1'.palette([orange, amber, red]))
  pars.dim('1(5,8)'.fadeOut(0.5))
  strip.color(white)
  strip.each('1 - 1 -'.settle(1), 1)
  heads.color(white)
  heads.dim(saw.slow(8).range(0.2, 1))
  heads.pan(sine.slow(2).range(0.4, 0.6))
  heads.tilt(saw.slow(8).range(0.5, 0.2))
}
drop: {
  pars.color(hot)
  pars.dim('1 - 1 -  1 - 1 1'.settle(0.45))
  strip.color(hot)
  strip.each('1 - 1 -'.fadeOut(1), 4)
  heads.color('<white cyan>')
  heads.dim('- 1 - 1'.settle(0.5))
  heads.pan(saw.slow(2).fan(0.5))
  heads.tilt(sine.slow(1).range(0.25, 0.5))
}

cue(glow, walk, lift, drop, arrange([8, 'glow'], [8, 'walk'], [8, 'lift'], [8, 'drop']))
all(mul(slider(1)))                              // one fader over everything
