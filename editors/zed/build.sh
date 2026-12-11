#!/usr/bin/env bash
# Builds and checks the Zed extension in a throwaway rust container, and writes
# dist/tsp-zed-<version>.tar.gz: the built extension dir (README.md, Install).
#
# In the container:
#   1. zed-extension (the CLI Zed's registry packages extensions with) compiles the Rust
#      extension to wasm32-wasip2, compiles both grammars with wasi-sdk, loads them, and
#      parses every query in languages/ against them
#   2. the tree-sitter CLI runs every query over the examples (.tsp and .tspx)
#   3. extension.toml, LICENSE, languages/, the built extension.wasm and grammars/*.wasm go into the tarball
#
# The grammars are fetched from this clone's own git dir, so the build needs no GitHub access.
# The container is linux/amd64 because zed-extension ships for x86-64 Linux only: an ARM host
# needs emulation (binfmt/QEMU, as Docker Desktop has). Downloads (the two CLIs, wasi-sdk, crates)
# are cached in dist/.cache.
set -euo pipefail

zed_dir="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$zed_dir/../.." && pwd)"
git_dir="$(cd "$root" && cd "$(git rev-parse --git-common-dir)" && pwd)"
version="$(sed -n 's/^version = "\(.*\)"/\1/p' "$zed_dir/extension.toml" | head -1)"
image="${TSP_ZED_RUST_IMAGE:-rust:1-bookworm}"

mkdir -p "$root/dist/.cache"
[[ -f "$root/dist/.gitignore" ]] || echo '*' > "$root/dist/.gitignore"

exec docker run --rm --platform linux/amd64 --memory "${TSP_ZED_MEMORY:-6g}" \
    -e VERSION="$version" -e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
    -v "$root:/repo:ro" -v "$git_dir:/src.git:ro" -v "$root/dist:/out" \
    "$image" bash -euo pipefail -c '
cache=/out/.cache
export CARGO_HOME=$cache/cargo
mkdir -p $cache/bin $cache/cargo
git config --global --add safe.directory "*"
git config --global uploadpack.allowAnySHA1InWant true

zed_cli_sha=9ee3c503a4bbbc6b4a0f8a789acca4871d773223
ts_version=v0.27.2
if [[ ! -x $cache/bin/zed-extension-$zed_cli_sha ]]; then
    curl -sfL -o $cache/bin/zed-extension-$zed_cli_sha \
        https://zed-extension-cli.nyc3.digitaloceanspaces.com/$zed_cli_sha/x86_64-unknown-linux-gnu/zed-extension
    chmod +x $cache/bin/zed-extension-$zed_cli_sha
fi
if [[ ! -x $cache/bin/tree-sitter-$ts_version ]]; then
    curl -sfL https://github.com/tree-sitter/tree-sitter/releases/download/$ts_version/tree-sitter-linux-x64.gz \
        | gunzip > $cache/bin/tree-sitter-$ts_version
    chmod +x $cache/bin/tree-sitter-$ts_version
fi
ts=$cache/bin/tree-sitter-$ts_version
rustup target add wasm32-wasip2 >/dev/null 2>&1

echo "== tspx highlights start with the shared part of tsp highlights"
shared=$(sed "/^; TSP only/,\$d" /repo/editors/zed/languages/tsp/highlights.scm)
head -c ${#shared} /repo/editors/zed/languages/tspx/highlights.scm | cmp -s - <(printf %s "$shared") \
    || { echo "languages/tspx/highlights.scm has drifted from languages/tsp/highlights.scm"; exit 1; }

echo "== zed-extension: build, load grammars, parse queries"
built=/work/built
mkdir -p /work && cp -r /repo/editors/zed $built
rm -rf $built/target $built/grammars $built/extension.wasm
sed -i "s|^repository = \"https://github.com/SirCoolness/tsp\"|repository = \"file:///src.git\"|" $built/extension.toml
grep -q "file:///src.git" $built/extension.toml
RUST_LOG=info $cache/bin/zed-extension-$zed_cli_sha \
    --source-dir $built --scratch-dir $cache/zed-scratch --output-dir /work/pkg 2>&1 \
    | grep -v -E "^\s*(Compiling|Downloaded|Downloading) " | tail -25
echo "packaged: $(tar tzf /work/pkg/archive.tar.gz | wc -l) files"; cat /work/pkg/manifest.json; echo

echo "== tree-sitter $ts_version: every query over the examples"
mkdir -p /tmp/ts && export HOME=/tmp/ts
cp -r /repo/tree-sitter-tsp /work/tree-sitter-tsp
mapfile -t tsp_files < <(find /repo/examples /repo/corpus -name "*.tsp" | sort)
mapfile -t tspx_files < <(find /repo/examples /repo/corpus -name "*.tspx" | sort)
failures=0
check() {
    local lang=$1 grammar=$2; shift 2
    for q in /repo/editors/zed/languages/$lang/*.scm; do
        if out=$($ts query --grammar-path "$grammar" "$q" "$@" 2>&1); then
            echo "ok   $lang/$(basename $q): $# files, $(grep -c "capture:" <<<"$out") captures"
        else
            echo "FAIL $lang/$(basename $q)"; grep -v "capture:\|pattern:\|^/repo" <<<"$out" | head -5
            failures=$((failures + 1))
        fi
    done
    local errors
    errors=$($ts parse --grammar-path "$grammar" --quiet "$@" 2>&1 | grep -c "ERROR\|MISSING" || true)
    echo "     $lang: $# files parsed, $errors with parse errors"
}
check tsp /work/tree-sitter-tsp "${tsp_files[@]}"
check tspx /work/tree-sitter-tsp/tspx "${tspx_files[@]}"
(( failures == 0 )) || { echo "$failures query files failed"; exit 1; }

echo "== tarball: the built extension, with no Cargo.toml so Zed loads extension.wasm as is"
pkg=/work/pkg/tsp-zed-$VERSION
mkdir -p $pkg/grammars
cp /repo/editors/zed/extension.toml /repo/editors/zed/README.md /repo/editors/zed/LICENSE $built/extension.wasm $pkg/
cp -r /repo/editors/zed/languages $pkg/
cp $built/grammars/*.wasm $pkg/grammars/
tar czf /out/tsp-zed-$VERSION.tar.gz -C /work/pkg tsp-zed-$VERSION
chown -R $HOST_UID:$HOST_GID /out
ls -l /out/tsp-zed-$VERSION.tar.gz
tar tzf /out/tsp-zed-$VERSION.tar.gz | grep -v /$ | sort
'
