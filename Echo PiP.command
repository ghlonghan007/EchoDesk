#!/bin/bash
# Launch the signed application with a separate preview data directory.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"
exe=target/release/echo-desktop
app=target/package/Echo.app
if [[ ! -x "$exe" || Cargo.toml -nt "$exe" ]]; then
  cargo build --locked --release
fi
if [[ ! -x "$app/Contents/MacOS/echo-desktop" || "$exe" -nt "$app/Contents/MacOS/echo-desktop" ]] ||
   ! codesign --verify --strict "$app" 2>/dev/null; then
  SKIP_BUILD=1 ./package-macos.sh
fi
app=$(cd "$app" && pwd -P)
codesign --verify --strict "$app"
if [[ "${1:-}" == --check ]]; then
  printf '%s\n' "$app"
  exit 0
fi
exec /usr/bin/open -n --env ECHO_ISOLATED=1 \
  --env "ECHO_DATA_DIR=$HOME/Library/Application Support/dev.echo.agent.preview-chrome" "$app"
