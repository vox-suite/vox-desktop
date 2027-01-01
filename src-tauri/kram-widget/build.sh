#!/bin/bash
set -euo pipefail
[[ "$(uname)" == Darwin ]] || exit 0
cd "$(dirname "$0")"
out=../../target/kram/Kram.appex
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
xcrun --sdk macosx swiftc -parse-as-library -application-extension -O -target "$arch-apple-macos14.0" \
    Kram.swift -o "$out/Contents/MacOS/Kram"
codesign --force --options runtime --entitlements Entitlements.plist --sign "${APPLE_SIGNING_IDENTITY:--}" "$out"
codesign --verify --strict "$out"
