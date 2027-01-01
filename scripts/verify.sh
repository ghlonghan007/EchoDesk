#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

mode="${1:-fast}"

check_synced_copies() {
  echo "==> [1/4] Checking synced JS copies (no symlinks for Windows compatibility)"
  local pairs=(
    "ui/live-rules.js:live/rules.js"
    "ui/live-agent.js:live/embedded/agent.js"
  )
  for pair in "${pairs[@]}"; do
    local src="${pair%%:*}"
    local dst="${pair##*:}"
    if [[ -L "$dst" ]]; then
      echo "ERROR: $dst must be a regular file, not a symlink." >&2
      exit 1
    fi
    if ! cmp -s "$src" "$dst"; then
      echo "ERROR: $dst drifted from $src. Run: cp '$src' '$dst'" >&2
      exit 1
    fi
  done
  echo "OK: live/rules.js and live/embedded/agent.js match ui/ sources."
}

check_openspec() {
  echo "==> [2/4] Validating OpenSpec specs and active changes"
  if command -v openspec >/dev/null 2>&1; then
    openspec validate --all
  else
    echo "WARN: openspec CLI not found in PATH; skipping OpenSpec validation."
  fi
}

check_rust() {
  echo "==> [3/4] Running Rust tests (cargo test --locked)"
  export PATH="$HOME/.cargo/bin:$PATH"
  cargo test --locked
}

check_js_unit() {
  echo "==> [4/4] Running JS unit & offline architecture tests"
  if [[ ! -d tests/node_modules ]]; then
    echo "NOTE: tests/node_modules not installed yet; skipping JS/Playwright tests."
    echo "      Run once to enable: npm --prefix tests ci --ignore-scripts"
    return 0
  fi
  npm --prefix tests run unit
  if [[ -f docs/agents/architecture/verify.cjs ]]; then
    node docs/agents/architecture/verify.cjs
  fi
}

case "$mode" in
  fast)
    check_synced_copies
    check_openspec
    check_rust
    check_js_unit
    echo "PASS: verify.sh fast"
    ;;
  ui)
    check_synced_copies
    if [[ ! -d tests/node_modules ]]; then
      echo "ERROR: tests/node_modules missing. Run: npm --prefix tests ci --ignore-scripts" >&2
      exit 1
    fi
    npm --prefix tests run ui
    echo "PASS: verify.sh ui"
    ;;
  build)
    check_synced_copies
    check_openspec
    export PATH="$HOME/.cargo/bin:$PATH"
    cargo test --locked --release
    ./package-macos.sh
    echo "PASS: verify.sh build"
    ;;
  *)
    echo "Usage: ./scripts/verify.sh [fast|ui|build]" >&2
    exit 2
    ;;
esac
