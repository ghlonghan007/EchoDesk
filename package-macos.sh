#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ "${SKIP_BUILD:-0}" != 1 ]]; then cargo build --locked --release; fi
# Produce importable client snippets for this local build. Never change client settings.
perl -MJSON::PP -MCwd=abs_path -e '
  my $cmd = abs_path("target/release/echo-desktop") or die "missing executable";
  my $json = JSON::PP->new->pretty->canonical;
  open my $out, ">", "target/echo-mcp.json" or die $!;
  print $out $json->encode({mcpServers=>{"echo-pip"=>{command=>$cmd,args=>["--mcp"]}}});
  open my $toml, ">", "target/echo-mcp.toml" or die $!;
  print $toml "[mcp_servers.echo-pip]\ncommand = ",JSON::PP->new->allow_nonref->encode($cmd),"\nargs = [\"--mcp\"]\n";
'
# File providers may attach Finder metadata to .app directories in Documents,
# invalidating their signatures even after successful verification. Keep the
# local runnable build outside that tree. Only the zip and a link live here.
builds="$HOME/Library/Caches/dev.echo.agent.preview/Builds"
mkdir -p "$builds"
stage=$(mktemp -d "$builds/.stage.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/Echo.app"
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
./package-extension.sh "$contents/Resources/Echo Chrome"
cp target/release/echo-desktop "$contents/MacOS/echo-desktop"
cat > "$contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Echo</string>
<key>CFBundleDisplayName</key><string>Echo</string>
<key>CFBundleIdentifier</key><string>dev.echo.agent.preview</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleExecutable</key><string>echo-desktop</string>
<key>CFBundleIconFile</key><string>Echo.icns</string>
<key>CFBundleShortVersionString</key><string>0.10.0</string>
<key>CFBundleVersion</key><string>13</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
PLIST
setdir="target/Echo.iconset"
mkdir -p "$setdir"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" icons/icon.png --out "$setdir/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size*2))" "$((size*2))" icons/icon.png --out "$setdir/icon_${size}x${size}@2x.png" >/dev/null
done
# Pack PNG variants into the standard ICNS container.
perl -e '
    use strict;
    my @tags=qw(icp4 ic11 icp5 ic12 ic07 ic13 ic08 ic14 ic09 ic10);
    my $data="";
    for my $size (16,32,128,256,512) {
        for my $suffix ("",q(@2x)) {
            open my $f, "<:raw", "$ARGV[0]/icon_${size}x${size}$suffix.png" or die $!;
            local $/;
            my $png=<$f>;
            $data.=pack("a4N",shift @tags,8+length($png)).$png;
        }
    }
    print pack("a4N","icns",length($data)+8), $data;
' "$setdir" > "$contents/Resources/Echo.icns"
plutil -lint "$contents/Info.plist"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict --verbose=2 "$app"
archive="target/Echo-macOS-$(uname -m).zip"
ditto -c -k --keepParent --norsrc "$app" "$archive"
verify_dir="$stage/extracted"
ditto -x -k "$archive" "$verify_dir"
codesign --verify --strict --verbose=2 "$verify_dir/Echo.app"
digest=$(shasum -a 256 "$archive" | cut -d ' ' -f 1)
local_app="$builds/$digest/Echo.app"
mkdir -p "$builds/$digest"
if [[ ! -e "$local_app" ]]; then
  mv "$verify_dir/Echo.app" "$local_app"
fi
codesign --verify --strict "$local_app"
mkdir -p target/package
link=target/package/Echo.app
if [[ -L "$link" ]]; then
  unlink "$link"
elif [[ -e "$link" ]]; then
  # Keep any previous standalone bundle recoverable during the migration.
  mv "$link" "$(mktemp -d target/package/previous.XXXXXXXX)/Echo.app"
fi
ln -s "$local_app" "$link"
codesign --verify --strict --verbose=2 "$link"
echo "Ready: $archive"
echo "Ready: $link"
