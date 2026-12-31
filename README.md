# gobo

[![Licence: AGPL v3](https://img.shields.io/badge/Licence-AGPL%20v3-blue.svg)](LICENSE)

gobo is an instrument for [live coding](https://en.wikipedia.org/wiki/Live_coding) light shows. You
write a few lines that say what the lights should do, press `Ctrl+Enter`, and they do it. Then you
change the lines while they run, and the lights change with them. It opens in a web browser, and it
speaks DMX, which is what stage lights listen to, over a USB box, Art-Net, sACN, OSC or
TouchDesigner.

The patterns run on the engine inside [Strudel](https://strudel.cc), which live-codes music in the
browser and descends from [TidalCycles](https://tidalcycles.org). If you have played with either of
those, you already know most of the words.

**[Open gobo](https://gobolive.cc/)**. There is nothing to install and no account to make, and it
draws the lights for you, so you can start without owning any.

![A scene running in gobo and edited live: the strip's amber chase is changed to cyan and re-run with ctrl+enter, and the drawn lights follow](docs/media/demo.gif)

### Documentation

This page explains what gobo is for, how to set it up, and what a first session is like. If you have
never written code for lights, [Your first ten minutes](docs/first-ten-minutes.md) takes the same
road more slowly. The [reference](https://gobolive.cc/docs/reference/) has every word gobo knows,
with an example for each, and [Questions](docs/faq.md) covers browsers, DMX boxes and what to ask a
venue about its lights. The rest is listed under [What next?](#what-next)

## Why try gobo?

> Want to see it first? Open the [showcase](https://gobolive.cc/#example=showcase) and press
> `Ctrl+Enter`. It is a whole set, written to be played along with a 124 BPM track. It also strobes,
> so please read the [warning about flashing](#flashing-lights) before you put it in front of people.

Most lighting software expects the show to be built beforehand: you program looks, store them as
cues, and play them back on the night. With gobo the show is a page of code, and you can write it in
front of the audience. That won't suit everyone. If you are lighting a play, or handing the show to
an operator, you will be happier with a desk. But if you live-code music and want lights that keep
up, or you look after a small rig, a party or an installation and would sooner type a rhythm than
draw one, gobo was made for you.

* Rhythms are written as text. `'1 - 1 -'` is on, off, on, off across one bar. All of Strudel's
  mini-notation works, so `'1(3,8)'` spreads three hits over eight steps, and `'<red blue>'` is a
  different colour every bar.

* You say what you want from a light, and gobo finds the channels. `wash.color(amber)` is the same
  line for a cheap RGB par and for a moving head with a dimmer and a white. More than two thousand
  lights are [in the library](fixtures/library/README.md) by make and model, and you can
  [describe your own](fixtures/README.md) if yours is missing.

* A pattern can travel across the lights as well as through time. `row.each('1 - - -'.fadeOut(2))`
  gives every light the same rhythm, each one a step behind the last, and that is a chase. The same
  line works along the pixels of a strip.

* Steps can take time to arrive and to leave. `.fadeOut(2)` gives each hit a tail two beats long,
  and `.settle(0.5)` turns it into a flash that is gone in half a beat.

* The lights keep going while you type. A new version takes over without losing its place in the
  bar, and if it has a mistake in it, the old one carries on and gobo tells you which line to look
  at.

* Anything in the code can go under your hand. `slider(0.5)` puts a handle right there in the line,
  and `midi()` waits for you to touch a fader, then fills in its number for you.

* It can follow the room. gobo locks to a MIDI clock from a DJ mixer, Ableton, a drum machine or a
  Strudel tab, or you can tap the tempo with `Alt+T` without leaving the code.

* Your screen can be one of the lights. With `screen(1, { background: true })` the page behind the
  code takes the colour, so a laptop on stage or a projector on the back wall joins the rig. It can
  be the whole rig, too.

* A scene is a page of plain text. You can keep it in git, or send somebody a link that has the
  entire scene inside it.

There is a [longer list](docs/features.md), if you like lists.

## Contents

* [Why try gobo?](#why-try-gobo)
* [Installation](#installation)
* [Status](#status)
* [Getting help](#getting-help)
* [A first session](#a-first-session)
* [Further experiments](#further-experiments)
* [Flashing lights](#flashing-lights)
* [Troubleshooting](#troubleshooting)
* [What next?](#what-next)
* [Working on gobo](#working-on-gobo)
* [Thanks](#thanks)
* [Code signing policy](#code-signing-policy)
* [Privacy](#privacy)
* [Licence](#licence)

## Installation

You may not need any. [The website](https://gobolive.cc/) has the whole editor and draws the lights,
and from Chrome or Edge it can drive a USB DMX box of the Enttec DMX USB Pro type. It can also talk
to TouchDesigner on the same computer. Once a browser has opened it, it opens again without the
internet.

Lights on a network are the exception. Art-Net, sACN and OSC leave your computer as UDP packets, and
no browser lets a web page send those, so something outside the browser has to. You have a choice of
three:

1. **The app**, for [Mac and Windows](https://gobolive.cc/download/). It is the same editor in a
   window of its own, and it sends straight out of the network port. Get this one unless you have a
   reason not to.

2. **The connector**, a small program with no window that runs beside the website and does the
   sending for it. It lets you stay in the browser, and it is the way to reach a network from Linux.
   With Node installed, you can try it without installing it:

   ```bash
   npx gobo-connector@latest
   ```

3. **A checkout of this repository**, which runs everything from your own computer and never needs
   the internet again after `npm install`.

[Ways to run gobo](docs/running.md) has the details of each, along with Homebrew, starting at login,
and playing from a phone or tablet.

> The Mac app is signed and checked by Apple. The Windows app and the connector are not signed yet,
> so your system will warn you the first time you open them.
> [Unsigned downloads](docs/running.md#unsigned-downloads) says what to press, and how to avoid the
> question by building them yourself.

## Status

gobo is in public beta. It works from one end to the other: you can patch a rig, play it and save
what you wrote. There are still rough edges, and finding them is a good part of what the beta is for.

What it still needs is time on real hardware. The tests check the Art-Net, sACN, OSC and USB output
byte by byte, and the light library comes from two large open collections, but that isn't the same as
a room full of lights. If you try gobo on yours, please
[say how it went](https://github.com/nicholaspjm/gobo-dmx-live-code/discussions), whether it worked
or not.

The drawn lights are simple. They show each light's colour and level, and where a moving head is
pointing, in a row under the code. That is enough to write a scene on a train, but there is no stage
and there are no beams. USB and MIDI
don't work in Safari, because Safari doesn't offer them to web pages, and Firefox has MIDI but no
USB. Until version 1.0 a word in the language may still change, and the [changelog](CHANGELOG.md)
says so when one does.

## Getting help

Questions, half-formed ideas and things you have made all belong in
[Discussions](https://github.com/nicholaspjm/gobo-dmx-live-code/discussions). If you play a show with
gobo, I would love to see it there.

If something is broken, please [report it](https://github.com/nicholaspjm/gobo-dmx-live-code/issues/new/choose).
The quickest way is the **report a problem** button on the log page inside gobo, which fills in your
versions for you.

## A first session

[Open gobo](https://gobolive.cc/) in another window and follow along. You will find a couple of lines
in the editor already. Press `Ctrl+Enter`, and a light appears under the code, drifting between red
and blue. Below it is a row of bars, one for each DMX channel, and the ones that are moving are the
numbers a real light would be listening to.

Now clear the editor and patch a light of your own:

```js
const wash = fixture(1, 'dim-rgb')
wash.color(amber)
wash.dim(1)
```

`'dim-rgb'` is a light with a dimmer and then red, green and blue, and `1` is the address it starts
at. Run it, and the light comes up amber, at full.

> If you happen to have a par on the end of a USB box, set to that address and in a mode with those
> four channels, add `usb()` at the top and it will come up amber as well. If you don't, the drawn
> light behaves the same way, and everything below works on it.

A light that is only on gets dull quickly, so change the last line to a rhythm:

```js
wash.dim('1 - 1 -')
```

The text in quotes is one bar, shared out evenly. A `1` is on and a `-` is off, so this is a beat on,
a beat off, and round again. It cuts off rather sharply. Give each hit a tail:

```js
wash.dim('1 - 1 -'.fadeOut(1))
```

Or forget about hits altogether, and let the light swell and sink over four bars:

```js
wash.dim(sine.slow(4))
```

One light can only do so much. Here are four of them, so clear the editor again and put this in:

```js scene
const a = fixture(1, 'dim-rgb')
const b = fixture(5, 'dim-rgb')
const c = fixture(9, 'dim-rgb')
const d = fixture(13, 'dim-rgb')
const row = group(a, b, c, d)

row.color([blue, cyan])
row.each('1 - - -'.fadeOut(2))
```

Each light uses four channels, which is why the addresses go up in fours. `row.color` spreads the two
colours along the row, and `row.each` passes the rhythm down it a step at a time, so the light runs
from left to right.

While it is running, change `cyan` to `red` and press `Ctrl+Enter`. The chase doesn't go back to the
beginning. It carries on from wherever it was, in the new colour. Playing gobo is mostly a matter of
doing that over and over, with a bigger change when the music has one.

To match a track, set the tempo in the code with `setBPM(124)`, or press `Alt+T` along with the beat a
few times and then `Alt+S` on the first beat of a bar.

If it is all too bright for the room you are in, add this at the bottom:

```js
all(mul(slider(0.8)))
```

That is a grand master. Drag the handle that appears in the line, and everything dims together,
whatever the rest of the scene is doing.

When you have had enough, `Ctrl+.` turns the lights off.

## Further experiments

You don't need lights at all for this one. The page behind the code is the light, and `Alt+M` tucks
away everything but the code:

```js scene
const page = screen(1, { background: true })
page.color('<magenta blue>')
page.each('1 - - -'.fadeOut(4))
```

Moving heads take patterns for where they point, just as they do for how bright they are. This is a
pair of them, opened out into a fan that sweeps slowly from side to side:

```js scene
const left = fixture(1, 'moving-head-basic')
const right = fixture(9, 'moving-head-basic')
const heads = group(left, right)

heads.color(cyan)
heads.dim(1)
heads.pan(sine.slow(8).range(0.3, 0.7).fan(0.4))
heads.tilt(cosine.slow(4).range(0.3, 0.6))
```

And if you would like something ready for the chorus, give each look a name and switch between them
with `Alt+1` and `Alt+2`. You can rewrite one while the other is playing:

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

There are more than twenty scenes behind the ☰ button, on the **scenes** tab. Some are starting points for
common rigs, some show a single idea, and a few are long enough to play as a set.

## Flashing lights

> Some of the bundled scenes strobe, and it is easy to write one that does. Fast flashing can trigger
> seizures in people with photosensitive epilepsy. Warn your audience before you use it, and keep it
> short.

## Troubleshooting

When the lights aren't doing what the code says, look at the drawn ones first. If those are dark too,
the trouble is in the scene, and an error at the bottom of the window will name the line. If they
look right, the trouble is somewhere between gobo and the light. Click the connection light at the
top of the page, which says what gobo is sending to and which networks your computer is on.

After that, the usual suspects are the address set on the light, the DMX mode it is in, and a shutter
channel that keeps it dark. [Troubleshooting](docs/troubleshooting.md) goes through the symptoms one
by one.

## What next?

If you are here to play lights, these are the pages to have open:

* [Your first ten minutes](docs/first-ten-minutes.md), for the slow road
* [Every word gobo knows](https://gobolive.cc/docs/reference/)
* [Questions](docs/faq.md)
* [Ways to run gobo](docs/running.md), and how to choose an output
* [Scenes, files and links](docs/scenes.md), with all the keyboard shortcuts
* [TouchDesigner](docs/touchdesigner.md)

Everything beyond this point is for people who want to work on gobo itself, or who like to know what
they are running.

## Working on gobo

```bash
git clone https://github.com/nicholaspjm/gobo-dmx-live-code.git
cd gobo-dmx-live-code
npm install
npm start
```

That serves gobo at http://localhost:3001 and opens it. While you are changing things, `npm run dev`
reloads as you save.

There are four packages. `core` is the engine: the clock, the patterns and the DMX buffers. `ui` is
the page you type into. `bridge` is the connector, and `desktop` wraps the lot into an app.
[How gobo works](docs/architecture.md) follows one tick of the clock from the pattern to the cable,
and explains what happens to the lights when something goes wrong on the way.

[CONTRIBUTING.md](CONTRIBUTING.md) covers setting up, adding a light, and what makes a pull request
easy to accept. A light you own and can test is one of the most useful things you could send.
[SECURITY.md](SECURITY.md) explains what a shared scene is able to do on your computer, and the
[changelog](CHANGELOG.md) has everything that changed and when.

## Thanks

gobo stands on [Strudel](https://strudel.cc) and on [TidalCycles](https://tidalcycles.org) before it.
Most of its lights come from the
[Open Fixture Library](https://github.com/OpenLightingProject/open-fixture-library) and
[QLC+](https://github.com/mcallegari/qlcplus), and from the people who typed in all those channels.

If you would rather write Clojure, look at [Afterglow](https://github.com/Deep-Symmetry/afterglow),
which has been a live-coding environment for light shows since 2015. It knows where in the room each
light hangs and can aim a moving head at a point in space, which gobo can't do.

## Code signing policy

What is signed, by whom, and who approves a release: [code signing policy](docs/code-signing.md).

## Privacy

The website sends anonymous counts of what gets used, with no cookie and no ID. The app sends
nothing unless you turn it on, and the connector and a copy you run yourself never do. Nobody in the
EU, the EEA or the UK is counted. Your code is never sent. The [privacy policy](docs/privacy.md)
lists every field and how to turn it off.

## Licence

gobo is free software under the [AGPL](LICENSE), version 3 or later. You can use it, study it, change
it and share it, and a changed version has to stay under the same terms. That includes running it as
a service: if you host a modified gobo, you publish your changes. Nobody can release a closed-source
version of it.

The licence is partly a choice and partly required, because the Strudel engine inside gobo is AGPL
too. The app lists every package it ships, with its licence, under **about** in the docs panel.

The connector, under [`packages/bridge`](packages/bridge), is MIT. It contains no AGPL code and
depends only on `ws`, so other lighting projects can reuse it freely.

There is no contributor licence agreement and there will not be one. Contributors keep their own
copyright. See [GOVERNANCE.md](GOVERNANCE.md).
