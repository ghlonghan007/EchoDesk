#!/bin/bash
# Reuse the per-user Python environment and models without starting Electron.
set -euo pipefail
cd "$(dirname "$0")/../.."
dest="$HOME/Library/Application Support/dev.echo.live.runtime"
mkdir -p "$dest/live/workspace" "$dest/live/embedded" "$dest/target/live"
if [[ ! -x "$dest/target/live/venv/bin/python" ]];then
  ditto target/live/venv "$dest/target/live/venv"
fi
for asset in model sensevoice voice.onnx; do
  if [[ -e "target/live/$asset" && ! -e "$dest/target/live/$asset" ]]; then
    ditto "target/live/$asset" "$dest/target/live/$asset"
  fi
done
test -x "$dest/target/live/venv/bin/python"
test -s "$dest/target/live/model/tokens.txt"
test -s "$dest/target/live/voice.onnx"
if [[ ! -f live/workspace/node_modules/playwright-core/package.json ]]; then
  npm --prefix live/workspace ci --ignore-scripts --no-audit --no-fund
fi
cp live/{asr_stdio,refine,speakers,server}.py "$dest/live/"
cp live/embedded/room.cjs "$dest/live/embedded/"
cp live/workspace/{browser.cjs,package.json,package-lock.json} "$dest/live/workspace/"
ditto live/workspace/node_modules "$dest/live/workspace/node_modules"
