#!/usr/bin/env bash
# Builds the Sublime Text package in a throwaway container and writes dist/TSP.sublime-package.
# Usage: editors/sublime/build.sh [build|test]   (needs docker; test needs the network)
#   build  the package: package/ plus the repo's grammars as plist .tmLanguage files (default)
#   test   build, then the corpus under Sublime Text's syntax_tests runner (build 4215, its default packages for the
#          embedded languages), with the kind mapping run-shiki.mjs uses; a syntax check of plugin.py, and its binary lookup against fake binaries.
#          The runner's output and the generated tests go to dist/sublime-tests/
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
mode="${1:-build}"
st_build=4215
mkdir -p "$repo/dist"

docker run --rm -v "$repo:/repo:ro" -v "$repo/dist:/out" python:3.12-slim bash -c "
    set -e
    mkdir -p /tmp/pkg && cp -r /repo/editors/sublime/package/. /tmp/pkg/ && cp /repo/editors/sublime/LICENSE /tmp/pkg/
    python3 -I /repo/editors/sublime/tools/to_plist.py /repo/grammar /tmp/pkg
    cd /tmp/pkg && python3 -I -m zipfile -c /out/TSP.sublime-package \$(ls -A)
    chown $(id -u):$(id -g) /out/TSP.sublime-package"
echo "wrote dist/TSP.sublime-package"
[[ "$mode" == build ]] && exit 0
[[ "$mode" == test ]] || { echo "unknown mode: $mode" >&2; exit 2; }

docker run --rm -v "$repo:/repo:ro" -v "$repo/dist:/out" ubuntu:24.04 bash -c "
    set -e
    apt-get update -qq >/dev/null && apt-get install -y -qq curl xz-utils python3 >/dev/null
    cd /tmp
    curl -fsSL https://download.sublimetext.com/st_syntax_tests_build_${st_build}_x64.tar.xz | tar xJ
    st=\$(ls -d /tmp/st*_syntax_tests)
    mkdir -p \$st/Data/Packages && cd \$st/Data/Packages
    curl -fsSL https://github.com/sublimehq/Packages/archive/v${st_build}.tar.gz | tar xz
    mv Packages-${st_build}/*/ . && rm -rf Packages-${st_build}
    find . -name 'syntax_test*' -delete
    mkdir TSP && cd TSP && python3 -I -m zipfile -e /repo/dist/TSP.sublime-package .
    python3 -I /repo/editors/sublime/tools/corpus_check.py gen /repo/corpus tests
    python3 -I -c 'import ast,sys; ast.parse(open(sys.argv[1]).read(), feature_version=(3, 8)); print(\"plugin.py: parses as Python 3.8\")' plugin.py
    python3 -I /repo/editors/sublime/tools/test_plugin.py .
    cd \$st && (./syntax_tests > /tmp/out.txt 2>&1 || true)
    mkdir -p /out/sublime-tests && cp /tmp/out.txt /out/sublime-tests/syntax_tests.txt && cp \$st/Data/Packages/TSP/tests/* /out/sublime-tests/
    chown -R $(id -u):$(id -g) /out/sublime-tests
    python3 -I /repo/editors/sublime/tools/corpus_check.py check /repo/corpus /tmp/out.txt"
