# Install TSP

For a coding agent whose user said "install TSP". Follow it in order.

TSP (Type-Safe Prototyping) is a language for designing a system before it is built, written to be read by people and by agents. An install has up to three parts:

- the skill: a folder that teaches an agent harness to write, check and show TSP
- the `tsp` binary: the language server (`tsp lsp`), the checker (`tsp check`) and the site builder (`tsp site`)
- an editor plugin, for the editors that have one

TSP is unstable: commands and file names may change between versions.

## Rules

1. Before the user answers step 4 you only look. The one thing written is a staging folder in the temp folder, holding the release's two helper scripts and its `checksums.txt`. No other machine is contacted.
2. Ask before you: replace or edit a file that exists, write through a link, run anything with `sudo` or as administrator, or change `PATH` or a shell profile.
3. Nothing leaves this machine but the requests to `github.com` for this repository, and the copies to machines the user picked.
4. Everything is downloaded here, checked here against the release's `checksums.txt`, and only then copied anywhere. A file that fails its check is deleted, and that part is skipped.
5. Install only on the machines the user picked. A machine that wasn't picked gets nothing, this one included.
6. Other programs are called `tsp`: TypeSpec's compiler (which also uses `.tsp` files) and a task spooler, which would queue `tsp version` as a job. Never run a `tsp` you find. The only one that is run is the binary just downloaded and checked, and the helper runs it.
7. A part that fails is skipped, not improvised: say what failed and go on with the rest.

The checks and copies are two helper scripts, files of every release: `tsp-install.sh` (macOS, Linux, WSL) and `tsp-install.ps1` (Windows). Run them, don't re-type their steps. They never ask: `look` reports what is there, `put` writes only where nothing is, and `replace` is for after the user said yes. They refuse to write through a link, they keep a backup of whatever they replace, and they record every write. This file holds the decisions and the order.

`~` is the user's home. On Windows that is `%USERPROFILE%`.

## 1. List the releases

There are two channels. Stable is the newest release that is not a prerelease, tagged `v<major>.<minor>.<patch>`. Nightly is the one prerelease tagged `nightly`, rebuilt from the main branch on every change.

```sh
curl -fsSL 'https://api.github.com/repos/SirCoolness/tsp/releases?per_page=100' |
    grep -E '"(tag_name|draft|prerelease|published_at)":'
```

```powershell
Invoke-RestMethod 'https://api.github.com/repos/SirCoolness/tsp/releases?per_page=100' |
    Select-Object tag_name, draft, prerelease, published_at
```

1. That answers 404, or is refused: with GitHub's CLI signed in (`gh auth status`), `gh api 'repos/SirCoolness/tsp/releases?per_page=100' --jq '.[] | "\(.tag_name) draft=\(.draft) prerelease=\(.prerelease) \(.published_at)"'`.
2. The stable release is the highest version among the entries with `draft` and `prerelease` both false. Compare the numbers, not the text: `v0.0.10` is newer than `v0.0.9`.
3. No stable release: say so. Nightly is then the only choice, and still the user's to make.
4. No release at all, or the list can't be read either way: stop here. TSP installs from a release, and there is none to install yet. Tell the user.

## 2. Stage the helpers, and look at this machine

Make one staging folder, and put the helpers of one release in it: the stable one, or nightly when there is no stable. `<tag>` is that release's tag.

```sh
stage=$(mktemp -d) && echo "$stage"
base=https://github.com/SirCoolness/tsp/releases/download/<tag>
for f in checksums.txt tsp-install.sh tsp-install.ps1; do curl -fsSL -o "$stage/$f" "$base/$f"; done
(cd "$stage" && for f in tsp-install.sh tsp-install.ps1; do
    want=$(awk -v f="$f" '{ n = $2; sub(/^\*/, "", n) } n == f { print $1 }' checksums.txt)
    got=$( (sha256sum "$f" 2>/dev/null || shasum -a 256 "$f") | awk '{ print $1 }')
    if [ -n "$want" ] && [ "$want" = "$got" ]; then echo "ok $f"; else rm -f "$f"; echo "STOP: $f fails its check, deleted"; fi
done)
sh "$stage/tsp-install.sh" harnesses
```

```powershell
$stage = Join-Path ([IO.Path]::GetTempPath()) ('tsp-' + [guid]::NewGuid().ToString('N')); New-Item -ItemType Directory $stage | Out-Null; $stage
$base = 'https://github.com/SirCoolness/tsp/releases/download/<tag>'
foreach ($f in 'checksums.txt', 'tsp-install.ps1', 'tsp-install.sh') { curl.exe -fsSL -o "$stage\$f" "$base/$f" }
foreach ($f in 'tsp-install.ps1', 'tsp-install.sh') {
    $want = @(Get-Content "$stage\checksums.txt" | Where-Object { ($_ -split '\s+')[1] -in $f, "*$f" } | ForEach-Object { ($_ -split '\s+')[0] })
    if ($want.Count -eq 1 -and $want[0] -eq (Get-FileHash "$stage\$f" -Algorithm SHA256).Hash) { "ok $f" } else { Remove-Item "$stage\$f"; "STOP: $f fails its check, deleted" }
}
powershell -NoProfile -ExecutionPolicy Bypass -File "$stage\tsp-install.ps1" harnesses
wsl -l -q    # each WSL distribution is a machine of its own: list it in step 3
```

1. A helper that fails its check is never run. Stop and tell the user.
2. The downloads answer 404 though the release exists: the repository is private to this account. With `gh` signed in, `gh release download <tag> --repo SirCoolness/tsp --pattern checksums.txt --pattern 'tsp-install.*' --dir <stage>`, then the same check. Without it, stop.
3. The staging folder's path is the one thing to carry through this file. A later shell call has forgotten `$stage`: write the path out in each command. The helper keeps everything else in that folder.
4. On Windows the same words go to the other helper: `powershell -NoProfile -ExecutionPolicy Bypass -File <stage>\tsp-install.ps1 <words>`, wherever this file writes `sh <stage>/tsp-install.sh <words>`.

`harnesses` prints the agent harnesses it found, then one `dest` line for each skills folder a found harness reads: the release artifact that goes there, who reads the folder, and whether a `tsp` skill is already in it.

```
harnesses: claude-code codex cursor
dest /home/ada/.agents/skills | artifact: agents | read by: codex cursor, and any other tool that reads this shared folder | no tsp there
dest /home/ada/.claude/skills | artifact: claude | read by: claude-code cursor | no tsp there
dest /home/ada/.claude-work/skills | artifact: claude | read by: claude-code | no tsp there
dest /home/ada/.codex/skills | artifact: agents | read by: codex cursor | tsp there: 0.0.1 4f1c2ab
dest /home/ada/.cursor/skills | artifact: cursor | read by: cursor | no tsp there
```

The skill is built once per harness, `tsp-skill_<version>_<artifact>.tar.gz`, each ready to copy and each with its own install steps inside. What the helper knows:

| Harness | Its own skills folder | Artifact | Also reads |
|---|---|---|---|
| Claude Code | `~/.claude/skills`, and `<folder>/skills` for each other config folder (`CLAUDE_CONFIG_DIR`) | `claude` | nothing else |
| Codex | `~/.agents/skills`, the one its documentation names | `agents` | `$CODEX_HOME/skills` (default `~/.codex/skills`), kept for compatibility: an earlier copy may be there |
| GitHub Copilot CLI | `~/.copilot/skills` | `agents` | `~/.agents/skills` |
| Cursor | `~/.cursor/skills` | `cursor` | `~/.agents/skills`, `~/.claude/skills`, `~/.codex/skills` |
| Gemini CLI | `~/.gemini/skills` | `gemini` | `~/.agents/skills` |
| OpenCode | `~/.config/opencode/skills` | `opencode` | `~/.agents/skills`, `~/.claude/skills` |
| Windsurf | `~/.codeium/windsurf/skills`, or `~/.config/devin/skills` on a newer one | `windsurf` | `~/.agents/skills` |
| one that reads rules files only | `~/.agents/skills`, pointed at from its rules file | `rules` | |

- `~/.agents/skills` is a folder many tools share. The helper names the readers it knows. Others it doesn't know may read it too.
- Several profiles of Claude Code: the helper lists the default folder, the one `CLAUDE_CONFIG_DIR` names now, each `~/.claude-*` that holds a `settings.json`, and each folder a shell profile assigns to `CLAUDE_CONFIG_DIR`. It reads only that value out of a profile, never a whole line, and leaves out a value that needs a shell to work out.
- It can miss one: a profile set some other way, a harness it doesn't know. Step 4 lets the user add it. For a harness this file doesn't list, use the skills folder its own documentation names.

## 3. List the user's other machines

```sh
awk 'tolower($1) == "host" { for (i = 2; i <= NF; i++) if ($i !~ /[*?!]/) print $i }' \
    ~/.ssh/config ~/.ssh/config.d/* 2>/dev/null | sort -u
```

```powershell
Select-String -Path "$env:USERPROFILE\.ssh\config" -Pattern '^\s*Host\s+(.+)$' |
    ForEach-Object { $_.Matches[0].Groups[1].Value -split '\s+' } |
    Where-Object { $_ -notmatch '[*?!]' } | Sort-Object -Unique
```

Add what the harnesses and editors know, reading only the names out of their settings:

- an `Include` in the SSH config names more files of the same kind
- VS Code, Cursor, Windsurf: Remote-SSH uses the same SSH config, or the file `remote.SSH.configFile` names in their `settings.json`
- Zed: `ssh_connections` in `~/.config/zed/settings.json`
- a harness with a list of remote machines, nodes or environments of its own: that list
- Windows: the WSL distributions from step 2

Only list them. An SSH config holds servers as well as workstations.

## 4. Ask

One message, four questions. Use a checklist when your harness has a way to ask one (a multi-select question). Otherwise write lettered lists and ask the user to type the letters.

1. Which machines: this one, and each one step 3 found.
2. Where the skill goes on this machine: one line for each `dest` line of step 2, with its readers, as below.
3. The `tsp` binary too, or the skill alone. Without the binary the agent still writes TSP, and has no checker, no site and no editor support.
4. Stable, with its version, or nightly instead.

```
1. Which machines get TSP? Type the letters, like "a c".
   a) this one
   b) devbox (SSH)
   c) another machine: name it
2. Where does the skill go on this machine?
   a) ~/.agents/skills/tsp          Codex and Cursor will both load it, and so may other tools that read this shared folder   (suggested)
   b) ~/.claude/skills/tsp          Claude Code and Cursor will both load it   (suggested)
   c) ~/.claude-work/skills/tsp     Claude Code (work profile) only
   d) ~/.cursor/skills/tsp          Cursor only
   e) ~/.codex/skills/tsp           Codex and Cursor; a tsp skill is there already: 0.0.1
   f) another folder: name it
3. The tsp binary (checker, site, language server) as well?
   a) yes    b) the skill alone
4. Which release?
   a) stable, v0.0.1    b) nightly, built 2026-12-11 from the main branch
```

How to write question 2:

1. A folder several harnesses read turns the skill on for all of them. Name every reader on its line, so nobody consents to one harness and gets three. On the shared folder's line, say that other installed tools may read it too.
2. Suggest the fewest folders that reach every harness found. Offer each harness's own folder too, for a user who wants it in that one only.
3. A folder that already holds a `tsp` skill says so on its line. A harness that would then read two copies: say that on the line too, and don't suggest the second.
4. This machine wasn't picked in question 1: its answer to question 2 is void. Stage here, install there.
5. Always end questions 1 and 2 with the line that lets the user name a machine or a folder you didn't find.

## 5. Fix the release

```sh
sh <stage>/tsp-install.sh release <tag>      # the release the user chose: v0.0.1, or nightly. it lists the release's files
```

1. The helpers belong to their release, and `release` refuses a tag they don't come from. The user chose another release than the one step 2 staged from: make a new staging folder from that release's helpers, with step 2's commands and its tag, delete the first folder, and go on with the new one. The `dest` lines read the same.
2. The user chose nightly: its `INSTALL.md` may be newer than this file. `sh <stage>/tsp-install.sh get file INSTALL.md` fetches and checks it. If it differs from this file, follow that one from here on, with the answers already given.

## 6. Reach each other machine picked, and ask about it

How a helper command runs on each kind of machine. Pick the row by how you reach the machine, before you ask it anything.

| The machine | Helper | A command there |
|---|---|---|
| this one, macOS or Linux | `.sh` | `sh <stage>/tsp-install.sh <words>` |
| this one, Windows | `.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File <stage>\tsp-install.ps1 <words>` |
| a WSL distribution | `.sh` | `wsl -d <name> -- sh <stage as WSL sees it>/tsp-install.sh <words>` |
| an SSH host, macOS or Linux | `.sh` | `ssh <host> sh <its stage>/tsp-install.sh <words>` |
| an SSH host, Windows | `.ps1` | `ssh <host> powershell -NoProfile -ExecutionPolicy Bypass -File <its stage>\tsp-install.ps1 <words>` |

1. WSL needs no SSH and no copy: it reads this machine's staging folder. `wsl -d <name> -- wslpath -a '<stage>'` prints the path as it sees it. Its OS is `linux`; `wsl -d <name> -- uname -m` gives the CPU.
2. An SSH host: first see that it answers, without a password prompt that would hang. Then find what it is. A Windows host has no `uname`.

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 <host> 'echo ok'     # no "ok": say so and skip the host. no other keys, users or ports
ssh <host> 'uname -sm'                                          # Linux x86_64, Darwin arm64
ssh <host> 'cmd /c echo %OS% %PROCESSOR_ARCHITECTURE%'          # when there is no uname: Windows_NT AMD64
```

3. Give the SSH host a staging folder of its own, made there under a name nobody can guess, and copy only the helper into it. The command prints `<its stage>`. For `scp`, write a Windows path with forward slashes.

```sh
ssh <host> 'mktemp -d'                                                    # macOS or Linux
ssh <host> 'powershell -NoProfile -Command "(New-Item -ItemType Directory (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))).FullName"'    # Windows
scp <stage>/tsp-install.sh <host>:<its stage>/                            # tsp-install.ps1 for a Windows host
```

4. Run `harnesses` there, and ask the user question 2 again for that machine, with its own lines. A folder approved for one machine is never assumed on another. A WSL distribution is asked the same way.

## 7. Fetch what was approved, and hand it over

Here, whichever machines were picked. Fetch only what an approved answer needs.

```sh
sh <stage>/tsp-install.sh get skill <artifact>          # once for each artifact an approved folder names, on any machine
sh <stage>/tsp-install.sh get binary <os> <arch>        # once for each kind of machine picked. none for the skill alone
```

1. `<artifact>` is the word on the folder's `dest` line: `claude`, `agents`, `cursor`, `gemini`, `opencode`, `windsurf` or `rules`.
2. `<os>` is `linux`, `darwin` or `windows`, and `<arch>` is `amd64` or `arm64`. `sh <stage>/tsp-install.sh here` prints both for this machine, and step 6 found them for the others. A WSL distribution is `linux`.
3. A `get` stops on a file that fails its check, with the file deleted and nothing unpacked. Read its line. No file for that OS and CPU: there is no binary for that machine in this release, so it gets the skill alone. Windows on ARM takes `get binary windows amd64`, which runs there: a machine installs the binary staged last for its OS.
4. Each SSH host gets one archive of exactly what was approved for it, and unpacks it into its staging folder. `binary` is left out for the skill alone.

```sh
sh <stage>/tsp-install.sh pack <os> binary <artifact> <artifact>          # writes <stage>/ship.tar, and prints what it holds
scp <stage>/ship.tar <host>:<its stage>/
ssh <host> 'tar -C <its stage> -xf <its stage>/ship.tar'
```

5. From here on, each step runs once on each machine picked, through its row in step 6, with the folders approved for that machine.

## 8. Install the binary

Skip this step for the skill alone.

```sh
sh <stage>/tsp-install.sh look binary                   # or: look binary <another full path>
```

It installs to `~/.local/bin/tsp` (`%LOCALAPPDATA%\Programs\tsp\tsp.exe` on Windows) unless you give another path. `look` reads and hashes; it runs nothing. It prints:

- `link:` lines when the path or a folder above it is a link. Ask before going on, and with a yes, give the real path instead
- `state:` what is at the target. `absent`. `ours, the same file as the staged binary`. `ours, release <tag>, as this installer recorded it`: an earlier install. Or `unknown`: a file this installer didn't put there
- `on PATH:` which `tsp` a shell finds now, told the same way
- whether the target's folder is on `PATH`

Then:

1. `absent`, or the same file: `sh <stage>/tsp-install.sh put binary`. The same file is left as it is and recorded as reused.
2. Ours, from an earlier release: say the release there and the one staged, and ask. With a yes: `sh <stage>/tsp-install.sh replace binary`.
3. `unknown`, at the target or on `PATH`: a collision. Tell the user the path, that it was not run, and what else is called `tsp`. Ask before anything else happens: install beside it at another path (`put binary <full path>`, such as `~/.local/share/tsp/bin/tsp`), or replace it. Never replace it on a guess: something of theirs may use it.
4. `put` and `replace` copy the checked binary into a new folder beside the target that only they know, run its `version` there, and only then move it into place. One that doesn't run is removed and nothing is replaced: tell the user what it printed. A replaced file is moved to a backup folder, never deleted.
5. The line `installed: <path>, tsp <version> (<commit>)`, or `same: <path>`, gives the binary's full path. Keep it: steps 10 and 11 use it.
6. A shell doesn't find the target (its folder isn't on `PATH`, or another `tsp` comes first): ask before changing anything. With a yes, put the folder of the target the user approved first on `PATH`. On macOS and Linux, one line, `export PATH="<the target's folder>:$PATH"`, appended to the profile of the user's shell (`~/.zshrc`, `~/.bashrc`; for fish, `fish_add_path <the target's folder>`). On Windows, `[Environment]::SetEnvironmentVariable('Path', "<the target's folder>;<the user's Path>", 'User')`. Then check it in a new shell of the user's kind: `command -v tsp` (`Get-Command tsp`) prints the target. It prints another file: say so, the change didn't take. Record the edit: `sh <stage>/tsp-install.sh note edited "<file>: the PATH line for <folder>"`. With a no, TSP still works by its full path.
7. The user wants it for every account (`/usr/local/bin`): that needs `sudo`. Ask first, and show the command.

## 9. Install the skill

For each folder approved for this machine, with the artifact its `dest` line names:

```sh
sh <stage>/tsp-install.sh look skill <artifact> <skills folder>    # the folder that will hold tsp/, as a full path
```

1. Each artifact carries its own steps for its harness, `<stage>/skill/<artifact>/INSTALL.md`, and the same as data in `install.json` beside it: the folder on each OS, how to reload, how to verify, how to uninstall. Read it and follow it exactly. The copy itself goes through the helper, which makes the checks below. This file carries no per-harness steps of its own.
2. `link:` lines: the folder, or one above it, is a link, so something else manages it (a dotfiles repository, a sync tool). Nothing was written. Ask, and with a yes give the real path instead.
3. `state: absent`: `sh <stage>/tsp-install.sh put skill <artifact> <skills folder>`.
4. `state: same`: nothing to do. `put` records it as reused.
5. `state: differs`, with the version there: an older install, or a copy the user edited or made by hand. Say which, and ask. With a yes: `sh <stage>/tsp-install.sh replace skill <artifact> <skills folder>`. The old folder is moved to a backup, never deleted.
6. `put` refuses to create a harness's config folder that isn't there. Find where that install keeps its skills, or ask.
7. Then the artifact's own reload and verify steps. Tell the user which running sessions won't have the skill yet.

A harness that reads rules files and no skill folders (an older version of one above, or one this file doesn't list) takes the `rules` artifact: the same folder at `~/.agents/skills`, and the block in its `tsp/RULES.md` added to the harness's rules file, unchanged, as its `INSTALL.md` says. Show the user the block and ask before you add it. Then record it: `sh <stage>/tsp-install.sh note edited "<file>: the tsp block"`.

## 10. Offer the editor plugins

On this machine, when it was picked and the binary is on it. Editor support runs `tsp lsp`. Find the editors:

```sh
for c in code code-insiders cursor codium windsurf subl nvim hx emacs zed zeditor; do command -v "$c"; done
ls -d /Applications/*.app ~/Applications/*.app 2>/dev/null | grep -iE 'Visual Studio Code|Cursor|VSCodium|Windsurf|Sublime Text|Zed'
ls -d ~/.config/JetBrains/* ~/Library/Application\ Support/JetBrains/* 2>/dev/null    # one folder per IDE and version
```

```powershell
'code','code-insiders','cursor','codium','windsurf','subl','nvim','hx','emacs','zed' |
    ForEach-Object { Get-Command $_ -ErrorAction SilentlyContinue } | Select-Object Name, Source
Get-ChildItem "$env:APPDATA\JetBrains" -Directory -ErrorAction SilentlyContinue
```

Ask once which of the editors found should get TSP support, as in step 4. For each one picked, the plugin is a file of the chosen release when the release has it, fetched and checked like everything else: `sh <stage>/tsp-install.sh get file '<pattern>'` prints its name, or stops when this release has none.

| Editor | Pattern | Then |
|---|---|---|
| VS Code, Cursor, VSCodium, Windsurf | `tsp-vscode-[A-Za-z0-9.-]+\.vsix` | `<cli> --install-extension <stage>/<file>` with `code`, `cursor`, `codium` or `windsurf` |
| JetBrains IDEs | `tsp-jetbrains-[A-Za-z0-9.-]+\.zip` | copy the file to the user's Downloads folder. The user installs it: Settings, Plugins, the gear, Install Plugin from Disk |
| Sublime Text | `TSP\.sublime-package` | copy it into `Installed Packages`: `~/Library/Application Support/Sublime Text/` (macOS), `~/.config/sublime-text/` (Linux), `%APPDATA%\Sublime Text\` (Windows) |
| Zed | `tsp-zed-[A-Za-z0-9.-]+\.tar\.gz` | unpack it into a folder that stays, such as `~/.local/share/tsp/zed`. The user installs it: the command `zed: install dev extension`, then that folder |
| Neovim, Helix, Emacs | none: they install from the repository | follow `editors/nvim/README.md`, `editors/helix/README.md` or `editors/emacs/README.md` |

1. Read the editor's own README first, at the release's tag: `https://raw.githubusercontent.com/SirCoolness/tsp/<tag>/editors/<name>/README.md`, with `vscode`, `jetbrains`, `sublime`, `zed`, `nvim`, `helix` or `emacs`. Where it and the row above differ, the README wins. No README and no file in the release: that editor's support isn't out yet. Say so, and don't build one.
2. Look before you install, and record what the look found. An extension: `<cli> --list-extensions --show-versions` names it and its version when it is there. A file or a folder: see whether the target exists.
   - nothing there: install, then `sh <stage>/tsp-install.sh note created "<what, and where>"`
   - the same version there: leave it. `note reused "<what, and where>"`
   - another version there, or a file of the user's: ask first. Then `note edited "<what, and where>: was <the version or file before>"`
3. A shell on this machine doesn't find the installed `tsp` (the `PATH` change was declined, or another `tsp` comes first): the plugin must be given the binary's full path from step 8. Its README names the setting. Without one, tell the user this editor needs `tsp` on `PATH`.
4. An editor's command isn't on `PATH` though the app is installed (macOS): it is inside the app, at `/Applications/<App>.app/Contents/Resources/app/bin/<cli>`.

## 11. Show it, and report

Offer to show it once, on a machine with the binary. Use the binary's full path from step 8, not a bare `tsp`:

- `<full path> site serve <folder> [--port N]` serves a folder of `.tsp` files as a site and prints its address. Use a folder of the user's that holds TSP. With none yet, say that their first design can be shown this way. It runs until stopped: start it in the background, give the user the address, and stop it when they are done.
- to host a design themselves: `<full path> site build <src> <out> --title "<name>"` writes static files into `<out>`, for any static file host. Opened as a `file://` page it stays blank.

Then, on each machine: `sh <stage>/tsp-install.sh finish`. It prints what was written there, then one `undo:` line for each of those, and saves the record in `~/.local/share/tsp/install-record` (`%LOCALAPPDATA%\tsp\install-record` on Windows). Delete each staging folder, by the path `finish` prints.

Report in a few lines, from what `finish` printed:

- `created`: what TSP added, with each path. The binary and its version, every skill folder, every editor plugin
- `replaced`: what was there before, and the backup it was moved to
- `reused`: what was already right and was left alone
- `edited`: a `PATH` line and its file, a rules block and its file, a plugin that was another version before
- what was skipped or failed, and why
- how to undo it: the `undo:` lines, as printed. Only what this install created is deleted, a replaced file gets its backup back, and what was reused stays: it was there before. An editor extension that was created goes with `<cli> --uninstall-extension <id>`
- how to use it: in a new session, ask the agent for a design in TSP
