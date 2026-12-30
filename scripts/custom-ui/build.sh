#!/bin/sh
# Builds the terminal-first frontend into apps/web/dist, which the T3 Code app reloads by itself.
set -eu
cd "$(dirname "$0")/../.."
PATH="$PWD/.toolchain/node_modules/.bin:$PWD/node_modules/.bin:$PATH"
export PATH
# T3 Code compares this with its server. The version comes from the release this branch sits on,
# because commits on top of the tag would otherwise make the build report an older one.
APP_VERSION=$(git describe --tags --abbrev=0 --match 'v[0-9]*' | sed 's/^v//')
export APP_VERSION
cd apps/web
vp build
echo "Built for T3 Code $APP_VERSION: $PWD/dist"
