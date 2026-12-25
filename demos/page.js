// no lights needed · the page behind this code is the light
// alt+m hides everything else, so a laptop or a projector fills the room
setBPM(120)
const page = screen(1, { background: true })

page.color('<magenta blue>')

page.each('1 - - -'.fadeOut(4))
// page.each(sine.slow(4))                       // breathe
// page.each('1 - 1 -  - 1 - -'.fadeOut(1))
