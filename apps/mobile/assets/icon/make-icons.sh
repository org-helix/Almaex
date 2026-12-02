#!/usr/bin/env bash
# Renders the icon SVGs (this folder) to the PNGs app.json uses. Needs ImageMagick 7 (magick).
set -euo pipefail
cd "$(dirname "$0")"
out=..

# Store icon (iOS, Expo): the full tile. ImageMagick's SVG renderer drops gradients, so the
# tile of helix-study.svg is drawn here: the same gradient in the same rounded square.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
magick -size 1024x1024 xc:none -fill white -draw "roundrectangle 40,40 983,983 212,212" "$tmp/mask.png"
magick -size 1024x1024 gradient:'#322921-#1e1914' "$tmp/mask.png" -alpha off -compose CopyOpacity -composite "$tmp/tile.png"
magick -background none -density 96 glyph.svg -resize 1024x1024 "$tmp/glyph.png"
magick "$tmp/tile.png" "$tmp/glyph.png" -compose Over -composite "$out/icon.png"
magick "$out/icon.png" -resize 48x48 "$out/favicon.png"

# Android adaptive icon: the glyph inside the 66 % safe zone, on the ink background colour.
magick -background none -density 96 glyph.svg -resize 640x640 -gravity center -extent 1024x1024 "$out/android-icon-foreground.png"
# Themed (monochrome) icon: the same shape, one colour.
magick "$out/android-icon-foreground.png" -alpha extract -background white -alpha shape "$out/android-icon-monochrome.png"

# Splash screen: the glyph alone, on the ink background set in app.json.
magick -background none -density 96 glyph.svg -resize 512x512 "$out/splash-icon.png"

echo "icons written to $(cd "$out" && pwd)"
