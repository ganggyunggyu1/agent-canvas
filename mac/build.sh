#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
root="$(cd .. && pwd -P)"
live="$(cd ../.. && pwd -P)/live"
if [[ -d "$live" ]]; then root="$live"; fi
if [[ ${1:-} == --print-root ]]; then printf '%s\n' "$root"; exit 0; fi
app="작업 화면.app"
dir="$app/Contents"
mkdir -p "$dir/MacOS" "$dir/Resources"
printf %s "$root" > "$dir/Resources/root.txt"
cp ../public/PretendardVariable.woff2 "$dir/Resources/"
cat > "$dir/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Canvas</string>
<key>CFBundleName</key><string>작업 화면</string>
<key>CFBundleIdentifier</key><string>local.agent-canvas</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
swiftc -O App.swift Alerts.swift Canvas.swift Events.swift Panel.swift Services.swift Snapshot.swift -o "$dir/MacOS/Canvas"
codesign --force --sign - "$app"
clang -fobjc-arc -fblocks -Os -framework Cocoa vdisplay.m -o agent-desk
swiftc -O tidy.swift -o agent-tidy
swiftc -O front.swift -o front
swiftc -O refocus.swift -o refocus
du -sh "$app" agent-desk agent-tidy
