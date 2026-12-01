#!/usr/bin/env bash
set -euo pipefail

design_dir="$(cd "$(dirname "$0")" && pwd)"
public_dir="$design_dir/../public"
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

mkdir -p "$public_dir"

"$chrome" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --user-data-dir="$work_dir/profile" --window-size=1200,630 \
  --screenshot="$public_dir/og.png" "file://$design_dir/og.html"

for size in 16 32 48; do
  "$chrome" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --user-data-dir="$work_dir/profile" --window-size=$size,$size \
    --default-background-color=00000000 \
    --screenshot="$work_dir/icon-$size.png" "file://$design_dir/favicon-$size.html"
done

python3 "$design_dir/make_ico.py" "$public_dir/favicon.ico" "$work_dir/icon-16.png" "$work_dir/icon-32.png" "$work_dir/icon-48.png"
cp "$design_dir/icon.svg" "$public_dir/icon.svg"

sips -g pixelWidth -g pixelHeight "$public_dir/og.png"
