# Code signing policy

Every download on the [releases page](https://github.com/nicholaspjm/gobo-dmx-live-code/releases) is built by GitHub Actions from the source in this repository, by [release.yml](https://github.com/nicholaspjm/gobo-dmx-live-code/blob/main/.github/workflows/release.yml), when a version is tagged. Nothing built on somebody's own computer is published.

## What is signed

| Download | Signed by |
|---|---|
| `gobo-mac.dmg` | Nicholas Marriott, with an Apple Developer ID, and notarised by Apple |
| `gobo-windows.exe` | not yet |
| the connector | not yet |

The Windows app is being put forward to the SignPath Foundation, which signs open source projects: free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/). Until that is in place, Windows says it cannot check who made the download.

## Who does what

- Committer and reviewer: [nicholaspjm](https://github.com/nicholaspjm). Changes from anybody else come as a pull request and are read before they are merged.
- Approver of each signed release: [nicholaspjm](https://github.com/nicholaspjm).

## Privacy

gobo has no accounts and collects nothing. It sends light data to the addresses a scene names and nowhere else.

The app and the connector ask GitHub for the number of the newest version, at most a few times a day. The connector downloads that version when there is one, and `--no-update` stops it. The app only shows a link. These requests carry nothing about you or your scenes, and [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) covers them.

## Taking it off again

- Mac: drag gobo from Applications to the Bin.
- Windows: uninstall gobo in Settings, Apps.
- The connector starts with the computer until you run it once with `--uninstall`.
