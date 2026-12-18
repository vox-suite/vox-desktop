#!/bin/bash
# Run with Xcode 26+ after changing Vox.icon. Keep the legacy ICNS fallback.
set -euo pipefail
cd "$(dirname "$0")/../src-tauri"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
xcrun actool --compile "$out" --app-icon Vox --platform macosx \
  --minimum-deployment-target 12.0 --target-device mac \
  --output-partial-info-plist "$out/info.plist" "$PWD/icons/Vox.icon"
cp "$out/Assets.car" Assets.car
