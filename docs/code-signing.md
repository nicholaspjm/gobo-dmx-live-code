# Code signing policy

Every download on the [releases page](https://github.com/nicholaspjm/gobo-dmx-live-code/releases) is built by GitHub Actions from the source in this repository, by [release.yml](https://github.com/nicholaspjm/gobo-dmx-live-code/blob/main/.github/workflows/release.yml), when a version is tagged. Nothing built on somebody's own computer is published.

## What is signed

| Download | Signed by |
|---|---|
| `gobo-mac.dmg` | Nicholas Marriott, with an Apple Developer ID, and notarised by Apple |
| `gobo-windows.exe` | not yet |
| the connector | not yet |

The Windows app and the connector have no certificate yet, so Windows says it cannot check who made the download. [Unsigned downloads](running.md#unsigned-downloads) says how to open them.

## Who does what

- Committer and reviewer: [nicholaspjm](https://github.com/nicholaspjm). Changes from anybody else come as a pull request and are read before they are merged.
- Approver of each signed release: [nicholaspjm](https://github.com/nicholaspjm).

## Privacy

The [privacy policy](privacy.md) lists everything gobo sends about how it is used, and how to turn it off. In short:

- The app sends nothing unless you turn it on in the settings.
- The connector never sends anything about how it is used.
- The website sends anonymous counts, with no cookie and no ID. Details are sent only if you turn them on.
- Nobody in the EU, the EEA or the UK is counted.
- Your code, names you made up and network addresses are never sent.

Light data goes to the addresses a scene names and nowhere else.

The app and the connector ask GitHub for the number of the newest version, at most a few times a day. The connector downloads that version when there is one, and `--no-update` stops it. The app only shows a link. These requests carry nothing about you or your scenes, and [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) covers them.

## Taking it off again

- Mac: drag gobo from Applications to the Bin.
- Windows: uninstall gobo in Settings, Apps.
- The connector starts with the computer until you run it once with `--uninstall`.
