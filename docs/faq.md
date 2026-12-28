# Questions

## What is it for?

Playing lights live, by writing and changing code while they run. It suits small shows, parties, installations and anybody who live codes music and wants the lights to keep up. It is not a lighting desk. The code is the whole of it.

## Do I need lights?

No. gobo draws the lights you patch and shows every channel. A scene made that way runs on real ones when you add a line for the output.

## What can it send to?

- **A USB DMX box** of the Enttec DMX USB Pro type, straight from the page in Chrome or Edge.
- **TouchDesigner**, straight from the page, when it runs on the same computer.
- **Art-Net, sACN and OSC**, from [the app](download.md) for Mac and Windows. A web page is not allowed to send those itself. You can also stay in the browser and add the connector, a small program that does the sending.

The cheapest USB cables, the ones sold as "open DMX", don't work. They leave the timing of every frame to the computer, and gobo has no way to do that from a page.

## Which browser?

Chrome or Edge for everything. Firefox runs the editor, the drawn lights and MIDI, but it can't open a USB box. Safari can do neither MIDI nor USB. The scene runs in the page, so keep its tab open during a show. It can be behind other windows.

## My light isn't in the list. What do I do?

The list has more than two thousand lights by make and model, so search the fixtures page for what is printed on yours first. If it isn't there:

- The maker or [gdtf-share.com](https://gdtf-share.com) may have a GDTF file for it. Drop that on the page. QLC+ and Open Fixture Library files work too.
- A light with a plain `dim`, `red`, `green`, `blue` layout already works as `'dim-rgb'`.
- With the channel list from the manual, you can describe it in a few lines with `defineFixture()`. The fixtures page has one to copy for any light in the list.

## Nothing lights up. Where do I start?

1. Is the light on in the page? If not, it is the scene. An error names its line at the bottom of the window.
2. Does the connection light at the top say it is sending? If not, click it.
3. Does the address in the scene match the one on the light, and is the light in the DMX mode with that many channels?
4. Does the light have a shutter or a strobe channel that keeps it dark at 0? gobo opens the ones it knows about. For the rest, set that channel in the scene. The manual says which value is open.
5. For Art-Net, is the light's node on the same network as this computer? The outputs page lists the networks you are on and writes the line that reaches each one. **find art-net nodes** there shows which nodes answer.

## What do I need for a first real light?

One LED par, one USB DMX box of the Enttec DMX USB Pro type, and one DMX cable. Set the light to address 1 on its own menu, check how many channels its mode uses, and pick that mode on the fixtures page.

## What do I ask a venue?

- The make and model of each light, and the DMX mode, address and universe each one is set to.
- How you can send to them: an Art-Net or sACN node on their network, and its address, or a DMX cable you can plug your own box into.
- What happens to their desk while you play. Two things sending to the same lights fight, so either the desk stops or the node merges the two.

Take a network cable, and an adapter if your laptop has no port for one. DMX plugs come with three pins or five, so ask which.

## What do the words mean?

- **DMX** is the signal stage lights listen to. One cable goes from light to light and carries 512 numbers.
- A **channel** is one of those numbers, from 0 to 255. A light uses a few in a row: one for red, one for green, and so on.
- The **address** is the first channel a light uses. It is set on the light, often shown as `d001`, and it is the number in `fixture(1, …)`.
- The **mode** is how many channels the light uses. Most lights have a few modes, and the scene has to use the one that is set.
- A **universe** is one set of 512 channels. gobo counts them from 0, as Art-Net does. Some boxes count from 1.
- A **node** is a box that takes Art-Net or sACN from the network and puts DMX on a cable.
- To **patch** a light is to say which one is at which address. In gobo that is a `fixture(…)` line.

## What happens to the lights if something crashes?

On Art-Net, sACN and OSC, the app or the connector darkens the lights when the page closes or crashes. A USB box is driven by the page itself, so after a crash it can keep the last look. Open gobo again: it darkens the box as it connects.

If a scene freezes the page, press `ctrl+.` in the app. gobo ends the scene, the lights go dark and the editor restarts. In a browser, close the tab.

If the whole computer goes down, a node or a USB box keeps the last look or goes dark, depending on how it is set. The scene is saved as you type, so open gobo again and run it.

## Can I play it from a MIDI controller?

Yes, with faders, knobs and pads. Write `wash.dim(midi())`, leave the cursor between the brackets and move a fader, and its number fills itself in. `pad(36)` lights something while a pad is held, and `cue(verse, chorus, pads(36, 37))` switches looks. The browser asks once whether gobo may use MIDI. It works in Chrome, Edge, Firefox and the app.

## Can it follow the music?

It can follow a MIDI clock, which a DJ mixer, Ableton, most drum machines and Strudel can send. Click the connection light, go to **inputs**, turn on MIDI and choose **follow the clock**. If the bar starts in the wrong place, press `sync` at the top on the one.

Without a clock, press `tap` in time, or `Alt+T` without leaving the code. A tapped tempo stays until the number in the code changes. `Alt+S` puts the bar back to one. gobo does not listen to sound.

## Where do my scenes go?

They stay in your browser. There are no accounts and your scenes are never uploaded. The one you are writing is saved as you type, and the last forty are on the scenes tab. Clearing the browser's data for this site clears them, so press `Ctrl+S` to save the ones you care about to a file.

A share link holds the whole scene in the address itself. Whoever has the link has the scene.

## Does gobo track me?

The website counts what gets used, with no cookie and no ID, and never sends your code or names you made up. The app sends nothing unless you turn it on. Nobody in the EU, the EEA or the UK is counted. [Privacy](privacy.md) lists all of it, and **usage data** in the settings turns it off.

## Can I have two tabs open?

Yes. The one you run last has the lights, and the other says so at the bottom of the window. Run it again to take them back. Stopping either one darkens the rig. It works the same for two computers that share a connector.

Closing a tab that is lighting a rig asks first, because the lights go with it.

## Is it safe to open somebody's link?

Read it first. A scene is code and it can do what the page can do, so gobo never runs one from a link or a file until you press `Ctrl+Enter`.

## Does it work without the internet?

Yes. [The app](download.md) never needs it. The website opens without it in a browser that has opened it before, so open it once at home.

## What does it have to do with Strudel?

The patterns run on Strudel's own engine, and gobo uses its words wherever they make sense for a light, so what you know from one works in the other. It is a separate project, made by different people.

## What does it cost?

Nothing. It is free software under the [AGPL](https://github.com/nicholaspjm/gobo-dmx-live-code/blob/main/LICENSE), and the [source](https://github.com/nicholaspjm/gobo-dmx-live-code) is public.

## Something is broken

The log page behind the ☰ button has a **report a problem** button that fills in your versions.
