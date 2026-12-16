#!/bin/zsh
# safari-mac/build-mac.sh v1.1.0 — build the CRUCiBLE Blocker for Safari on the Mac (app + Safari web extension).
# Steps: ./build.sh safari -> copy dist/safari into the extension target -> xcodebuild (automatic signing, team from
# $APPLE_TEAM_ID) With "install": copy to /Applications, register the extension, remove the build copy.
# v1.1.0 (2026-12-16): fresh filter lists every build; no second registered copy; version lives in the project (bump per release).
# Signing: a signed-in Xcode account, or an App Store Connect key passed by env (ASC_KEY_PATH, ASC_KEY_ID,
# ASC_ISSUER_ID). No key or password is stored here.
# Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Fable 5.2 for Wyatt Shaw), 2026-12-16 · License: GPLv3
# Replaces: nothing · Deactivate-safe: yes (writes safari-mac/build; "install" replaces /Applications/CRUCiBLE Blocker.app)
# Usage: APPLE_TEAM_ID=XXXXXXXXXX safari-mac/build-mac.sh [install]
set -euo pipefail
cd "${0:A:h}/.."
: "${APPLE_TEAM_ID:?set APPLE_TEAM_ID}"
REFRESH_LISTS=1 ./build.sh safari        # always current filter lists
PROJ="safari-mac/CRUCiBLE Blocker"
RES="$PROJ/CRUCiBLE Blocker Extension/Resources"
rm -rf "$RES" && cp -R dist/safari "$RES"
AUTH=()
if [ -n "${ASC_KEY_PATH:-}" ]; then
  AUTH=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi
DD="${TMPDIR:-/tmp}/crucible-blocker-dd"
xcodebuild -project "$PROJ/CRUCiBLE Blocker.xcodeproj" -scheme "CRUCiBLE Blocker" -configuration Release \
  -derivedDataPath "$DD" -allowProvisioningUpdates "${AUTH[@]}" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic build | grep -E "error|BUILD" || true
APP="$DD/Build/Products/Release/CRUCiBLE Blocker.app"
codesign --verify --deep --strict "$APP"
APPEX="Contents/PlugIns/CRUCiBLE Blocker Extension.appex"
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
if [ "${1:-}" = install ]; then
  rm -rf "/Applications/CRUCiBLE Blocker.app" && ditto "$APP" "/Applications/CRUCiBLE Blocker.app"
  # the build-folder copy registers itself with Safari too (shows up twice) — unregister and delete it
  pluginkit -r "$APP/$APPEX" 2>/dev/null || true; "$LSREG" -u "$APP" 2>/dev/null || true; rm -rf "$DD"
  pluginkit -a "/Applications/CRUCiBLE Blocker.app/$APPEX"
  echo "installed — switch it on in Safari > Settings > Extensions"
fi
