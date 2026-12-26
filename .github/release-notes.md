**gobo is in public beta.** It works end to end, and it will still
have rough edges. When you find one, please say:
[report a problem](https://github.com/nicholaspjm/gobo-dmx-live-code/issues/new/choose),
or ask in [Discussions](https://github.com/nicholaspjm/gobo-dmx-live-code/discussions).
The log tab in the app has a button that fills in your versions for you.

## Which download

**None, to start.** [The website](https://gobolive.cc/)
runs the editor, the simulator and share links with nothing
installed, and drives a USB DMX interface (Chrome or Edge) and
TouchDesigner from the page.

**For Art-Net, sACN or OSC, get the app.** A web page cannot send
network packets. The app is the editor and the sender in one window:
nothing to connect, and nothing for the browser to allow.

| System | App |
|---|---|
| macOS, Apple Silicon and Intel | `gobo-mac.dmg` |
| Windows, 64-bit | `gobo-windows.exe` |

[gobolive.cc/download](https://gobolive.cc/download/) has the steps
for the first time you open it.

**Or keep using the website and add the connector**, one small
program that starts with your computer and sends what the page
gives it:

| System | Connector |
|---|---|
| macOS, Apple Silicon | `gobo-connector-macos` |
| Windows | `gobo-connector-windows.exe` |
| Linux | `gobo-connector-linux` |

With Node installed, `npx gobo-connector@latest` runs it with
nothing to download or allow. On macOS or Linux, Homebrew installs
it without any of the warnings below:

```
brew tap nicholaspjm/gobo https://github.com/nicholaspjm/gobo-dmx-live-code
brew install nicholaspjm/gobo/gobo-connector
brew services start gobo-connector
```

Chrome asks before a website may reach a program on your computer.
When it asks about gobo, allow it. If you said no, the outputs tab
in the app says so and how to change it.

## The first time you open a download

The Mac app is signed and checked by Apple, so it opens like any
other. The connector and the Windows app are not signed, so your
system will say it cannot check who made them. The
[code signing policy](https://github.com/nicholaspjm/gobo-dmx-live-code/blob/main/docs/code-signing.md)
says who builds and approves each one.

- **macOS connector:** a browser download loses the execute bit, so
  run `chmod +x gobo-connector-macos` first. Open it once and let it
  be refused, then go to System Settings, Privacy & Security, and
  choose Open Anyway. If Open Anyway does not
  appear for it, `xattr -d com.apple.quarantine gobo-connector-macos`
  clears the flag the browser set, or use Homebrew.
- **Windows:** SmartScreen says "Windows protected your PC". Choose
  More info, then Run anyway.
- **Linux:** `chmod +x` the file, then run it.

The two `.tar.gz` files are the macOS and Linux connectors with the
execute bit intact, which is what the Homebrew formula installs.
