#!/bin/sh
# tsp-install.sh: the checks and copies of INSTALL.md, for macOS, Linux and WSL. A file of each release.
# It lives in the staging folder and keeps its state there. It never asks: `look` reports, `put` writes only
# where nothing is, `replace` moves what is there to a backup first. Every write goes into the record.
# It never runs a tsp it finds: only the binary it has just downloaded and checked.
set -eu
stage=$(cd "$(dirname "$0")" && pwd)
repo=SirCoolness/tsp
data=${XDG_DATA_HOME:-$HOME/.local/share}/tsp

die() { echo "stop: $*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }
note() { echo "$*" >> "$stage/record"; }
sha() { if has sha256sum; then sha256sum "$1"; else shasum -a 256 "$1"; fi | awk '{ print $1 }'; }
names() { awk '{ n = $2; sub(/^\*/, "", n); print n }' "$stage/checksums.txt"; }
listed() { awk -v f="$1" '{ n = $2; sub(/^\*/, "", n) } n == f { print $1 }' "$stage/checksums.txt"; }
full() { case $1 in /*) ;; *) die "not a full path: $1" ;; esac; }

links() {   # each link among a path and the folders above it, below the home folder
    p=$1
    while [ -n "$p" ] && [ "$p" != / ] && [ "$p" != "$HOME" ]; do
        if [ -L "$p" ]; then echo "link: $p"; fi
        p=$(dirname "$p")
    done
}

preflight() {   # this script's own folder, for backups and the record: no link in its path, before the first write
    full "$data"
    found=$({ links "$data/backup"; links "$data/install-record"; } | sort -u)
    [ -z "$found" ] || die "nothing written, this installer's own folder is behind a link. $found"
}

here() {
    os=$(uname -s | tr '[:upper:]' '[:lower:]')
    case $(uname -m) in x86_64 | amd64) arch=amd64 ;; arm64 | aarch64) arch=arm64 ;; *) arch=$(uname -m) ;; esac
    echo "$os $arch"
}

dl() {   # one file of the release into the staging folder
    tag=$(cat "$stage/tag")
    if [ "$(cat "$stage/via")" = gh ]; then
        gh release download "$tag" --repo "$repo" --pattern "$1" --dir "$stage" --clobber
    else
        curl -fsSL -o "$stage/$1" "https://github.com/$repo/releases/download/$tag/$1"
    fi
}

release() {   # release <tag>: fix the release for this install. this script has to be that release's own
    echo "$1" | grep -Eq '^(v[0-9]+\.[0-9]+\.[0-9]+|nightly)$' || die "not a release tag: $1"
    echo "$1" > "$stage/tag"
    echo curl > "$stage/via"
    if ! dl checksums.txt 2>/dev/null; then
        echo gh > "$stage/via"
        dl checksums.txt || die "checksums.txt of $1 can't be downloaded, with curl or with gh"
    fi
    if names | grep -Evq '^[A-Za-z0-9._-]+$'; then die "checksums.txt names a file this script won't fetch"; fi
    if [ "$(listed tsp-install.sh)" != "$(sha "$0")" ]; then
        rm -f "$stage/tag"
        die "this tsp-install.sh is not the one release $1 ships: start a new staging folder from that release's files"
    fi
    names
}

fetch() {   # fetch <pattern>: the one file of the release with that name, downloaded and checked. prints its name
    [ -f "$stage/tag" ] || die "no release chosen yet: release <tag>"
    found=$(names | grep -E "^($1)\$" | sort -u || true)
    [ -n "$found" ] || die "no file in this release matches $1"
    [ "$(echo "$found" | wc -l)" -eq 1 ] || die "more than one file in this release matches $1"
    want=$(listed "$found")
    [ "$(echo "$want" | wc -l)" -eq 1 ] || die "$found is listed more than once in checksums.txt"
    rm -f "$stage/$found"
    if ! dl "$found"; then rm -f "$stage/$found"; die "$found can't be downloaded"; fi
    if [ "$(sha "$stage/$found")" != "$want" ]; then
        rm -f "$stage/$found"
        die "$found fails its checksum: deleted, not installed"
    fi
    echo "$found"
}

unpack() {   # unpack <file> <folder>: only a checked file gets here
    rm -rf "$2"
    mkdir -p "$2"
    case $1 in
    *.zip) unzip -q "$stage/$1" -d "$2" 2>/dev/null || tar -xf "$stage/$1" -C "$2" || die "$1 can't be unpacked here" ;;
    *)
        if tar -tzf "$stage/$1" | grep -Eq '^/|(^|/)\.\.(/|$)'; then die "$1 holds a path outside its folder"; fi
        tar -xzf "$stage/$1" -C "$2"
        ;;
    esac
    if [ -n "$(find "$2" -type l)" ]; then rm -rf "$2"; die "$1 holds a link"; fi
}

get_skill() {   # get skill <artifact>: one harness's skill, with its own INSTALL.md and install.json beside tsp/
    case $1 in claude | agents | cursor | gemini | opencode | windsurf | rules) ;; *) die "no skill artifact called $1" ;; esac
    f=$(fetch "tsp-skill_[A-Za-z0-9.-]+_$1\.tar\.gz")
    s=$stage/skill/$1
    unpack "$f" "$s"
    if [ ! -f "$s/tsp/SKILL.md" ] || [ ! -f "$s/tsp/spec.md" ] || [ ! -f "$s/INSTALL.md" ] || [ ! -f "$s/install.json" ]; then
        rm -rf "$s"
        die "$f is not the skill: it needs INSTALL.md and install.json beside tsp/SKILL.md and tsp/spec.md"
    fi
    echo "skill staged: $1, $(head -n 1 "$s/tsp/VERSION" 2>/dev/null || echo 'with no VERSION')"
    echo "its own steps: $s/INSTALL.md"
}

get_binary() {   # get binary <os> <arch>: the binary a machine of that OS will install, whatever its own CPU says
    f=$(fetch "tsp_[A-Za-z0-9.-]+_$1_$2\.(tar\.gz|zip)")
    unpack "$f" "$stage/bin/$1_$2"
    b=$stage/bin/$1_$2/tsp
    if [ "$1" = windows ]; then b=$b.exe; fi
    if [ ! -f "$b" ]; then rm -rf "$stage/bin/$1_$2"; die "$f holds no tsp"; fi
    echo "$1_$2" > "$stage/bin/use-$1"
    echo "binary staged: $b"
}

staged_binary() {   # the checked binary this machine installs: the one `get binary` last staged for its OS
    set -- $(here)
    use=$(cat "$stage/bin/use-$1" 2>/dev/null || true)
    [ -n "$use" ] && [ -f "$stage/bin/$use/tsp" ] || die "no staged binary for $1: get binary $1 <arch>"
    echo "$stage/bin/$use/tsp"
}

what_is() {   # what_is <file>: told by its sha256, never by running it
    if [ ! -f "$1" ]; then echo "unknown, not a file. not run"; return 0; fi
    h=$(sha "$1")
    for b in "$stage"/bin/*/tsp; do
        if [ -f "$b" ] && [ "$(sha "$b")" = "$h" ]; then
            echo "ours, the same file as the staged binary of release $(cat "$stage/tag")"
            return 0
        fi
    done
    was=$(awk -v h="$h" '$1 == "binary" && $2 == h { print $3 }' "$data/install-record" 2>/dev/null | tail -n 1)
    if [ -n "$was" ]; then echo "ours, release $was, as this installer recorded it"; return 0; fi
    echo "unknown, not a file this installer put there. not run"
}

look_binary() {   # look binary [target]: reads, hashes, and runs nothing
    t=${1:-$HOME/.local/bin/tsp}
    full "$t"
    echo "target: $t"
    links "$t"
    if [ ! -e "$t" ] && [ ! -L "$t" ]; then echo "state: absent"
    else echo "state: $(what_is "$t")"; fi
    p=$(command -v tsp 2>/dev/null || true)
    if [ -z "$p" ]; then echo "on PATH: no tsp"
    elif [ "$p" = "$t" ]; then echo "on PATH: the target"
    else echo "on PATH: $p, $(what_is "$p"). a shell finds that one, not the target"; fi
    case ":$PATH:" in
    *":$(dirname "$t"):"*) echo "target's folder on PATH: yes" ;;
    *) echo "target's folder on PATH: no" ;;
    esac
}

put_binary() {   # put binary [target], or replace binary [target]
    how=$1
    t=${2:-$HOME/.local/bin/tsp}
    full "$t"
    b=$(staged_binary)
    found=$(links "$t")
    [ -z "$found" ] || die "nothing written, a link is in the way. $found"
    preflight
    if [ -d "$t" ]; then die "$t is a folder"; fi
    if [ -f "$t" ] && [ "$(sha "$t")" = "$(sha "$b")" ]; then
        note "reused $t"
        echo "same: $t"
        return 0
    fi
    if [ -e "$t" ] && [ "$how" != replace ]; then die "$t exists: look, ask, then replace"; fi
    mkdir -p "$(dirname "$t")"
    new=$(mktemp -d "$(dirname "$t")/.tsp-new.XXXXXX")
    cp "$b" "$new/tsp"
    chmod 755 "$new/tsp"
    if ! v=$("$new/tsp" version 2>&1); then
        rm -rf "$new"
        die "nothing replaced, the new binary doesn't run here: $v"
    fi
    if [ -e "$t" ]; then
        mkdir -p "$data/backup"
        keep=$(mktemp -d "$data/backup/XXXXXX")
        mv "$t" "$keep/tsp"
        note "replaced $t backup $keep/tsp"
    else
        note "created $t"
    fi
    mv "$new/tsp" "$t"
    rmdir "$new"
    note "binary $(sha "$t") $(cat "$stage/tag") $t"
    echo "installed: $t, $v"
}

look_skill() {   # look skill <artifact> <skills folder>
    src=$stage/skill/$1/tsp
    [ -f "$src/SKILL.md" ] || die "no staged skill for $1: get skill $1"
    full "$2"
    d=$2/tsp
    echo "target: $d"
    links "$d"
    if [ ! -e "$d" ] && [ ! -L "$d" ]; then echo "state: absent"
    elif diff -rq "$src" "$d" >/dev/null 2>&1; then echo "state: same"
    elif [ -f "$d/VERSION" ]; then echo "state: differs, installed $(head -n 1 "$d/VERSION")"
    else echo "state: differs, with no VERSION. not from this installer"; fi
}

put_skill() {   # put skill <artifact> <skills folder>, or replace skill <artifact> <skills folder>
    how=$1
    src=$stage/skill/$2/tsp
    [ -f "$src/SKILL.md" ] || die "no staged skill for $2: get skill $2"
    full "$3"
    d=$3/tsp
    found=$(links "$d")
    [ -z "$found" ] || die "nothing written, a link is in the way. $found"
    preflight
    if [ ! -d "$(dirname "$3")" ] && [ "$3" != "$HOME/.agents/skills" ]; then
        die "$(dirname "$3") is not there: not creating a harness's folder on a guess"
    fi
    if [ -e "$d" ]; then
        if diff -rq "$src" "$d" >/dev/null 2>&1; then
            note "reused $d"
            echo "same: $d"
            return 0
        fi
        [ "$how" = replace ] || die "$d exists and differs: look, ask, then replace"
    fi
    mkdir -p "$3"
    new=$(mktemp -d "$3/.tsp-new.XXXXXX")
    cp -R "$src" "$new/tsp"
    if [ -e "$d" ]; then
        mkdir -p "$data/backup"
        keep=$(mktemp -d "$data/backup/XXXXXX")
        mv "$d" "$keep/tsp"
        note "replaced $d backup $keep/tsp"
    else
        note "created $d"
    fi
    mv "$new/tsp" "$d"
    rmdir "$new"
    echo "installed: $d, $(head -n 1 "$d/VERSION" 2>/dev/null || echo 'with no VERSION')"
}

claude_dirs() {   # the default config folder and each other one. out of a shell profile, only the value assigned
    {
        echo "$HOME/.claude"
        echo "${CLAUDE_CONFIG_DIR:-}"
        for d in "$HOME"/.claude-*; do
            if [ -f "$d/settings.json" ]; then echo "$d"; fi
        done
        grep -hoE 'CLAUDE_CONFIG_DIR=[^ ;&|)]+' "$HOME/.zshrc" "$HOME/.zshenv" "$HOME/.bashrc" "$HOME/.bash_profile" \
            "$HOME/.profile" "$HOME/.config/fish/config.fish" 2>/dev/null |
            sed -e 's/^[^=]*=//' -e "s/[\"']//g" -e "s|^~|$HOME|" -e "s|^\$HOME|$HOME|" -e "s|^\${HOME}|$HOME|"
    } | awk 'NF && !seen[$0]++' | while IFS= read -r d; do
        case $d in /*) if [ -d "$d" ]; then echo "$d"; fi ;; esac
    done
}

dest() {   # dest <artifact> <skills folder> <harness that reads it>...: one line, when a harness found reads it
    kind=$1
    d=$2
    shift 2
    r=
    for h in "$@"; do
        case " $found " in *" $h "*) r="$r $h" ;; esac
    done
    if [ -z "$r" ]; then return 0; fi
    if [ ! -d "$(dirname "$d")" ] && [ "$d" != "$HOME/.agents/skills" ]; then return 0; fi
    if [ "$d" = "$HOME/.agents/skills" ]; then r="$r, and any other tool that reads this shared folder"; fi
    if [ -f "$d/tsp/VERSION" ]; then s="tsp there: $(head -n 1 "$d/tsp/VERSION")"
    elif [ -e "$d/tsp" ] || [ -L "$d/tsp" ]; then s="tsp there: no VERSION, not from this installer"
    else s="no tsp there"; fi
    echo "dest $d | artifact: $kind | read by:$r | $s"
}

harnesses() {
    codex=${CODEX_HOME:-$HOME/.codex}
    found=
    if has claude || [ -d "$HOME/.claude" ]; then found="$found claude-code"; fi
    if has codex || [ -d "$codex" ]; then found="$found codex"; fi
    if has copilot || [ -d "$HOME/.copilot" ]; then found="$found copilot-cli"; fi
    if has cursor || has cursor-agent || [ -d "$HOME/.cursor" ]; then found="$found cursor"; fi
    if has gemini || [ -d "$HOME/.gemini" ]; then found="$found gemini-cli"; fi
    if has opencode || [ -d "$HOME/.config/opencode" ]; then found="$found opencode"; fi
    if has windsurf || [ -d "$HOME/.codeium/windsurf" ] || [ -d "$HOME/.config/devin" ]; then found="$found windsurf"; fi
    echo "harnesses:${found:- none}"
    dest agents "$HOME/.agents/skills" codex copilot-cli cursor gemini-cli opencode windsurf
    claude_dirs | while IFS= read -r c; do
        if [ "$c" = "$HOME/.claude" ]; then dest claude "$c/skills" claude-code cursor opencode
        else dest claude "$c/skills" claude-code; fi
    done
    if [ "$codex" = "$HOME/.codex" ]; then dest agents "$codex/skills" codex cursor
    else dest agents "$codex/skills" codex; fi
    dest agents "$HOME/.copilot/skills" copilot-cli
    dest cursor "$HOME/.cursor/skills" cursor
    dest gemini "$HOME/.gemini/skills" gemini-cli
    dest opencode "$HOME/.config/opencode/skills" opencode
    for w in "$HOME"/.codeium/windsurf*; do
        if [ -d "$w" ]; then dest windsurf "$w/skills" windsurf; fi
    done
    dest windsurf "$HOME/.config/devin/skills" windsurf
}

pack() {   # pack <os> <item>...: one archive of exactly what another machine was approved for. items: binary, or an artifact
    os=$1
    shift
    list=tag
    if [ "$os" = windows ]; then list="$list tsp-install.ps1"; else list="$list tsp-install.sh"; fi
    for item in "$@"; do
        if [ "$item" = binary ]; then
            use=$(cat "$stage/bin/use-$os" 2>/dev/null || true)
            [ -n "$use" ] || die "no staged binary for $os: get binary $os <arch>"
            list="$list bin/use-$os bin/$use"
        else
            [ -f "$stage/skill/$item/tsp/SKILL.md" ] || die "no staged skill for $item: get skill $item"
            list="$list skill/$item"
        fi
    done
    for f in $list; do [ -e "$stage/$f" ] || die "$f is not in the staging folder"; done
    tar -C "$stage" -cf "$stage/ship.tar" $list
    echo "packed: $stage/ship.tar"
    echo "holds: $list"
}

undo() {   # what takes each recorded step back, newest first. printed, never run
    awk '{ l[NR] = $0 } END { for (i = NR; i > 0; i--) print l[i] }' "$stage/record" | while IFS= read -r line; do
        case $line in
        "created "*) echo "undo: delete ${line#created }" ;;
        "replaced "*)
            rest=${line#replaced }
            echo "undo: delete ${rest% backup *}, then move ${rest##* backup } back there"
            ;;
        "reused "*) echo "undo: nothing. ${line#reused } was there before this install" ;;
        "edited "*) echo "undo: take the edit back. ${line#edited }" ;;
        "binary "*) ;;
        esac
    done
}

finish() {   # save the record where a later session finds it, and print it with its undo
    if [ ! -s "$stage/record" ]; then echo "nothing was written here"; echo "staging folder, to delete: $stage"; return 0; fi
    preflight
    mkdir -p "$data"
    if [ ! -e "$data/install-record" ]; then note "created $data/install-record"; fi
    {
        echo "# $(cat "$stage/tag" 2>/dev/null || echo unknown) $(date +%Y-%m-%d)"
        cat "$stage/record"
    } >> "$data/install-record"
    grep -v '^binary ' "$stage/record"
    undo
    echo "kept in: $data/install-record"
    echo "staging folder, to delete: $stage"
}

case "${1:-} ${2:-}" in
"harnesses ") harnesses ;;
"here ") here ;;
"finish ") finish ;;
"release "?*) release "$2" ;;
"get skill") get_skill "${3:?artifact}" ;;
"get binary") get_binary "${3:?os}" "${4:?arch}" ;;
"get file") fetch "${3:?pattern}" ;;
"look binary") look_binary "${3:-}" ;;
"put binary" | "replace binary") put_binary "$1" "${3:-}" ;;
"look skill") look_skill "${3:?artifact}" "${4:?skills folder}" ;;
"put skill" | "replace skill") put_skill "$1" "${3:?artifact}" "${4:?skills folder}" ;;
"pack "?*) shift; pack "$@" ;;
"note created" | "note replaced" | "note reused" | "note edited") shift; [ $# -gt 1 ] || die "note <created|replaced|reused|edited> <what>"; note "$*" ;;
*) die "usage: harnesses | here | release <tag> | get skill <artifact> | get binary <os> <arch> | get file <pattern> | look|put|replace binary [path] | look|put|replace skill <artifact> <folder> | pack <os> <binary or artifact>... | note <created|replaced|reused|edited> <what> | finish" ;;
esac
