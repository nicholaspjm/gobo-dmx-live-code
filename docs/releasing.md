# Releasing

One tag releases everything: the site, the connector for three systems, the
desktop app, the npm package and the Homebrew formula. Connectors that people
downloaded update themselves to the newest release within hours, so a bad one
reaches rigs without anyone choosing it.

## Before the tag

1. On a branch, move the `[Unreleased]` notes in `CHANGELOG.md` under a heading
   for the new version, and run `npm run bump -- x.y.z`.
2. `npm test`, then `npm run build && npm run bridge:build && npm run smoke`.
3. If the interface changed, `npm run record:demo`.
4. Push the branch and wait for CI, which runs the tests on Linux, macOS and
   Windows.
5. For a change to packaging, Node or Electron, run the **Release connector**
   workflow by hand on the branch. It builds and starts every download and
   publishes nothing.
6. With a real light: run a scene, stop it, close the page, quit the program.
   The light should be out after each of the last three.

The Mac app is signed and notarised with five repository secrets: `MAC_CERT_P12`
(the Developer ID certificate, base64), `MAC_CERT_PASSWORD`, and an App Store
Connect key as `NOTARY_KEY`, `NOTARY_KEY_ID` and `NOTARY_ISSUER`. A tag stops if
the certificate is there and the key is not.

## The release

Merge to `main` and push. That deploys the site. Then:

```
git tag vx.y.z
git push origin vx.y.z
```

The workflow stops before building if the tag, `package.json` and the changelog
disagree, if the commit is not on `main`, or if a test fails. The release is a
draft until every file is uploaded.

Afterwards, check that <https://gobolive.cc> shows the new version, that
`npm view gobo-connector version` does too, and that `main` has the formula
commit.

## The copy browsers keep

The build writes `sw.js`, which keeps gobo in the browser for opening offline. A
new deploy replaces it by itself. If it ever misbehaves, deploy a `sw.js` that
only does this, and leave it up for a few weeks:

```js
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', () => self.registration.unregister());
```

Deleting the file is not enough: browsers keep the last one they had.

## Undoing one

A connector only moves to a higher version. Deleting a release, or marking an
older one as latest, stops new copies going out and leaves the ones already
updated where they are.

| What is wrong | Do this |
|---|---|
| The site | `git revert` on `main` and push. It is live in about five minutes |
| The connector or desktop app | Mark the bad release as a pre-release so nobody else gets it. Revert the change, bump to the next patch version, and release that |
| npm | `npm dist-tag add gobo-connector@<good> latest`, then `npm deprecate gobo-connector@<bad> "use <good>"`. The next patch release replaces both |
| Homebrew | Revert the formula commit on `main` |
