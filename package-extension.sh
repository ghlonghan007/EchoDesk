#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out=${1:-target/Echo Chrome}
mkdir -p "$out"
cp chrome-extension/{manifest.json,popup.html,popup.js,worker.js,stream.html,stream.js} "$out/"
{
  printf '(() => {\nconst perform = '
  cat src/action.js
  printf ';\nconst record = '
  cat src/record.js
  printf ';\n'
  cat chrome-extension/page-end.js
  printf '\n})()\n'
} > "$out/page.js"
