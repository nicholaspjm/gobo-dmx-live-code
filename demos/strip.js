// a pixel strip · colour first, then a pattern for the level
setBPM(120)
const strip = rgbStrip(1, 24)

strip.color([magenta, orange, amber])            // a gradient from end to end

strip.each('1 - - -'.fadeOut(3), 2)
// strip.each(sine.slow(4), 4)                   // one wave, as long as the strip
// strip.each('1(3,8)'.fadeOut(0.5), 0)          // 0: every pixel together

const second = rgbStrip(73, 24)
second.chase([blue, cyan])                       // colour and movement in one call
// second.chase(red, { cycles: 1, width: 0.2 })  // a narrow band, once a bar
// second.rainbowChase()
