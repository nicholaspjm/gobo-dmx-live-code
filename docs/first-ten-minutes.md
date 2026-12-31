# Your first ten minutes

gobo plays lights from code. You write a line, press a key, and the light changes. Change the line, press it again, and it changes without stopping. If you have used [Strudel](https://strudel.cc) for music, this is the same idea and mostly the same words.

You don't need any lights for this page. gobo draws the ones you ask for under the code. Everything here works the same on real ones.

## 1. Turn a light on

Open [gobo](https://gobolive.cc/), clear what is in the editor, and type this:

```js scene
const wash = fixture(1, 'dim-rgb')
wash.color(amber)
wash.dim(1)
```

Press `Ctrl+Enter`. An amber light comes up at the bottom of the page.

The first line says what the light is: a dimmer with red, green and blue, at address 1. `wash` is only a name, so call it what you like. The other two say what it does: amber, at full. They fit on one line too: `wash.color(amber).dim(1)`.

`Ctrl+.` stops everything.

## 2. Give it a rhythm

Change the last line and press `Ctrl+Enter` again.

```js scene
const wash = fixture(1, 'dim-rgb')
wash.color(amber)
wash.dim('1 - 1 -')
```

The text in quotes is one bar, split evenly between the things in it. `1` is on, `-` is off, and a `1` stays on for the whole of its share, so `'1 1 1 1'` is a steady light. Four things in a bar of four beats is one per beat, so this is on, off, on, off.

Try each of these in its place:

- `'1 - - [1 - 1 -]'` puts two hits in the space of the last one
- `'[1 -]*8'` flashes eight times in the bar
- `'1(3,8)'` spreads three hits over eight steps
- `'<1 0.3> - 1 -'` takes the next number in the `< >` each bar

> **Fast flashing can trigger seizures.** `'[1 -]*8'` is four flashes a second at 120 BPM. Warn people before you send that to real lights, and keep it short.

## 3. Make it move smoothly

A rhythm switches. A wave glides.

```js scene
const wash = fixture(1, 'dim-rgb')
wash.color(amber)
wash.dim(sine.slow(2))
```

`sine` goes up and down once a bar, and `.slow(2)` makes that two bars. `saw`, `square` and `perlin` are other shapes to try.

Or keep the rhythm and let each hit die away. The number is how many beats that takes:

```js scene
const wash = fixture(1, 'dim-rgb')
wash.color(amber)
wash.dim('1 1 1 1'.settle(1))
```

## 4. Run a row of them

Each `dim-rgb` takes four addresses, so the next one starts at 5.

```js scene
const a = fixture(1, 'dim-rgb')
const b = fixture(5, 'dim-rgb')
const c = fixture(9, 'dim-rgb')
const d = fixture(13, 'dim-rgb')
const row = group(a, b, c, d)

row.color([blue, cyan])
row.each('1 - - -'.fadeOut(2))
```

`row.color` spreads the two colours along the row. `row.each` gives every light the same rhythm, each a step behind the last, which makes it a chase.

Change `cyan` to `red` while it is running. The chase carries on from where it was. That is most of what live coding is.

## 5. Set the tempo

```js
setcpm(32)
```

That is 32 bars a minute, which is 128 BPM. Without the line it is 120. You can also click the number at the top of the page and type one, or press `tap` in time with the music. `Alt+T` taps from inside the code, and `Alt+S` puts the bar back to one. A tempo you tap stays until you change the number in the code. If there is a DJ mixer or Ableton in the room, gobo can [follow its clock](faq.md#can-it-follow-the-music).

## 6. Put something under your hand

```js scene
const wash = fixture(1, 'dim-rgb')
wash.color(slider(0.5), 0, slider(0.5))
wash.dim('1 1 1 1'.settle(1).mul(slider(0.8)))
```

Each `slider` gets a handle in the code. Drag one and the light follows straight away. Let go and the number in the code changes to match, so the scene remembers.

## 7. Switch between two looks

```js scene
const a = fixture(1, 'dim-rgb')
const b = fixture(5, 'dim-rgb')
const row = group(a, b)

verse: {
  row.color(blue)
  row.dim(sine.slow(4).range(0.1, 0.5))
}

chorus: {
  row.color([red, amber])
  row.each('1 -'.fadeOut(1))
}

cue(verse, chorus)
```

A name with a block after it is a look. `cue` puts a button for each under the editor, and `Alt+1` and `Alt+2` pick them. You can rewrite the chorus while the verse is playing.

## 8. Plug in real lights

Click the connection light, top right. It opens the list of things gobo can send to:

| You have | Use | Needs |
|---|---|---|
| A USB box, the Enttec DMX USB Pro type | `usb()` | Chrome or Edge |
| TouchDesigner on this computer | `td()` | nothing else |
| An Art-Net or sACN node on the network | `artnet()` or `sacn()` | [the app](download.md), for Mac and Windows |

Add the line to the top of the scene and run it. Then make the number in `fixture(1, …)` match the address on the back of the light. The word after it has to match the light too: the fixtures page behind the ☰ button lists the ones gobo knows, and lets you add your own.

Once the addresses are right, copy them into **my rig** on that same page. Every scene can then use those lights without patching them again.

## Where to go next

- The **scenes** tab behind the ☰ button has starter scenes for common rigs, two advanced ones, short scenes with one idea each, and a full set.
- [Every word gobo knows](https://gobolive.cc/docs/reference/)
- [Questions](faq.md), including what to ask a venue about its lights
