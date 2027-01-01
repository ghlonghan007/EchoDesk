#!/bin/bash
# Install an isolated per-user runtime and signed launcher. Leave Echo.app untouched.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$HOME/Library/Application Support/dev.echo.live.runtime"
mkdir -p "$root/live/embedded" "$root/target/live/model"
test -x target/live/venv/bin/python
test -x live/embedded/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
cp live/{asr_stdio.py,server.py,speakers.py,refine.py,rules.js} "$root/live/"
cp live/embedded/*.{cjs,js,json,html,css} "$root/live/embedded/"
ditto live/embedded/node_modules/electron/dist/Electron.app "$root/Electron.app"
ditto target/live/venv "$root/target/live/venv"
cp target/live/model/{tokens.txt,encoder-epoch-99-avg-1.int8.onnx,decoder-epoch-99-avg-1.onnx,joiner-epoch-99-avg-1.int8.onnx} "$root/target/live/model/"
cp target/live/voice.onnx "$root/target/live/"
if [[ -f target/live/sensevoice/model.int8.onnx && -f target/live/sensevoice/tokens.txt ]]; then
  mkdir -p "$root/target/live/sensevoice"
  cp target/live/sensevoice/{model.int8.onnx,tokens.txt,LICENSE} "$root/target/live/sensevoice/"
fi
xattr -dr com.apple.FinderInfo "$root/Electron.app" 2>/dev/null || true
codesign --force --deep --sign - "$root/Electron.app"
codesign --verify "$root/Electron.app"

dest="$HOME/Applications/Echo 直播副驾.app"
if [[ -e "$dest" ]]; then
  echo '已存在同名的启动器，保留原文件。'
  exit 0
fi
mkdir -p "$HOME/Applications"
temp=$(mktemp -d "$HOME/Applications/.echo-live.XXXXXX")
trap 'rm -rf "$temp"' EXIT
app="$temp/Echo 直播副驾.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Echo 直播副驾</string>
<key>CFBundleExecutable</key><string>launch</string>
<key>CFBundleIdentifier</key><string>dev.echo.live.launch</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleIconFile</key><string>Echo.icns</string>
</dict></plist>
PLIST
if [[ -f target/package/Echo.app/Contents/Resources/Echo.icns ]]; then
  cp target/package/Echo.app/Contents/Resources/Echo.icns "$app/Contents/Resources/"
fi
cat > "$app/Contents/MacOS/launch" <<'SH'
#!/bin/bash
set -eu
cd "$HOME/Library/Application Support/dev.echo.live.runtime"
args=()
if [[ "${1:-}" =~ ^--verify-room=[0-9]+$ ]]; then
  exec "$PWD/Electron.app/Contents/MacOS/Electron" "$PWD/live/embedded" "$1"
fi
exec "$PWD/Electron.app/Contents/MacOS/Electron" "$PWD/live/embedded"
SH
chmod +x "$app/Contents/MacOS/launch"
codesign -s - "$app"
codesign --verify "$app"
mv "$app" "$dest"
