#!/bin/sh
# Sets up a fresh clone, or updates an existing one, and builds the frontend. Needs git and npm.
# Node and pnpm go into .toolchain, in the versions the repo pins, and leave the Mac's own alone.
set -eu
cd "$(dirname "$0")/../.."
command -v npm >/dev/null || {
  echo "npm is missing. Install Node first: brew install node" >&2
  exit 1
}
pinned() { sed -n "s/.*\"$1\": \"$2\([0-9.]*\)\".*/\1/p" package.json | head -1; }
mkdir -p .toolchain
echo '*' >.toolchain/.gitignore
npm install --prefix .toolchain --no-audit --no-fund --silent \
  "node@$(pinned node)" "pnpm@$(pinned packageManager pnpm@)"
PATH="$PWD/.toolchain/node_modules/.bin:$PATH"
export PATH
# Only what the web app needs, not Electron or React Native.
CI=1 pnpm install --frozen-lockfile --filter "@t3tools/web..." --filter "@t3tools/monorepo"
exec scripts/custom-ui/build.sh
