#!/bin/sh
# Apply docs/elector-2.1/art/app-icon.json to every native app.
# `tauri icon` writes phone icons only into the gitignored src-tauri/gen projects when
# those exist. The build scripts then copy src-tauri/icons over them, which would bring
# the old icon back, so copy the new ones into src-tauri/icons as well.
set -eu
cd "$(dirname "$0")/.."
npx tauri icon docs/elector-2.1/art/app-icon.json
ios=src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset
res=src-tauri/gen/android/app/src/main/res
[ ! -d "$ios" ] || cp "$ios"/AppIcon-*.png src-tauri/icons/ios/
if [ -d "$res" ]; then
  for dir in "$res"/mipmap-*; do
    mkdir -p "src-tauri/icons/android/$(basename "$dir")"
    cp "$dir"/ic_launcher* "src-tauri/icons/android/$(basename "$dir")/"
  done
  cp "$res/values/ic_launcher_background.xml" src-tauri/icons/android/values/
fi
