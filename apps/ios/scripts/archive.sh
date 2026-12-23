#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

if ! sdk=$(xcrun --sdk iphoneos --show-sdk-version 2>/dev/null); then
  echo 'Select a full Xcode installation with the iOS 27.1 SDK or newer.' >&2
  exit 1
fi
ruby -e 'abort "iOS SDK 27.1 or newer required" if Gem::Version.new(ARGV.first) < Gem::Version.new("27.1")' "$sdk"

export LOBSTER_BUILD=public
export BUNDLE_PATH=vendor/bundle
export BUNDLE_FROZEN=true
bundle check || bundle install
bundle exec pod install --deployment
ruby scripts/validate_localizations.rb

archive="$PWD/build/NovaPath-$(date +%Y%m%d-%H%M%S).xcarchive"
xcodebuild archive -workspace Novapath.xcworkspace -scheme Novapath \
  -configuration Release -destination 'generic/platform=iOS' -archivePath "$archive" "$@"

info="$archive/Products/Applications/NovaPath.app/Info.plist"
test "$(plutil -extract CFBundleDisplayName raw -o - "$info")" = NovaPath
plutil -extract UIDeviceFamily json -o - "$info" | ruby -rjson -e \
  'abort "Archive lacks iPad support" unless JSON.parse(STDIN.read).include?(2)'
echo "$archive"
