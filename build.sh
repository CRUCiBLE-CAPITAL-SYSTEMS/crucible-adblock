#!/bin/zsh
# build.sh v1.2.0 — build the CRUCiBLE Ad & Tracker Blocker from the pinned upstream engine.
# Fetches upstream at the commit in ./UPSTREAM (shallow, into ../_upstream/uBlock), builds the stock MV3 target,
# then applies the CRUCiBLE overlay (tools/apply-overlay.mjs). Nothing is published; output goes to dist/<target>.
# Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
# Replaces: nothing · Deactivate-safe: yes (writes only dist/ and ../_upstream)
# v1.1.0 (2026-12-16): safari target (the Mac wrapper is built by safari-mac/build-mac.sh).
# v1.2.0 (2026-12-16): REFRESH_LISTS=1 drops the cached filter lists for the target so current ones are fetched
#   (the engine build reuses its cache forever otherwise — the first Safari build shipped Nov 13 lists).
# v1.3.0 (2026-12-29): safari — Apple Guideline 5 (sanctions): the Persian list (irn-0) is excluded, embargoed
#   hostnames (.ir/.cu/.sy/.kp) are stripped from the cached lists (tools/strip-embargoed.mjs), and the build
#   FAILS if any embargoed name is left in dist/safari.
# Usage: [REFRESH_LISTS=1] ./build.sh <chromium|edge|safari>
set -euo pipefail
cd "${0:A:h}"
TARGET="${1:-chromium}"
case "$TARGET" in chromium|edge|safari) ;; *) echo "usage: ./build.sh <chromium|edge|safari>" >&2; exit 2;; esac
PIN=$(grep -E '^commit ' UPSTREAM | awk '{print $2}')
UP="../_upstream/uBlock"
if [ ! -d "$UP/.git" ]; then
  mkdir -p ../_upstream
  git -C ../_upstream init -q uBlock
  git -C "$UP" remote add origin https://github.com/gorhill/uBlock.git
fi
if [ "$(git -C "$UP" rev-parse HEAD 2>/dev/null || true)" != "$PIN" ]; then
  git -C "$UP" fetch -q --depth 1 origin "$PIN" && git -C "$UP" checkout -q FETCH_HEAD
fi
git -C "$UP" submodule update -q --init --depth 1
if [ "${REFRESH_LISTS:-0}" = 1 ]; then rm -rf "$UP/dist/build/mv3-data/$TARGET" "$UP/dist/build/uBOLite.$TARGET"; fi
if [ "$TARGET" = safari ]; then
  # exclude the Persian list for Safari; restore upstream's file afterwards
  trap 'git -C "$UP" checkout -q -- platform/mv3/rulesets.json' EXIT
  node -e 'const f=process.argv[1],fs=require("fs"),r=JSON.parse(fs.readFileSync(f));for(const x of r){if(x.id==="irn-0"){x.excludedPlatforms=[...new Set([...(x.excludedPlatforms||[]),"safari"])]}}fs.writeFileSync(f,JSON.stringify(r,null,4)+"\n")' "$UP/platform/mv3/rulesets.json"
  rm -rf "$UP/dist/build/uBOLite.$TARGET"
  make -C "$UP" "mv3-$TARGET" >/dev/null          # first pass fetches any missing lists into the cache
  node tools/strip-embargoed.mjs lists "$UP/dist/build/mv3-data/$TARGET"
  rm -rf "$UP/dist/build/uBOLite.$TARGET"
fi
make -C "$UP" "mv3-$TARGET" >/dev/null
node tools/apply-overlay.mjs "$UP/dist/build/uBOLite.$TARGET" "dist/$TARGET" "$UP"
# 2026-11-22: sign-in must never be blocked (Instagram login incident) — the build fails if it is.
node tools/test-allow-auth.mjs "dist/$TARGET"
if [ "$TARGET" = safari ]; then node tools/strip-embargoed.mjs check "dist/$TARGET"; fi
