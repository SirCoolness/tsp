#!/usr/bin/env bash
# Builds the JetBrains plugin in a throwaway container and writes dist/tsp-jetbrains-<version>.zip.
# Usage: editors/jetbrains/build.sh [build|verify|test|all]   (needs docker and the network)
#   build   buildPlugin: the zip (default)
#   verify  buildPlugin, then verifyPlugin against the IDEs in build.gradle.kts
#   test    builds tsp-lsp from this repo in a Go container, then the plugin's tests against it
#   all     build, verify and test
# Gradle's cache lives in the docker volume tsp-jetbrains-gradle, so a second run skips the IDE downloads.
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
mode="${1:-build}"
version="$(sed -n 's/^pluginVersion = //p' "$repo/editors/jetbrains/gradle.properties")"
gradle_image="gradle:9.9.4-jdk21"
go_image="golang:1.24"
mkdir -p "$repo/dist"

tasks=(buildPlugin)
case "$mode" in
    build) ;;
    verify) tasks+=(verifyPlugin) ;;
    test) tasks=(test) ;;
    all) tasks+=(verifyPlugin test) ;;
    *) echo "unknown mode: $mode" >&2; exit 2 ;;
esac

bin_mount=()
if [[ " ${tasks[*]} " == *" test "* ]]; then
    bin="$(mktemp -d)"
    trap 'rm -rf "$bin"' EXIT
    docker run --rm -v "$repo:/repo:ro" -v "$bin:/out" -e HOME=/tmp -e GOFLAGS=-buildvcs=false "$go_image" \
        bash -c "cp -r /repo /tmp/src && cd /tmp/src && go build -o /out/tsp-lsp ./cmd/tsp-lsp && chown $(id -u):$(id -g) /out/tsp-lsp"
    bin_mount=(-v "$bin:/bin-tsp:ro" -e TSP_TEST_BINARY=/bin-tsp/tsp-lsp)
fi

docker run --rm -v "$repo:/repo:ro" -v "$repo/dist:/out" -v tsp-jetbrains-gradle:/home/gradle/.gradle -e GRADLE_USER_HOME=/home/gradle/.gradle \
    "${bin_mount[@]}" "$gradle_image" bash -c "
    set -e
    mkdir -p /tmp/w/editors && cp -r /repo/grammar /tmp/w/ && cp -r /repo/editors/jetbrains /tmp/w/editors/
    rm -rf /tmp/w/editors/jetbrains/build /tmp/w/editors/jetbrains/.gradle
    cd /tmp/w/editors/jetbrains
    status=0
    gradle --no-daemon --console=plain ${tasks[*]} || status=\$?
    if [ \$status -eq 0 ] && [ -f build/distributions/tsp-jetbrains-$version.zip ]; then
        cp build/distributions/tsp-jetbrains-$version.zip /out/ && chown $(id -u):$(id -g) /out/tsp-jetbrains-$version.zip
    fi
    if [ -d build/reports/pluginVerifier ]; then
        rm -rf /out/jetbrains-verifier && cp -r build/reports/pluginVerifier /out/jetbrains-verifier && chown -R $(id -u):$(id -g) /out/jetbrains-verifier
    fi
    exit \$status"
if [[ "$mode" != test ]]; then
    echo "wrote dist/tsp-jetbrains-$version.zip"
fi
