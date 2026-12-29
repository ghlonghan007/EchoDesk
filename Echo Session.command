#!/bin/bash
set -eu
cd "$(dirname "$0")"
if ! id -u echoagent >/dev/null 2>&1; then
  echo "请在 macOS「用户与群组」中添加标准用户，账户名称填 echoagent。"
  echo "只在系统界面设置密码。无需打开屏幕共享。"
  open 'x-apple.systempreferences:com.apple.Users-Groups-Settings.extension'
  read -r -p "账户准备好后，请回到这里按回车继续。按 Ctrl+C 可取消。" response
fi
exec ./tools/session/run.sh --observe echoagent
