// a chase · one pattern, and every light runs it a step behind the last
setBPM(120)
const par1 = fixture(1, 'dim-rgb')
const par2 = fixture(5, 'dim-rgb')
const par3 = fixture(9, 'dim-rgb')
const par4 = fixture(13, 'dim-rgb')
const pars = group(par1, par2, par3, par4)

pars.color([blue, cyan])                         // the colours spread along the row

pars.each('1 - - -'.fadeOut(2))
// pars.each(sine.slow(2), 4)                    // a smooth wave
// pars.dim('1*8'.across(saw))                   // one light walks the row
// pars.dim('1*8'.across(rand).fadeOut(1))       // sparkle
// pars.dim('1 - 1 -'.jux(rev).fadeOut(0.5))     // the two halves answer each other
