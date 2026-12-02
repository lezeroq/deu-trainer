#!/usr/bin/env bash
# Tests tools/deploy/needs-deploy.sh on a throw-away repository (part of `make test`).
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/needs-deploy.sh"
repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
cd "$repo"
git init -q
# The throw-away commits must not depend on the machine's git settings (a global commit.gpgsign would ask for a key).
g() { git -c user.name=test -c user.email=test@example.com -c commit.gpgsign=false "$@"; }
commit() {
  for f in "$@"; do
    mkdir -p "$(dirname "$f")"
    echo "$RANDOM" >>"$f"
  done
  g add -A
  g commit -q -m change
  git rev-parse HEAD
}

failed=0
expect() {
  local want=$1 what=$2 got
  shift 2
  got=$("$script" "$@")
  if [[ "$got" == "deploy=$want" ]]; then
    echo "ok  $what: $got"
  else
    echo "FAIL $what: $got (want deploy=$want)"
    failed=1
  fi
}

c0=$(commit app/index.html sets/x.json)
c1=$(commit sets/artsiom-a1-lessons.json data/lessons/artsiom-a1-lessons/examples/sein.json)
expect false "lessons only" "$c0" "$c1"
c2=$(commit sets/artsiom-a1-lessons.json README.md)
expect true "lessons and one other file" "$c1" "$c2"
c3=$(commit app/js/app.js)
expect true "app files only" "$c2" "$c3"
expect true "before all zeros (first push)" 0000000000000000000000000000000000000000 "$c3"
expect true "before unknown (force push)" 1234567890abcdef1234567890abcdef12345678 "$c3"
expect true "before empty" "" "$c3"
exit "$failed"
