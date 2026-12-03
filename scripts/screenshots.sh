#!/bin/sh
# docs/mockups/*.html を headless Chrome で PNG にする（docs/screenshots/）。
# 先に node scripts/render-mockups.js で HTML を作っておく。
#   CHROME=/path/to/chrome sh scripts/screenshots.sh   # Chrome の場所が違うとき
set -eu
cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
mkdir -p docs/screenshots

shot() {
  # $1: 名前（拡張子なし） $2: 幅 $3: 高さ
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 \
    --window-size="$2,$3" --screenshot="$PWD/docs/screenshots/$1.png" \
    "file://$PWD/docs/mockups/$1.html" >/dev/null 2>&1
  echo "docs/screenshots/$1.png"
}

shot 01-slack-message 1036 1000
shot 02-chatwork-message 1036 870
shot 03-list-sheet 1682 870
