#!/bin/zsh
# safari-mac/build-mac.sh v1.0.0 — build the CRUCiBLE Blocker for Safari on the Mac (app + Safari web extension).
# Steps: ./build.sh safari -> copy dist/safari into the extension target -> xcodebuild (automatic signing, team from
# $APPLE_TEAM_ID) -> build/CRUCiBLE Blocker.app. With "install": copy to /Applications and register the extension.
# Signing: a signed-in Xcode account, or an App Store Connect key passed by env (ASC_KEY_PATH, ASC_KEY_ID,
# ASC_ISSUER_ID). No key or password is stored here.
# Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Fable 5.2 for Wyatt Shaw), 2026-12-16 · License: GPLv3
# Replaces: nothing · Deactivate-safe: yes (writes safari-mac/build; "install" replaces /Applications/CRUCiBLE Blocker.app)
# Usage: APPLE_TEAM_ID=XXXXXXXXXX safari-mac/build-mac.sh [install]
set -euo pipefail
cd "${0:A:h}/.."
: "${APPLE_TEAM_ID:?set APPLE_TEAM_ID}"
./build.sh safari
PROJ="safari-mac/CRUCiBLE Blocker"
RES="$PROJ/CRUCiBLE Blocker Extension/Resources"
rm -rf "$RES" && cp -R dist/safari "$RES"
BUILD_NO=$(cat overlay/build-number.txt)
AUTH=()
if [ -n "${ASC_KEY_PATH:-}" ]; then
  AUTH=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi
DD="${TMPDIR:-/tmp}/crucible-blocker-dd"
xcodebuild -project "$PROJ/CRUCiBLE Blocker.xcodeproj" -scheme "CRUCiBLE Blocker" -configuration Release \
  -derivedDataPath "$DD" -allowProvisioningUpdates "${AUTH[@]}" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic \
  MARKETING_VERSION="1.0.$BUILD_NO" CURRENT_PROJECT_VERSION="$BUILD_NO" build | grep -E "error|BUILD" || true
APP="$DD/Build/Products/Release/CRUCiBLE Blocker.app"
codesign --verify --deep --strict "$APP"
rm -rf safari-mac/build && mkdir -p safari-mac/build && cp -R "$APP" safari-mac/build/
echo "built safari-mac/build/CRUCiBLE Blocker.app"
if [ "${1:-}" = install ]; then
  rm -rf "/Applications/CRUCiBLE Blocker.app" && cp -R "$APP" /Applications/
  pluginkit -a "/Applications/CRUCiBLE Blocker.app/Contents/PlugIns/CRUCiBLE Blocker Extension.appex"
  echo "installed — switch it on in Safari > Settings > Extensions"
fi
