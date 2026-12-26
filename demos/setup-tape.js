// LED tape · 150 pixels on one controller, such as WLED. alt+1 to alt+4
// in WLED's sync settings: Art-Net, start universe 0, Multi RGB, then restart it.
// Here, artnet() takes the controller's own address, as in artnet('192.168.1.50')
setBPM(122)

const tape = rgbStrip(1, 150)                    // one universe holds up to 170

drift: {
  tape.color([blue, violet, magenta, violet, blue])
  tape.each(sine.slow(8).range(0.1, 0.9), 16)    // two slow waves along it
}
comet: {
  tape.color(cyan)
  tape.each('1 - - - - - - -'.fadeOut(1))        // end to end, once a bar
}
sparkle: {
  tape.color('<amber white>')
  tape.dim('1*32'.across(rand).fadeOut(1.5))
}
beat: {
  tape.color([red, magenta])
  tape.dim('1 1 1 1'.settle(1))                  // all of it, on every beat
}

cue(drift, comet, sparkle, beat)

all(mul(slider(0.6)))                            // tape is bright from close up
