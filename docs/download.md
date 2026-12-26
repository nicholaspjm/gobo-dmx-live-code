# Download gobo

The app is gobo in a window of its own. It sends Art-Net, sACN and OSC straight out of your computer's network port, and it works without the internet.

[Download for Mac](https://github.com/nicholaspjm/gobo-dmx-live-code/releases/latest/download/gobo-mac.dmg)
[Download for Windows](https://github.com/nicholaspjm/gobo-dmx-live-code/releases/latest/download/gobo-windows.exe)

The Mac one runs on Apple Silicon and Intel. The Windows one is for a 64-bit PC with Windows 10 or later. Both are free. The app sends nothing about how you use it unless you say yes: see [privacy](privacy.md).

## Do I need it?

| You want to | Use |
|---|---|
| Learn it, write scenes, see drawn lights | [the website](https://gobolive.cc/), with nothing to install |
| Send to a USB DMX box, or to TouchDesigner | the website in Chrome or Edge, or the app |
| Send to an Art-Net or sACN node on the network | the app |

A web page isn't allowed to send Art-Net, sACN or OSC, in any browser. That is the main reason for the app.

## The first time you open it

**On a Mac**

1. Open the file you downloaded and drag gobo to Applications.
2. Open gobo. The Mac asks whether to open an app from the internet. Press **Open**.
3. The first time it sends to the network, allow it to find devices on your local network.

**On Windows**

1. Open the file. The app isn't signed with a Microsoft certificate yet, so you may see "Windows protected your PC". Press **More info**, then **Run anyway**.
2. If the firewall asks about gobo, allow it on private networks.

## Plug in the lights

1. Connect the Art-Net or sACN node to your computer with a network cable, or to the same network.
2. Click the connection light at the top of gobo and pick **artnet** or **sacn**. It lists the networks you are on and writes the line that reaches each one. **find art-net nodes** looks for the nodes themselves.
3. Run the scene with `Ctrl+Enter`.

An Art-Net node usually has an address starting with `2.` or `10.`, and your computer needs one on the same network. For a node at `2.0.0.50`, give your network port the address `2.0.0.10` with the mask `255.0.0.0`.

If wifi is on as well, sACN may leave by the wifi. Put your computer's address on the lighting network at the end of the line: `sacn(1, 100, '2.0.0.10')`.

## Bring your scenes across

The app keeps its own scenes, apart from the ones in your browser. Press `Ctrl+S` on the website to save one to a file, and `Ctrl+O` in the app to open it. On a Mac that is `Cmd+S` and `Cmd+O`.

## Staying on the website

The connector is a small program with no window. It starts with your computer and sends what the website gives it, so you can keep working in the browser. It is also the way to do this on Linux.

- [Mac, Apple Silicon](https://github.com/nicholaspjm/gobo-dmx-live-code/releases/latest/download/gobo-connector-macos)
- [Windows](https://github.com/nicholaspjm/gobo-dmx-live-code/releases/latest/download/gobo-connector-windows.exe)
- [Linux](https://github.com/nicholaspjm/gobo-dmx-live-code/releases/latest/download/gobo-connector-linux)

The [README](../README.md#website-and-connector) says how to install it with Homebrew or Node, and how to stop it. The app and the connector get along: with both on one computer, the app sends through the connector while it is running.

## Taking it off again

- Mac: drag gobo from Applications to the Bin.
- Windows: uninstall gobo in Settings, Apps.
- The connector starts with the computer until you run it once with `--uninstall`.

## Code signing policy

The Mac app is signed with an Apple Developer ID. The Windows app is not signed yet, so Windows warns the first time it opens. Who builds and approves each download is in the [code signing policy](code-signing.md), and what gobo sends is in the [privacy policy](privacy.md).
