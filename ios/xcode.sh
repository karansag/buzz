#!/bin/bash
# Select a release explicitly. The newest Xcode symlink can point at an RC.
set -eu
export DEVELOPER_DIR=/Applications/Xcode_27.2.app/Contents/Developer
version=$(xcodebuild -version)
sdk=$(xcrun --sdk iphoneos --show-sdk-version)
printf '%s\niPhoneOS SDK %s\n' "$version" "$sdk"
[[ "$version" == $'Xcode 27.2\nBuild version 27B52' && "$sdk" == 27.2 ]]
echo "DEVELOPER_DIR=$DEVELOPER_DIR" >> "$GITHUB_ENV"
