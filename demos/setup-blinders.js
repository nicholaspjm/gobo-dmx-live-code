// a strobe and two blinders · this one flashes, so warn your audience first
// it starts gently. alt+1 to alt+4 go from a glow to the full strobe
setBPM(128)

const strb = fixture(1, 'strobe-4ch')            // brightness, rate, duration, effect
const blindL = fixture(5, 'dim')                 // a blinder on a dimmer is one channel
const blindR = fixture(6, 'dim')
const blinders = group(blindL, blindR)

glow: {
  blinders.dim(sine.slow(4).range(0.1, 0.35).fan(0.15))
}
push: {
  blinders.dim(saw.slow(8).range(0, 0.7))        // comes up over eight bars
  strb.dim('- - - 1'.settle(0.2))
}
hit: {
  blinders.dim('<1 - - ->'.fadeOut(3))           // the first bar of every four
  strb.dim('1 - - -  - - 1 -'.settle(0.2))
}
full: {
  blinders.dim('1 -'.fadeOut(1).jux(rev))
  strb.dim('<1 [- 1]>')
  strb.strobe(0.7)                               // how fast the strobe flashes itself
}

cue(glow, push, hit, full)

all(mul(slider(0.8)))                            // brightness, over every look
