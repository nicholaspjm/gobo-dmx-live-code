// moving heads · pan and tilt take patterns like any level
setBPM(120)
const head1 = fixture(1, 'moving-head-basic')
const head2 = fixture(9, 'moving-head-basic')
const head3 = fixture(17, 'moving-head-basic')
const head4 = fixture(25, 'moving-head-basic')
const heads = group(head1, head2, head3, head4)

heads.dim(1)
heads.color(cyan)

heads.pan(sine.slow(8).range(0.3, 0.7).fan(0.4))   // a fan that sweeps
// heads.pan('0.5'.fan(0.6))                       // the fan held still
// heads.pan('<0.3 0.7>')                          // a new position every bar

heads.tilt(cosine.slow(4).range(0.3, 0.6))
// heads.tilt(sine.slow(2).range(0.3, 0.6).fan(0.2))
