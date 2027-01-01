#!/bin/bash
set -euo pipefail
curl --fail --silent --show-error --location --retry 2 --max-time 60 \
  https://github.com/yonaskolb/XcodeGen/releases/download/2.49.1/xcodegen.zip -o "$RUNNER_TEMP/gen.zip"
echo "85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b  $RUNNER_TEMP/gen.zip" | shasum -a 256 -c -
unzip -q "$RUNNER_TEMP/gen.zip" -d "$RUNNER_TEMP"
"$RUNNER_TEMP/xcodegen/bin/xcodegen" generate
