// LED wall · 432 pixels on three universes, patched by one loop. alt+1 to alt+5
// a loop writes the lines you would otherwise write by hand: change a number
// here and the wall and every look below follow
setBPM(124)

const PANELS = 3
const COLUMNS = 12
const ROWS = 12                                  // 12 x 12 pixels is 432 channels, and a universe has 512

const panels = []
for (let i = 0; i < PANELS; i++) {
  panels.push(rgbStrip(1, COLUMNS * ROWS, i, { columns: COLUMNS }))   // panel i on universe i
}
const wall = group(panels)

const hot = pick('hot', { start: magenta })      // click the swatch for another colour

wave: {
  wall.color([blue, violet, magenta])
  for (let i = 0; i < PANELS; i++) {             // each panel starts where the last one ended
    panels[i].eachXY(sine.slow(4).late(i * 4 / PANELS), 4 / PANELS, 1)
  }
}
rain: {
  wall.color(cyan)
  for (let i = 0; i < PANELS; i++) {             // 5 bars over 12 columns: neighbours never fall together
    panels[i].eachXY('1 - - - - - - -'.fadeOut(1.5).late(i / 4), 5, 1)
  }
}
scan: {
  wall.color(hot)
  for (let i = 0; i < PANELS; i++) {             // one line, over all three panels in a bar
    panels[i].eachXY('1 - - - - - - -'.fadeOut(1).late(i / PANELS), 1 / PANELS, 0)
  }
}
stripes: {
  wall.color(hot)
  for (let i = 0; i < PANELS; i++) {             // every other panel leans the other way
    panels[i].eachXY('1 0'.fast(3), i % 2 ? -1 : 1, 1)
  }
}
hits: {
  wall.color('<red white>')
  for (let i = 0; i < PANELS; i++) {             // three panels taking turns on a 3-3-2 rhythm
    panels[i].dim('<1 - ->*8'.late(i / 8).mul('1(3,8)').settle(0.5))
  }
}

cue(wave, rain, scan, stripes, hits)
all(mul(slider(0.7)))                            // walls are bright: start low
