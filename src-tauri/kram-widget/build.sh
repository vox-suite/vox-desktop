#!/bin/bash
set -euo pipefail
[[ "$(uname)" == Darwin ]] || exit 0
cd "$(dirname "$0")"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
# Some runners still select an older command-line toolchain by default.
if [[ "$(xcrun --sdk macosx --show-sdk-version | cut -d. -f1)" -lt 26 ]]; then
    for candidate in /Applications/Xcode_26*.app/Contents/Developer; do
        if [[ -d "$candidate" ]]; then export DEVELOPER_DIR="$candidate"; fi
    done
fi
out="$PWD/../../target/kram/Kram.appex"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$out/Contents/Resources"
printf '%s\n' "$PWD/Kram.swift" "$PWD/Glyphs.swift" >"$work/sources"
echo '["AppIntent","AppEntity","AppEnum","WidgetConfigurationIntent"]' >"$work/protocols"
echo "$work/values.swiftconstvalues" >"$work/values"
mkdir -p "$out/Contents/MacOS"
cp Info.plist "$out/Contents/"
version=$(plutil -extract version raw ../tauri.conf.json)
plutil -replace CFBundleShortVersionString -string "$version" "$out/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$version" "$out/Contents/Info.plist"
case "${TAURI_ENV_TARGET_TRIPLE:-}" in
    x86_64-*) arch=x86_64 ;;
    aarch64-*) arch=arm64 ;;
    *) arch=$(uname -m) ;;
esac
# WidgetKit needs the extension bootstrap before Swift's @main can run.
# A normal executable entry point passes codesign but crashes in the gallery.
xcrun --sdk macosx swiftc -parse-as-library -application-extension -O -target "$arch-apple-macos14.0" \
    -Xlinker -e -Xlinker _NSExtensionMain \
    -module-name Kram -whole-module-optimization -emit-const-values -Xfrontend -const-gather-protocols-file -Xfrontend "$work/protocols" \
    Kram.swift Glyphs.swift -o "$out/Contents/MacOS/Kram"
mv "$out/Contents/MacOS/Kram.swiftconstvalues" "$work/values.swiftconstvalues"
# Xcode 27 consumes the compiler output directly. Earlier processors also
# accept the binary path and the explicit compile-time extraction switch.
options=$(xcrun appintentsmetadataprocessor --help 2>&1 || true)
set --
if [[ "$options" == *--binary-file* ]]; then set -- "$@" --binary-file "$out/Contents/MacOS/Kram"; fi
if [[ "$options" == *--bundle-identifier* ]]; then set -- "$@" --bundle-identifier com.voxagent.desktop.kram; fi
if [[ "$options" == *--compile-time-extraction* ]]; then set -- "$@" --compile-time-extraction; fi
xcrun appintentsmetadataprocessor "$@" --output "$out/Contents/Resources" \
    --toolchain-dir "$DEVELOPER_DIR/Toolchains/XcodeDefault.xctoolchain" --module-name Kram \
    --sdk-root "$(xcrun --sdk macosx --show-sdk-path)" --xcode-version "$(xcodebuild -version | awk '/Build version/{print $3}')" \
    --platform-family macOS --deployment-target 14.0 --target-triple "$arch-apple-macos14.0" \
    --source-file-list "$work/sources" --swift-const-vals-list "$work/values"
grep -aq ChangeAction "$out/Contents/Resources/Metadata.appintents/extract.actionsdata"
codesign --force --options runtime --entitlements Entitlements.plist --sign "${APPLE_SIGNING_IDENTITY:--}" "$out"
codesign --verify --strict "$out"
