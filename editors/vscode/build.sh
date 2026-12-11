#!/usr/bin/env bash
# Builds the extension's .vsix in a throwaway container: dist/tsp-vscode-<version>.vsix, from the
# repo root (the release pipeline runs every editors/*/build.sh and attaches what lands in dist/).
set -euo pipefail
ext="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$ext/../.." && pwd)"
version="$(sed -n 's/^    "version": "\(.*\)",$/\1/p' "$ext/package.json")"
mkdir -p "$repo/dist"
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp/h -e npm_config_update_notifier=false \
    -v "$repo:/repo:ro" -v "$repo/dist:/dist" node:22-bookworm bash -c '
        set -e
        mkdir -p /tmp/h /tmp/repo/editors
        cp -r /repo/grammar /tmp/repo/
        tar -C /repo/editors -c --exclude=vscode/node_modules --exclude=vscode/.vscode-test --exclude=vscode/out \
            --exclude=vscode/dist --exclude=vscode/syntaxes --exclude="*.vsix" vscode | tar -C /tmp/repo/editors -x
        cd /tmp/repo/editors/vscode
        npm ci --no-audit --no-fund --loglevel=error
        npm run -s build
        npx vsce package --no-dependencies -o "/dist/tsp-vscode-$1.vsix"
    ' _ "$version"
echo "$repo/dist/tsp-vscode-$version.vsix"
