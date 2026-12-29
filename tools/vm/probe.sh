#!/bin/bash
set -euo pipefail
umask 077
source_dir="$(cd "$(dirname "$0")" && pwd)"
if [[ "$(uname -m)" != arm64 || "$(sysctl -n kern.hv_support)" != 1 ]]; then
  echo "FAIL host: requires Apple Silicon and hardware virtualization" >&2
  exit 1
fi
linux=0
if [[ $# -eq 2 && "$1" == --linux && -f "$2" ]]; then
  linux=1
elif [[ $# -gt 1 || ( $# -eq 1 && ( "$1" != *.ipsw || ! -f "$1" ) ) ]]; then
  echo "Usage: $0 [local.ipsw | --linux linux.deb]" >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/echo-vm.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
if [[ $linux == 1 ]]; then
  # Debian arm64 6.12.117-1. Verify the exact archive before extracting any files.
  cp "$2" "$work/linux.deb"
  (
    cd "$work"
    echo '73805585385c78e048e63fdfba66da36bab724c2cdebd96a3055a8a4f1ae287a  linux.deb' | shasum -a 256 -c -
    bsdtar -xOf linux.deb data.tar.xz | bsdtar -xf - --include='./boot/vmlinuz-*' --include='*/uinput.ko.xz' --include='*/evdev.ko.xz'
    mv boot/vmlinuz-* Image
  )
  set -- --linux "$work/Image"
  mkdir -p "$work/root"/{dev,sys}
  input="$work/usr/lib/modules/6.12.117+deb13-arm64/kernel/drivers/input"
  xz -dc "$input/misc/uinput.ko.xz" > "$work/root/uinput.ko"
  xz -dc "$input/evdev.ko.xz" > "$work/root/evdev.ko"
  GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -o "$work/root/init" "$source_dir/guest_linux.go"
  (cd "$work/root" && printf '%s\n' dev sys init evdev.ko uinput.ko | cpio -o -H newc > "$work/initrd")
fi
cat > "$work/entitlements.plist" <<'PLIST'
<plist version="1.0"><dict>
<key>com.apple.security.virtualization</key><true/>
</dict></plist>
PLIST
xcrun swiftc -parse-as-library -target arm64-apple-macos13 "$source_dir/Probe.swift" -o "$work/probe"
codesign --force --sign - --entitlements "$work/entitlements.plist" "$work/probe"
codesign --verify --strict "$work/probe"
"$work/probe" "$work" "$@"
