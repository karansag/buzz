#!/bin/sh
# BuzzKit's tests: those with a fake server, then those with a private hub.
#   PYTHON=python with the packages of pyproject.toml. Other words go to `swift test`.
set -eu
cd "$(dirname "$0")"
out=$(mktemp)
env -u TMUX "${PYTHON:-python3}" Tests/hub.py >"$out" &
hub=$!
trap 'kill $hub 2>/dev/null && wait $hub || true; rm -f "$out"' EXIT
i=0
until grep -q url "$out"; do
  i=$((i + 1))
  if [ $i -gt 150 ] || ! kill -0 $hub 2>/dev/null; then echo "the private hub did not start" >&2; exit 1; fi
  sleep 0.2
done
BUZZKIT_TEST_HUB=$(sed 's/.*"url": "\([^"]*\)".*/\1/' "$out") swift test "$@"
