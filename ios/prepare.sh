#!/bin/sh
# The iOS app's Xcode project, on a Mac (or Codemagic): the 1024 px App Store icon and
# ios/HejWislaGol.xcodeproj from project.yml (XcodeGen). Neither is in git. See ios/README.md.
#
#   sh ios/prepare.sh
set -eu
cd "$(dirname "$0")"

# App icon: ios/icon-1024.png when there is one (a sharper picture for the App Store: 1024 x 1024 PNG,
# no transparency), else the game's own icon scaled up (public/assets/brand/icon-512.png, RGB).
ICON=HejWislaGol/Assets.xcassets/AppIcon.appiconset/icon-1024.png
if [ -f icon-1024.png ]; then
  cp icon-1024.png "$ICON"
else
  sips -s format png -z 1024 1024 ../public/assets/brand/icon-512.png --out "$ICON" >/dev/null
fi

command -v xcodegen >/dev/null 2>&1 || brew install xcodegen
xcodegen generate --spec project.yml
