# Privacy

gobo counts what gets used, so its author can see what works and what does not. It never sends your code, your links, names you made up, or anything about your network. There are no accounts and no cookies.

## What is sent, and when

| Where | By default | If you turn it on in the settings |
|---|---|---|
| The website, gobolive.cc | counts | counts and details |
| The app for Mac and Windows | nothing | counts, or counts and details |
| The connector | nothing | nothing |
| A copy you run yourself with `npm start` | nothing | nothing |

Nothing is sent from a browser with Do Not Track or Global Privacy Control on.

## Who is left out

Nobody in the European Union, the rest of the European Economic Area or the United Kingdom is counted, on the website or in the app, whatever the settings say. gobo goes by the time zone of the computer, and then keeps no note and sends nothing. The server also checks the country a request comes from, and drops it unread if it is one of these or unknown. The country is not stored.

## Turn it off

Open **settings** behind the ☰ button and set **usage data** to **off**, or to **counts only** to leave out the details. It takes effect at once. The link [gobolive.cc/#usage=off](https://gobolive.cc/#usage=off) does the same for the browser it is opened in.

## Counts

A count says that something happened that day, such as "one person used `artnet()`". It carries no ID, so two counts cannot be tied to the same person. Most things are counted once a day in each browser, however often you do them.

| What is counted | What it can say |
|---|---|
| A visit | new or returning, and the kind of site it came from, such as search, GitHub or a shared scene |
| The first visit of a week or month | that it was one |
| A page | which of gobo's own pages, and how long it was open, in six ranges |
| First steps | that a scene was run, edited and run again, given an output, or reached a light, or that you came back another day, and whether that was on the first day, in the first week or later |
| Features | which buttons, panels, bundled scenes and themes were used |
| Outputs | which kind (Art-Net, sACN, OSC, USB, TouchDesigner, mock) and whether it was reached |
| Imported fixtures | the kind of file and whether it could be read |
| Searches | whether anything was found, not what was typed |
| Problems | the kind, such as a scene that could not be read or a connector that was not there |

Every count comes with the date, gobo's version, and whether it was the website or the app. The name of the browser and the system is stored with visits, outputs and problems only.

When gobo itself breaks, the report also has the type of error and the line of gobo's own code it happened on. An error in a scene is only ever a kind.

## Details

Details are off until you choose **counts and details** in the settings. They are the same things with the time each one happened, and also:

- which of gobo's own functions a scene uses, such as `fixture` or `.dim`
- whether each run worked
- changes to a few settings, such as the text size and the panel's side
- how long gobo was open

They carry a random ID made in your browser or app when you turn them on, so that one person's steps can be read in order. The ID is not made from anything about you or your computer. Turning details off deletes the ID and asks the server to delete everything stored with it.

## What is never sent

- your code, or any part of it
- share links, or the address of the page, which can hold a scene
- names of files, scenes, lights and looks
- what you type in a search
- IP addresses and names of nodes, network details, or the names of MIDI and USB devices
- the address of the site you came from

Everything gobo can send is a word from [one list](../packages/ui/src/usage-contract.json). What is not in the list is dropped before it is sent, and again when it arrives.

## Where it goes

To `usage.gobolive.cc`, a small server run by gobo's author on Cloudflare, over HTTPS. Like any web server, Cloudflare sees the IP address a request comes from. gobo's server does not read or store it, and keeps no request logs. Cloudflare works out a country from it, which the server uses only as described above. Nothing is sold, passed on or used for advertising.

Details are deleted after 13 months. Counts are daily totals and are kept.

If the server cannot be reached, nothing is shown and nothing is slowed down.

## What stays on your computer

Scenes, your rig, saved fixtures and settings are kept in your browser or app, and so is a copy of gobo for opening it offline. The scene you last ran is also in the address bar, so it is in the browser's history. For the counts, gobo keeps a note of what it has already counted today, the date of your first visit and your choice. Clearing the site's data removes all of it.

## Other requests

- The website is hosted on GitHub Pages, which logs requests as any web host does.
- The app and the connector ask GitHub for the number of the newest version, at most a few times a day. The connector downloads that version when there is one, and `--no-update` stops it. These requests carry nothing about you or your scenes.

[GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) covers both. Light data goes to the addresses your scene names and nowhere else.

## Questions

Open an [issue on GitHub](https://github.com/nicholaspjm/gobo-dmx-live-code/issues). Issues are public, so leave out anything private.
