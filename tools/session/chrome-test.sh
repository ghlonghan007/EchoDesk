#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
work=$(mktemp -d "${TMPDIR:-/tmp}/echo-ax.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
xcrun clang -fobjc-arc -fblocks -mmacosx-version-min=14.0 -framework AppKit \
  -framework ApplicationServices -framework ScreenCaptureKit -framework CoreImage \
  -framework AVFoundation -framework CoreMedia -framework CoreVideo -framework ImageIO \
  tools/session/chrome-test.m src/window_capture.m src/movie.m -o "$work/probe"
"$work/probe" "$work" "$work/record.mp4"
mkdir -p target/session-check
mv "$work/record.mp4" target/session-check/background-chrome.mp4
