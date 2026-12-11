#!/usr/bin/env bash
# Builds, tests and packages the extension in throwaway containers; nothing runs on the host.
# Usage: scripts/docker.sh build | test [stub,real] | shell   (the .vsix: ../build.sh)
#   build:   npm ci, the grammars and dist/extension.js
#   test:    build, then the suites in VS Code under Xvfb. `real` builds tsp from cmd/tsp (of
#            TSP_SRC, a source tree, when set) in a Go container and runs the examples against it,
#            with screenshots in editors/vscode/out/shots
# TSP_EDITOR=<path inside the container> runs the suites in another editor (VSCodium, Cursor).
set -euo pipefail
ext="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$ext/../.." && pwd)"
image="tsp-vscode-test:$(sha256sum "$ext/test/Dockerfile" | cut -c1-12)"
docker image inspect "$image" >/dev/null 2>&1 || docker build -q -t "$image" "$ext/test" >/dev/null

run() {
    docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp/h -e npm_config_update_notifier=false \
        -e TSP_SUITES -e TSP_EDITOR -e TSP_THEME -e TSP_VSCODE_VERSION \
        -v "$repo:/repo" -v "$ext/.vscode-test:/repo/editors/vscode/.vscode-test" -w /repo/editors/vscode "$@"
}
mkdir -p "$ext/.vscode-test" "$ext/out"

build='mkdir -p /tmp/h && npm ci --no-audit --no-fund --loglevel=error && npm run -s build && npx tsc --noEmit -p .'
case "${1:-test}" in
    build) run "$image" bash -c "$build" ;;
    test)
        export TSP_SUITES="${2:-${TSP_SUITES:-stub,real}}"
        if [[ "$TSP_SUITES" == *real* ]]; then
            src="${TSP_SRC:-$repo}"
            [[ -d "$src/cmd/tsp" ]] || { echo "no cmd/tsp in $src: set TSP_SRC to a tree with the tsp binary" >&2; exit 2; }
            docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp/h -e GOCACHE=/tmp/go-cache -e GOPATH=/tmp/go -e GOFLAGS=-buildvcs=false \
                -v "$src:/src:ro" -v "$ext/out:/out" -w /src golang:1.24 go build -o /out/tsp ./cmd/tsp
        fi
        shots="shots${TSP_EDITOR:+-$(basename "$TSP_EDITOR")}"
        rm -rf "$ext/out/$shots"
        run -e TSP_BIN=/repo/editors/vscode/out/tsp \
            -e "TSP_SHOTS=/repo/editors/vscode/out/$shots" --shm-size=1g "$image" \
            bash -c "$build && { Xvfb :99 -screen 0 1600x1000x24 -nolisten tcp & } && export DISPLAY=:99 && sleep 1 && node test/run.js" ;;
    shell) run -it "$image" bash ;;
    *) sed -n '2,8p' "$0"; exit 2 ;;
esac
