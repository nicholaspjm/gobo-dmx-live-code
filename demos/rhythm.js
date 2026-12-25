// a rhythm in quotes · one string is one bar, split evenly between its steps
// - is a rest. Swap a commented line in for the one above it and run again.
setBPM(120)
const wash = fixture(1, 'dim-rgb')
wash.color(amber)

wash.dim('1 - 1 -')
// wash.dim('1 - - 1  - - 1 -')         // eight steps
// wash.dim('1 [1 -] 1 -')              // brackets split one step in two
// wash.dim('1 - <0.3 1> -')            // <> takes the next one each bar
// wash.dim('1(3,8)')                   // three hits spread over eight steps
// wash.dim('1*4'.clip(0.5))            // four hits, each lit for half its step
