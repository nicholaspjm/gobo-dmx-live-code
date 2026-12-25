// a pixel grid · 12 across and 6 down, addressed by row and column
setBPM(120)
const grid = rgbStrip(1, 72, 0, { columns: 12 })

grid.color([blue, magenta])

grid.eachXY(sine.slow(2))                        // a sweep across
// grid.eachXY(sine.slow(2), 0, 1)               // and down
// grid.eachXY(sine.slow(2), 1, 1)               // corner to corner
// grid.eachXY('1 - - -'.fadeOut(2), 1, 0.5)     // hits instead of a wave
