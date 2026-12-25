// fades and tails · what happens after each step, measured in beats
setBPM(120)
const wash = fixture(1, 'dim-rgb')
wash.color(magenta)

wash.dim('1 - - -'.fadeOut(3))
// wash.dim('1 - - -'.fadeIn(1))                 // swells up into the step
// wash.dim('1 1 1 1'.settle(0.5))               // a flash on every beat
// wash.dim('1 0.5 0.25 -'.fadeOut(1))           // each softer than the last
// wash.dim(sine.slow(2).range(0.1, 1))          // no steps at all: a slow breath
