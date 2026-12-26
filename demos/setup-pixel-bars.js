// two pixel bars · eight pixels each, as one row of sixteen. alt+1 to alt+4
setBPM(124)

const bar1 = fixture(1, 'pixel-bar-rgb-8')       // 8 pixels of 3 channels is 24
const bar2 = fixture(25, 'pixel-bar-rgb-8')
const row = group(bar1.pixels, bar2.pixels)

const hot = pick('hot', { start: magenta })      // click the swatch for another colour

wave: {
  row.color([blue, cyan, blue])
  row.each(sine.slow(2).range(-0.6, 1), 2)       // below 0 is dark, which leaves gaps
}
hits: {
  row.color(hot)
  row.each('1 - - -'.fadeOut(1.5))
}
meet: {
  row.color([hot, orange, hot])
  row.dim(stack('1*8'.across(saw), '1*8'.across(isaw)).fadeOut(1))   // from both ends
}
blocks: {
  row.color('<[red blue] [blue red]>')
  bar1.pixels.dim('1 - 1 -'.settle(0.7))
  bar2.pixels.dim('- 1 - [1 1]'.settle(0.7))
}

cue(wave, hits, meet, blocks)

all(mul(slider(1)))                              // brightness, over every look
