// one light · a single LED par and four looks: alt+1 to alt+4
// your light: look it up on the fixtures tab and put its name in below
setBPM(120)                                      // or press tap in time with the music

const par = fixture(1, 'par-rgbw-7ch')           // 1 is the address set on the light

glow: {
  par.color('<amber orange red orange>'.slow(2))
  par.dim(sine.slow(4).range(0.35, 0.8))
}
beat: {
  par.color('<red magenta blue cyan>')           // another colour every bar
  par.dim('1 1 1 1'.settle(0.8))
}
bounce: {
  par.color('red@3 blue@3 amber@2')              // @3 is three steps long
  par.dim('1 - - 1  - - 1 -'.fadeOut(0.75))
}
drift: {
  par.color(sine.slow(16).mul(3).palette([blue, cyan, magenta, violet]))
  par.dim(perlin.slow(2).range(0.3, 0.9))
}

cue(glow, beat, bounce, drift)

all(mul(slider(1)))                              // brightness, over every look
