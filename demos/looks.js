// looks · name a block, then pick one with alt+1 or alt+2 while it runs
setBPM(120)
const par1 = fixture(1, 'dim-rgb')
const par2 = fixture(5, 'dim-rgb')
const par3 = fixture(9, 'dim-rgb')
const par4 = fixture(13, 'dim-rgb')
const pars = group(par1, par2, par3, par4)

verse: {
  pars.color(blue)
  pars.dim(sine.slow(4).range(0.2, 0.7).fan(0.4))
}
chorus: {
  pars.color('<red orange>')
  pars.each('1 - 1 -'.fadeOut(1))
}

cue(verse, chorus)
// cue(verse, chorus, '<verse chorus>')          // or let it change every bar
