<!--
  README.md v1.1.0 — CRUCiBLE Ad & Tracker Blocker (open-source browser extension)
  Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
  Replaces: nothing · Deactivate-safe: yes (docs)
-->
# CRUCiBLE Ad & Tracker Blocker

Free ad, tracker, malware and scam blocker from **CRUCiBLE SECURiTY**. Free with a free account (no card,
no paywall): first run shows a create-account / sign-in screen and blocking starts once signed in; the session
persists. Your browsing never leaves your device.

## What it adds on top of the engine
- A one-screen CRUCiBLE panel: requests blocked on this page and since install, a per-site on/off switch,
  "Report a broken site", and About & licenses.
- The CRUCiBLE scam & phishing list (`lists/crucible-scam.txt`), compiled into its own ruleset. A direct visit
  to a listed site is stopped on a warning page.
- The "Block outsider intrusion into LAN" list, switched on by default.
- On Google Chrome only, a one-time notice that Chrome limits ad blockers (weaker on YouTube).

## Built on
[uBlock Origin / uBlock Origin Lite](https://github.com/gorhill/uBlock), © Raymond Hill and contributors, GPLv3.
The blocking engine is theirs and unmodified. This repo holds only the CRUCiBLE overlay and the build that applies it to a
pinned upstream commit (see `UPSTREAM`). Filter lists keep their own licenses and are credited in the extension's
About page. CRUCiBLE is not affiliated with or endorsed by the uBlock Origin project.

## Build (Chrome / Edge / Brave, Manifest V3)
```
./build.sh chromium      # -> dist/chromium   (load unpacked at chrome://extensions)
./build.sh edge          # -> dist/edge
```
Checks the build runs: a gate fails the build if a vendor name is visible anywhere outside About/licenses.

## Build (Safari on the Mac)
```
APPLE_TEAM_ID=<your team> safari-mac/build-mac.sh install   # -> /Applications/CRUCiBLE Blocker.app
```
Builds the Safari target, wraps it in a small Mac app (Xcode project in `safari-mac/`), signs it with your Apple
team and installs it. Then switch it on in Safari > Settings > Extensions. With the CRUCiBLE SECURiTY desktop app on
the same Mac, the app's sign-in and Blocker switch apply to Safari too.

## Test
`node tools/test-chrome.mjs <baseline|ext> dist/chromium <outDir>` runs a throwaway Chrome profile (never your own),
visits ad-test pages, and saves screenshots plus blocked-request counts.

## License
GPLv3: see `LICENSE`.

## Android (the Safe Browser in the CRUCiBLE Security app)

`./build.sh android` builds `dist/android`: the engine's Firefox build with the CRUCiBLE overlay, embargoed-country
sites removed (same check as Safari), plus `crucible/android.js`, the link to the app. The app loads it into
GeckoView 162.0.20261218144139 (Mozilla, unmodified, Mozilla Public License 2.0; source:
https://github.com/mozilla-firefox/firefox). This folder and build script are the corresponding source (GPLv3) for
the blocker shipped in the app.
