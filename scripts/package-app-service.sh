#!/usr/bin/env bash
set -euo pipefail

output="$(realpath -m "${1:?Usage: bash scripts/package-app-service.sh /path/to/new-release.zip}")"
if [[ -e "$output" ]]; then
  echo 'Choose a new release ZIP path.' >&2
  exit 1
fi

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

npm run build
cp package.json package-lock.json "$stage/"
cp -R dist "$stage/"
mkdir "$stage/server"
for source in server/*.ts; do
  [[ "$source" == *.test.ts ]] || cp "$source" "$stage/server/"
done

(
  cd "$stage"
  npm ci --omit=dev --no-audit --no-fund
  zip -q -r "$output" package.json package-lock.json dist server node_modules
)
