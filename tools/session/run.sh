#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
mode=${1:---self-test}
name=${2:-echoagent}
host=$(id -u)
case "$mode" in
  --check|--self-test|--check-package) ;;
  --observe)
    if [[ ! "$name" =~ ^[A-Za-z][A-Za-z0-9_-]*$ ]] ||
       ! dscl . -read "/Users/$name" UniqueID >/dev/null 2>&1; then
      echo "未找到本机标准账户 ${name}。需要在「系统设置 → 用户与群组」中创建后才能测试。"
      exit 2
    fi
    agent=$(id -u "$name")
    if [[ "$agent" == "$host" || "$agent" -lt 500 || " $(id -G "$name") " == *" 80 "* ]]; then
      echo '第二个账户必须是与当前用户不同的标准用户。'
      exit 2
    fi
    ;;
  *) echo "用法：$0 [--check | --self-test | --check-package | --observe [账户短名称]]"; exit 2 ;;
esac
work=$(mktemp -d "${TMPDIR:-/tmp}/echo-session.XXXXXXXX")
shared=''
cleanup() {
  if [[ -n "$shared" ]]; then
    rm -rf "$shared"
  fi
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
exe="$work/SessionLab"
xcrun swiftc -warnings-as-errors tools/session/{Lab,main}.swift -o "$exe"
case "$mode" in
  --check)
    "$exe" --check
    if id -u "$name" >/dev/null 2>&1; then echo "测试账户已存在"; else echo "未发现测试账户 $name"; fi
    for ip in 127.0.0.1 ::1; do
      if nc -G 2 -z "$ip" 5900 2>/dev/null; then
        echo "$ip 端口 5900 可连接，尚未验证服务类型"
      else
        echo "$ip 端口 5900 未连接"
      fi
    done
    exit 0 ;;
  --self-test)
    "$exe" --self-test "$work/session.sock"
    exit 0 ;;
  --observe)
    shared=$(mktemp -d /Users/Shared/EchoLab.XXXXXXXX)
    root="$shared" ;;
  --check-package)
    shared=$(mktemp -d /Users/Shared/EchoLab.XXXXXXXX)
    root="$shared"
    agent="$host" ;;
esac
app="$root/Echo Session.app"
mkdir -p "$app/Contents/MacOS"
cp "$exe" "$app/Contents/MacOS/SessionLab"
cat > "$app/Contents/Info.plist" <<PLIST
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>dev.echo.agent.sessionlab</string>
<key>CFBundleExecutable</key><string>SessionLab</string>
<key>CFBundleName</key><string>Echo Session</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
<key>NSPrincipalClass</key><string>NSApplication</string>
<key>EchoHost</key><integer>$host</integer>
<key>EchoAgent</key><integer>$agent</integer>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign -s - --force --timestamp=none "$app"
codesign --verify --strict --verbose=2 "$app"
if [[ "$mode" == --check-package ]]; then
  "$app/Contents/MacOS/SessionLab" --self-test "$shared/session.sock"
  exit 0
fi
chmod -R a+rX "$app"
chmod 755 "$shared"
echo "1. 保持当前用户登录，使用快速用户切换登录 ${name}。"
echo "2. 在访达按 ⇧⌘G 输入 /Users/Shared，打开以下应用。"
echo "   $app"
echo "3. 看见「Echo 已就绪」后切回原用户。不要注销。"
echo "4. 观察 5 次回传。按 Ctrl+C 可以结束观察并清理临时程序。"
"$exe" --observe "$shared/session.sock" "$agent"
