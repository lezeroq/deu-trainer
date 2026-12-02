#!/usr/bin/env bash
# Does a push need a deploy? Prints "deploy=true" or "deploy=false" (a line for $GITHUB_OUTPUT).
#
# Usage: tools/deploy/needs-deploy.sh <before> <after>   (in a checkout that has the history of both commits)
#
# false only when every file changed between <before> and <after> lies under sets/ or data/lessons/: the owner's
# lessons set, which the app fetches from GitHub with Resync, so the app itself need not be deployed again.
# true when <before> is empty or all zeros (the first push of a branch) or not a commit of this repository (a
# force push replaced it), and for any other changed file.
set -euo pipefail

before=${1:-}
after=${2:?usage: needs-deploy.sh <before> <after>}

answer() {
  echo "deploy=$1"
  exit 0
}

if [[ -z "$before" || "$before" =~ ^0+$ ]]; then
  answer true
fi
if ! git cat-file -e "${before}^{commit}" 2>/dev/null; then
  answer true
fi
if ! changed=$(git diff --name-only "$before" "$after" --); then
  answer true
fi
while IFS= read -r file; do
  case "$file" in
    "") ;;
    sets/* | data/lessons/*) ;;
    *) answer true ;;
  esac
done <<<"$changed"
answer false
