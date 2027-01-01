#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
base=target/live
mkdir -p "$base"
if [[ ! -x "$base/venv/bin/python" || ! -f "$base/.installed" || live/requirements.txt -nt "$base/.installed" ]]; then
  command -v uv >/dev/null || { echo '首次安装需要 uv，请先安装 uv。'; exit 1; }
  uv venv --allow-existing --python 3.13 "$base/venv"
  uv pip install --python "$base/venv/bin/python" -r live/requirements.txt
  touch "$base/.installed"
fi
if [[ ! -f "$base/model/tokens.txt" ]]; then
  name=sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23
  echo '正在准备本地流式中文语音模型…'
  curl -fL --retry 2 "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$name.tar.bz2" -o "$base/zh.tar.bz2"
  echo "2cbd71b640d9c37d3784f29367333a4577b0398b62e9deeed418170b081cba8b  $base/zh.tar.bz2" | shasum -a 256 -c -
  tar -xjf "$base/zh.tar.bz2" -C "$base"
  mv "$base/$name" "$base/model"
fi
if [[ "${1:-}" == "--chrome" || "${1:-}" == "--test" ]]; then
  exec "$base/venv/bin/python" -B live/server.py "$@"
fi
if [[ ! -f "$base/voice.onnx" ]]; then
  echo '正在准备本地说话人模型…'
  curl -fL --retry 2 https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx -o "$base/voice.part"
  echo "e6af4d4c444f3dab01d991bb9b7d5af98eb979e329f6c8880a19d5553561ed25  $base/voice.part" | shasum -a 256 -c -
  mv "$base/voice.part" "$base/voice.onnx"
fi
exe='live/embedded/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
if [[ ! -x "$exe" ]]; then
  npm --prefix live/embedded ci --no-audit --no-fund
  node -p "require('./live/embedded/node_modules/electron')"
fi
exec "$exe" "$PWD/live/embedded" "$@"
