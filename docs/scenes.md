# Scenes, files and links

There is one working scene, with no name. It autosaves to the browser as you type (debounced at
~0.5 s), so a refresh, a crash or a closed laptop loses nothing; switch that off under
**autosave** in settings, and it is saved when you run it and when the tab closes. With gobo open
in two tabs, the one edited last is what a refresh brings back.

**share** in the top bar copies a link carrying the entire scene and shows you what it copied
(details below). The same dialog can give you the code as plain text instead, for a scene too long
to paste as a link.

The bundled scenes are on the panel's **scenes** tab, in four lists. **Starter scenes** are common
rigs with a few looks ready to pick: one light, a row of pars, two moving heads, a strobe and
blinders, pixel bars, LED tape, and four pars with a strobe. Open the closest one and put in your
own lights and addresses. **Advanced** has two bigger ones, patched by loops: an LED wall of 432
pixels, and a build and drop that runs itself on 22 lights. **One idea each** has ten short ones:
a rhythm in quotes, colours in time, fades, a chase, a pixel strip, a pixel grid, moving heads, looks
and cues, a scene that needs no lights at all, and the two lines gobo opens with. **Longer scenes** has
*language tour* (most of the language in one file), *one custom fixture*, *a set that plays itself*
and *showcase* (a set to perform against a 124 BPM track). Most are files in `demos/`. Each has a
short link of its own, such as `https://gobolive.cc/#example=light-show`; the last word is the
scene's id in `packages/ui/src/examples.ts`. The docs have links too:
`https://gobolive.cc/#docs=fixtures` opens that tab, and any other word, `#docs=fadeOut`, is looked up.

> **Some scenes flash.** The showcase, the drop in the self-playing set, *a strobe and two blinders*
> and any strobe pattern can flash fast enough to trigger seizures in people with photosensitive
> epilepsy. Warn an audience before you use them.

## Files

`Ctrl+S` saves the scene to a `.js` file. `Ctrl+O` (`Cmd+O` on a Mac) opens one, and so does
dropping it on the page. **new scene**, **open a file** and **save to a file** are also at the top
of the scenes tab. The file is the code and nothing else, so any text editor highlights it,
git diffs it line by line, and pasting it into gobo does the same as opening it. A scene that lives
only in this browser cannot be carried to the laptop going to the gig, kept in git, or backed up.

Chrome and Edge ask what to call the file and where to put it the first time, and
`Ctrl+S` writes to the same file after that. It asks again if the file has been changed outside gobo,
and once you reload the page. **save to a file** always asks, for a second copy.
Other browsers download a new file each time, called `gobo-scene.js` or after the file or example the
scene came from.

A line at the top such as `// @title Night drive` names the browser tab, and suggests the file name.

## Changing scenes while the lights are on

Putting another scene in the editor does not touch the rig. The last scene runs until you press
`Ctrl+Enter` on the new one, and the status bar says so. The same goes for **new scene**, which makes
it a way to write the next one during a set. The looks on the cue bar are still the running scene's,
and stop still stops it.

**loading a scene** in settings has the two other choices: start a bundled example straight away, as
Strudel does, or stop the lights first. A scene from a link or a file never starts by itself.

gobo asks before it replaces a scene you have edited since you last saved it to a file, and undo
brings the old one back until you reload.

## Share links

**share** copies a URL of the form `https://gobolive.cc/#s1=<the whole scene>`. From
`npm start` or another address on your own network, the link still points at gobolive.cc,
since nobody else can open yours; a copy hosted at a public address links to itself. The scene
is in the link: JSON, deflated with the browser's own `CompressionStream`, then base64url-encoded
into the fragment. If the clipboard is unavailable (an insecure context, or a browser that
refuses), the link is shown in a dialog to copy by hand. There is no server, so a link cannot
expire, 404, or be revoked. A URL fragment is never sent in an HTTP request, so even the host
serving gobo never sees your code.

The trade-off is length. Deflate gets typical scene source to around a third of its size and
base64 adds about a third back, so a 2 kB scene lands near 900 characters of link. Browsers
handle far longer URLs, but chat apps, mail gateways and QR codes start truncating somewhere
past 2000 characters. gobo reports the character count when it copies and warns when a link
crosses that mark. For a big set, use **copy the code instead** in the same dialog and send that.

A link carries the code and nothing else. Saved fixtures, settings and themes stay in your
browser, so a scene relying on a fixture you imported needs its `defineFixture()` call in the
scene itself to work on someone else's machine.

> **A shared link is someone else's code, and scene code is not sandboxed.** Opening one and
> pressing `Ctrl+Enter` runs it on your machine. A shared scene never runs by itself, and asks
> before it replaces what you had. Read it before you run it. The same goes for a scene file
> somebody sends you.
> [SECURITY.md](../SECURITY.md#share-links-carry-someone-elses-code-into-your-browser) has the
> detail.

## Old named scenes

Earlier builds kept several named scenes in a top-bar dropdown. If you have any, a one-time
notice lists them with a download button each, so you can turn them into `.js` files. The old
storage is left exactly as it was: dismissing the notice deletes nothing, and neither does
anything else in this version.

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `Ctrl+Enter`, `Alt+Enter` or `Cmd+Enter` | Evaluate the whole document |
| `Ctrl+.` or `Alt+.` | Stop. Blackout by default, with moving heads left pointing where they are; `freeze` if set that way in settings. A second press blacks out either way |
| `Ctrl+Space` | Stop, as an alias that also preempts the autocomplete popup |
| `Ctrl+Shift+Enter` | Evaluate only the edits inside the selection, or the block around the cursor |
| `Ctrl+S` | Save the scene to a file. `Cmd+S` as well |
| `Ctrl+O` | Open a scene from a file. `Cmd+O` on a Mac |
| `Alt+W` / `Alt+Q` | Jump to the next block, or the one before: a look, a `$:` line, a function |
| `Ctrl+Shift+F` | Format the buffer |
| `Alt+1`…`Alt+9` | Pick that look, when the scene calls `cue()` |
| `T` | Tap tempo (ignored while typing in the editor or any input) |
| `Alt+T` | Tap tempo without leaving the code |
| `Alt+S` | Put the bar back to one |
| `Alt+M` | Minimal view: tuck away the top bar, sim panel, level strip and status bar. Point at the top edge for the bar, or the bottom edge for the rest. Clicking the mark does the same |

On a Mac, `Cmd` works in place of `Ctrl` for running, stopping and running a block.

Turning on **block on ctrl+enter** in settings swaps `Ctrl+Enter` and `Ctrl+Shift+Enter`
over, so the plain chord takes the block and the shifted one takes the document.
