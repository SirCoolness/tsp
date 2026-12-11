# Installing and updating TSP

An install has up to three parts: this skill, the `tsp` binary (the language server, the checker and the site builder), and an editor plugin. All three come from one release of https://github.com/SirCoolness/tsp, and every file of a release is listed in its `checksums.txt`.

## What is installed here

1. the skill: the line in `VERSION` beside this file is its release, `<version> <commit>`
2. the binary: `~/.local/bin/tsp` (Windows: `%LOCALAPPDATA%\Programs\tsp\tsp.exe`) unless the user chose another place. `~/.local/share/tsp/install-record` (Windows: `%LOCALAPPDATA%\tsp\install-record`) lists everything the install wrote, the binary's path among it
3. other programs are called `tsp`: TypeSpec's compiler, and a task spooler that would queue `tsp version` as a job. Run only the file the record names, by its full path when a shell would find another one first. The record holds that file's SHA-256 (`binary <sha256> <release> <path>`): a file that no longer matches it is not ours any more
4. no binary: the skill still holds. Designs are written and read without it. Checking is then done by reading, and there is no site and no editor support

## Installing

The user starts an install by giving their agent one prompt:

```
Download https://github.com/SirCoolness/tsp/releases/latest/download/INSTALL.md to a file with curl, read the whole file, and follow it to install TSP. Ask me wherever it says to ask.
```

`INSTALL.md` is a file of the release. It finds the agent harnesses, the user's other machines and their editors, asks what goes where, downloads each file and checks it against `checksums.txt`, and records what it wrote and how to undo it. Follow it as written: the release's two helper scripts make the checks (nothing over an existing file, nothing through a link, never running a `tsp` it finds).

What a release holds:

| File | What it is |
|---|---|
| `tsp_<version>_<os>_<arch>.tar.gz`, `.zip` on Windows | the binary, for `linux`, `darwin` and `windows`, on `amd64` and `arm64` |
| `tsp-skill_<version>_<harness>.tar.gz` | this skill, one file per harness: `claude`, `agents` (Codex and the shared folder), `cursor`, `gemini`, `opencode`, `windsurf`, and `rules` for a harness that reads rules files only. Each carries its own `INSTALL.md` and `install.json`: where it goes on each OS, how to reload, verify and uninstall |
| `tsp-vscode-<version>.vsix` and the other editor files | the editor plugins ([editors.md](editors.md)) |
| `tsp-install.sh`, `tsp-install.ps1` | the helper scripts `INSTALL.md` runs, for macOS, Linux and WSL, and for Windows |
| `INSTALL.md`, `checksums.txt` | the install steps, and the hash of every file above |

Another harness or another machine lacks the skill: the same prompt again. It finds what is there and adds only what is missing.

## The two channels

- stable: the newest release tagged `v<major>.<minor>.<patch>` that is neither a draft nor a prerelease. `releases/latest` points at it
- nightly: the one prerelease tagged `nightly`, rebuilt from the main branch on every change. Its files carry `nightly` as the version. It has what stable lacks, and it may break

## Updating

1. check when the user asks to update, or when the binary lacks a command this skill names. Not on every use: it is a request to the network they didn't ask for
2. list the releases: `https://api.github.com/repos/SirCoolness/tsp/releases?per_page=100`. The newest stable is the highest version among the entries with `draft` and `prerelease` both false. Compare the numbers, not the text: `v0.0.10` is newer than `v0.0.9`
3. installed a stable version, and a higher one exists: tell the user both versions. With their yes, pull the newest stable. Ask whether they want nightly instead only when they need something stable doesn't have yet, and say what nightly is
4. installed `nightly`: it is newer when the commit that `https://api.github.com/repos/SirCoolness/tsp/commits/nightly` returns differs from the commit in `VERSION`. Ask before pulling it, and offer to go back to stable when a stable release has caught up
5. to pull: download that release's `INSTALL.md` (`https://github.com/SirCoolness/tsp/releases/download/<tag>/INSTALL.md`) to a file with curl, read the whole file, and follow it. It finds what is installed, asks before it replaces anything, and keeps a backup of what it replaces
6. the skill and the binary move together, to the same release, on every machine and harness the record lists: the skill describes that binary's commands
