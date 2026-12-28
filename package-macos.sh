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
stage=$(mktemp -d)
app="$stage/Echo.app"
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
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
<key>CFBundleShortVersionString</key><string>0.7.0</string>
<key>CFBundleVersion</key><string>9</string>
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
verify_dir=$(mktemp -d)
ditto -x -k "$archive" "$verify_dir"
codesign --verify --strict --verbose=2 "$verify_dir/Echo.app"
rm -rf "$verify_dir"
mkdir -p target/package
ditto --norsrc --noextattr "$app" target/package/Echo.app
echo "Ready: $archive"
if codesign --verify --strict target/package/Echo.app; then
  echo "Ready: target/package/Echo.app"
else
  echo "Warning: target/package/Echo.app did not pass signature verification; extract the verified zip outside this folder." >&2
fi
