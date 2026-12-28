#!/bin/bash
# Keep the preview and its data separate from the existing Echo workspace.
set -eu
cd "$(dirname "$0")"
if [[ ! -x target/release/echo-desktop || Cargo.toml -nt target/release/echo-desktop ]]; then
  cargo build --locked --release
fi
export ECHO_ISOLATED=1
export ECHO_DATA_DIR="$HOME/Library/Application Support/dev.echo.agent.preview-chrome"
exec ./target/release/echo-desktop
