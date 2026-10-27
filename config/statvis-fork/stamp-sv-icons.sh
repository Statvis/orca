#!/usr/bin/env bash
# Stamps the SV badge onto every macOS app icon in place. Run before packaging a Statvis fork build.
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/../.." && pwd)"
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

swiftc -O "$repo_root/config/statvis-fork/stamp-sv-icon.swift" -o "$work_dir/stamp-sv-icon"

for icon in resources/build/icon.png resources/icon.png resources/icon-dev.png \
  resources/app-icons/orca-blue.png resources/app-icons/orca-watercolor.png; do
  "$work_dir/stamp-sv-icon" "$repo_root/$icon" "$repo_root/$icon"
done

iconset="$work_dir/icon.iconset"
mkdir "$iconset"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$repo_root/resources/build/icon.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" "$repo_root/resources/build/icon.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$repo_root/resources/build/icon.icns"

# Why: macOS 26+ draws CFBundleIconName from Assets.car over icon.icns, so rebuild it from the stamped PNG.
# A classic AppIcon set (flat style) compiles on any Xcode, unlike upstream's Icon Composer source.
appiconset="$work_dir/Assets.xcassets/icon.appiconset"
mkdir -p "$appiconset" "$work_dir/car"
images=""
for size in 16 32 128 256 512; do
  for scale in 1 2; do
    file="icon_${size}x${size}@${scale}x.png"
    sips -z $((size * scale)) $((size * scale)) "$repo_root/resources/build/icon.png" --out "$appiconset/$file" >/dev/null
    images+="${images:+,}{\"idiom\":\"mac\",\"size\":\"${size}x${size}\",\"scale\":\"${scale}x\",\"filename\":\"$file\"}"
  done
done
printf '{"images":[%s],"info":{"author":"xcode","version":1}}\n' "$images" >"$appiconset/Contents.json"
printf '{"info":{"author":"xcode","version":1}}\n' >"$work_dir/Assets.xcassets/Contents.json"
xcrun actool --compile "$work_dir/car" --platform macosx --minimum-deployment-target 13.4 \
  --app-icon icon --output-partial-info-plist "$work_dir/car/partial.plist" \
  "$work_dir/Assets.xcassets" >/dev/null
if ! xcrun assetutil --info "$work_dir/car/Assets.car" | grep -q '"Name" : "icon"'; then
  echo "::error::Rebuilt Assets.car has no 'icon' asset; the app would ship the unstamped Orca icon." >&2
  exit 1
fi
cp "$work_dir/car/Assets.car" "$repo_root/resources/build/Assets.car"
echo "Stamped SV badge onto macOS app icons."
