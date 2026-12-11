#!/usr/bin/env bash
# Runs the corpus against the TextMate grammars under Shiki, in a throwaway node container: scripts/test's images have no
# npm packages. Copies this repo's corpus, grammar and site into the container, installs shiki there (or uses
# SHIKI_MODULES, a node_modules folder with shiki in it, to skip the install), and runs run-shiki.mjs.
# Usage: corpus/shiki-check.sh   (needs docker; the install needs the network)
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
mounts=(-v "$repo:/repo:ro")
install='npm install --silent --no-audit --no-fund --prefix /tmp/run shiki@3 >/dev/null'
if [[ -n "${SHIKI_MODULES:-}" ]]; then
    mounts+=(-v "$SHIKI_MODULES:/deps/node_modules:ro")
    install='ln -s /deps/node_modules /tmp/run/node_modules'
fi
exec docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp "${mounts[@]}" node:22-slim bash -c "
    set -e
    mkdir -p /tmp/run/repo && cp -r /repo/corpus /repo/grammar /repo/site /tmp/run/repo/
    $install
    ln -s /tmp/run/node_modules /tmp/run/repo/corpus/node_modules
    node /tmp/run/repo/corpus/run-shiki.mjs"
