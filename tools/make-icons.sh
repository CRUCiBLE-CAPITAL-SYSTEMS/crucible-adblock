#!/bin/zsh
# make-icons.sh v1.0.0 — render overlay/img/crucible-blocker.svg into the PNG sizes the extension needs
# (on + "off" variant), using headless Chrome (no extra image tooling needed on the Mac).
# Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
# Replaces: nothing · Deactivate-safe: yes (writes only overlay/img/png/)
set -euo pipefail
cd "${0:A:h}/.."
SVG="$PWD/overlay/img/crucible-blocker.svg"
OUT="$PWD/overlay/img/png"; mkdir -p "$OUT"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TMP=$(mktemp -d)
for size in 16 32 48 64 96 128 512; do
  for variant in on off; do
    filter=""
    [[ $variant == off ]] && filter="filter:grayscale(1) brightness(.75);"
    print -r -- "<html><body style='margin:0;background:transparent'><img src='file://$SVG' style='width:${size}px;height:${size}px;display:block;$filter'></body></html>" > "$TMP/i.html"
    name="icon_${size}.png"; [[ $variant == off ]] && name="icon_${size}_off.png"
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
      --user-data-dir="$TMP/prof" --allow-file-access-from-files --window-size=$size,$size \
      --screenshot="$OUT/$name" "file://$TMP/i.html" >/dev/null 2>&1
  done
done
rm -rf "$TMP"
ls "$OUT"
