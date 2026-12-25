// colours in time · colour names go in quotes too
setBPM(120)
const wash = fixture(1, 'rgb')

wash.color('red blue')
// wash.color('<red amber magenta blue>')        // one a bar
// wash.color('red - - blue  - - magenta -')     // a rhythm of colours
// wash.color(sine.slow(4), 0, cosine.slow(4))   // red, green and blue as three waves

const warm = [red, orange, amber]
const second = fixture(4, 'rgb')
second.color('0 1 2 1'.palette(warm))
// second.color(sine.slow(4).mul(2).palette(warm))   // glide through the palette
