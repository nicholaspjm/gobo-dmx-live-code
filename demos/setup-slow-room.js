// a slow room · for a gallery, a shop window or a dinner. No beat and no looks
// it wanders rather than repeats, so it can run all evening
setBPM(60)                                       // one bar is four seconds

const lamp1 = fixture(1, 'rgbw')
const lamp2 = fixture(5, 'rgbw')
const lamp3 = fixture(9, 'rgbw')
const lamp4 = fixture(13, 'rgbw')
const lamps = group(lamp1, lamp2, lamp3, lamp4)

const dusk = [orange, red, magenta, violet, blue]

lamps.each(perlin.slow(20).mul(4).palette(dusk), 40)   // each lamp drifts on its own
lamps.dim(perlin.slow(6).range(0.3, 0.8).fan(0.3))

all(mul(slider(0.7)))                            // brightness
