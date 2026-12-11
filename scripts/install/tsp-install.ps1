# tsp-install.ps1: the checks and copies of INSTALL.md, for Windows. A file of each release.
# It lives in the staging folder and keeps its state there. It never asks: `look` reports, `put` writes only
# where nothing is, `replace` moves what is there to a backup first. Every write goes into the record.
# It never runs a tsp it finds: only the binary it has just downloaded and checked.
$ErrorActionPreference = 'Stop'
$stage = $PSScriptRoot
$repo = 'SirCoolness/tsp'
$local = [Environment]::GetFolderPath('LocalApplicationData')
$data = Join-Path $local 'tsp'
$kept = Join-Path $data 'install-record'
$unix = $IsLinux -or $IsMacOS
$exe = if ($unix) { 'tsp' } else { 'tsp.exe' }

function Stop-Install($m) { [Console]::Error.WriteLine("stop: $m"); exit 1 }
function Note($m) { Add-Content -LiteralPath (Join-Path $stage 'record') -Value $m }
function Sha($p) { (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower() }
function Entries { Get-Content -LiteralPath (Join-Path $stage 'checksums.txt') | Where-Object { $_.Trim() } }
function NameOf($line) { (($line.Trim() -split '\s+', 2)[1]).TrimStart('*') }
function Names { Entries | ForEach-Object { NameOf $_ } }
function Listed($name) { @(Entries | Where-Object { (NameOf $_) -ceq $name } | ForEach-Object { ($_.Trim() -split '\s+')[0].ToLower() }) }
function Tag { Get-Content -LiteralPath (Join-Path $stage 'tag') -TotalCount 1 }
function Full($p) { if (-not [IO.Path]::IsPathRooted($p)) { Stop-Install "not a full path: $p" } }
function NewFolder($in) {   # a new folder of an unguessable name, made only if nothing has that name
    $d = Join-Path $in ('.tsp-new-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $d | Out-Null
    $d
}

function Links($p) {   # each link (reparse point) among a path and the folders above it, below the home folder
    $stop = [IO.Path]::GetFullPath($HOME)
    $p = [IO.Path]::GetFullPath($p)
    while ($p -and $p -ne $stop -and $p -ne [IO.Path]::GetPathRoot($p)) {
        $i = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue
        if ($i -and ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)) { "link: $p" }
        $p = Split-Path $p -Parent
    }
}

function Preflight {   # this script's own folder, for backups and the record: no link in its path, before the first write
    $found = @(@(Links (Join-Path $data 'backup')) + @(Links $kept) | Select-Object -Unique)
    if ($found) { Stop-Install "nothing written, this installer's own folder is behind a link. $found" }
}

function Dl($name) {   # one file of the release into the staging folder
    if ((Get-Content -LiteralPath (Join-Path $stage 'via')) -eq 'gh') {
        if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { return $false }
        gh release download (Tag) --repo $repo --pattern $name --dir $stage --clobber | Out-Null
    } else {
        curl.exe -fsSL -o (Join-Path $stage $name) "https://github.com/$repo/releases/download/$(Tag)/$name" | Out-Null
    }
    return $LASTEXITCODE -eq 0
}

function Set-Release($tag) {   # release <tag>: fix the release for this install. this script has to be that release's own
    if ($tag -cnotmatch '^(v[0-9]+\.[0-9]+\.[0-9]+|nightly)$') { Stop-Install "not a release tag: $tag" }
    Set-Content -LiteralPath (Join-Path $stage 'tag') -Value $tag
    Set-Content -LiteralPath (Join-Path $stage 'via') -Value 'curl'
    if (-not (Dl 'checksums.txt')) {
        Set-Content -LiteralPath (Join-Path $stage 'via') -Value 'gh'
        if (-not (Dl 'checksums.txt')) { Stop-Install "checksums.txt of $tag can't be downloaded, with curl or with gh" }
    }
    if (Names | Where-Object { $_ -cnotmatch '^[A-Za-z0-9._-]+$' }) { Stop-Install "checksums.txt names a file this script won't fetch" }
    $mine = @(Listed 'tsp-install.ps1')
    if ($mine.Count -ne 1 -or $mine[0] -ne (Sha $PSCommandPath)) {
        Remove-Item -LiteralPath (Join-Path $stage 'tag') -Force
        Stop-Install "this tsp-install.ps1 is not the one release $tag ships: start a new staging folder from that release's files"
    }
    Names
}

function Fetch($pattern) {   # the one file of the release with that name, downloaded and checked. returns its name
    if (-not (Test-Path -LiteralPath (Join-Path $stage 'tag'))) { Stop-Install 'no release chosen yet: release <tag>' }
    $found = @(Names | Where-Object { $_ -cmatch "^($pattern)$" } | Select-Object -Unique)
    if ($found.Count -ne 1) { Stop-Install "$($found.Count) files in this release match $pattern" }
    $name = $found[0]
    $want = @(Listed $name)
    if ($want.Count -ne 1) { Stop-Install "$name is listed more than once in checksums.txt" }
    $file = Join-Path $stage $name
    Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
    if (-not (Dl $name)) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue; Stop-Install "$name can't be downloaded" }
    if ((Sha $file) -ne $want[0]) { Remove-Item -LiteralPath $file -Force; Stop-Install "$name fails its checksum: deleted, not installed" }
    $name
}

function Unpack($name, $dir) {   # only a checked file gets here
    if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force }
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $file = Join-Path $stage $name
    if ($name -like '*.zip') { Expand-Archive -LiteralPath $file -DestinationPath $dir }
    else {
        if (tar -tzf $file | Where-Object { $_ -match '^[/\\]|^[A-Za-z]:|(^|[/\\])\.\.([/\\]|$)' }) { Stop-Install "$name holds a path outside its folder" }
        tar -xzf $file -C $dir
        if ($LASTEXITCODE -ne 0) { Stop-Install "$name can't be unpacked" }
    }
    if (Get-ChildItem -LiteralPath $dir -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) {
        Remove-Item -LiteralPath $dir -Recurse -Force
        Stop-Install "$name holds a link"
    }
}

function Staged($kind) { Join-Path (Join-Path (Join-Path $stage 'skill') $kind) 'tsp' }
function VersionIn($d) {
    $v = Join-Path $d 'VERSION'
    if (Test-Path -LiteralPath $v) { Get-Content -LiteralPath $v -TotalCount 1 } else { 'with no VERSION' }
}

function Get-Skill($kind) {   # one harness's skill, with its own INSTALL.md and install.json beside tsp/
    if ('claude', 'agents', 'cursor', 'gemini', 'opencode', 'windsurf', 'rules' -cnotcontains $kind) { Stop-Install "no skill artifact called $kind" }
    $f = Fetch "tsp-skill_[A-Za-z0-9.-]+_$kind\.tar\.gz"
    $dir = Join-Path (Join-Path $stage 'skill') $kind
    Unpack $f $dir
    $need = (Join-Path $dir 'INSTALL.md'), (Join-Path $dir 'install.json'), (Join-Path (Staged $kind) 'SKILL.md'), (Join-Path (Staged $kind) 'spec.md')
    if ($need | Where-Object { -not (Test-Path -LiteralPath $_) }) {
        Remove-Item -LiteralPath $dir -Recurse -Force
        Stop-Install "$f is not the skill: it needs INSTALL.md and install.json beside tsp/SKILL.md and tsp/spec.md"
    }
    "skill staged: $kind, $(VersionIn (Staged $kind))"
    "its own steps: $(Join-Path $dir 'INSTALL.md')"
}

function Get-Binary($os, $arch) {   # the binary a machine of that OS will install, whatever its own CPU says
    $f = Fetch "tsp_[A-Za-z0-9.-]+_${os}_$arch\.(tar\.gz|zip)"
    $bin = Join-Path $stage 'bin'
    $dir = Join-Path $bin "${os}_$arch"
    Unpack $f $dir
    $b = Join-Path $dir $(if ($os -eq 'windows') { 'tsp.exe' } else { 'tsp' })
    if (-not (Test-Path -LiteralPath $b -PathType Leaf)) { Remove-Item -LiteralPath $dir -Recurse -Force; Stop-Install "$f holds no tsp" }
    [IO.File]::WriteAllText((Join-Path $bin "use-$os"), "${os}_$arch`n")
    "binary staged: $b"
}

function HereOs { if ($IsLinux) { 'linux' } elseif ($IsMacOS) { 'darwin' } else { 'windows' } }
function Here {
    $cpu = "$env:PROCESSOR_ARCHITEW6432 $env:PROCESSOR_ARCHITECTURE"
    if ($unix) { $cpu = uname -m }
    if ($cpu -match 'ARM64|aarch64|arm64') { "$(HereOs) arm64" } else { "$(HereOs) amd64" }
}

function UseOf($os) {   # the folder `get binary` last staged for that OS
    $use = Join-Path (Join-Path $stage 'bin') "use-$os"
    if (Test-Path -LiteralPath $use) { (Get-Content -LiteralPath $use -TotalCount 1).Trim() }
}

function StagedBinary {   # the checked binary this machine installs
    $use = UseOf (HereOs)
    $b = if ($use) { Join-Path (Join-Path (Join-Path $stage 'bin') $use) $exe }
    if (-not $b -or -not (Test-Path -LiteralPath $b -PathType Leaf)) { Stop-Install "no staged binary for $(HereOs): get binary $(HereOs) <arch>" }
    $b
}

function WhatIs($p) {   # told by its sha256, never by running it
    if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { return 'unknown, not a file. not run' }
    $h = Sha $p
    $bin = Join-Path $stage 'bin'
    if (Test-Path -LiteralPath $bin) {
        foreach ($b in (Get-ChildItem -LiteralPath $bin -Recurse -File | Where-Object { $_.Name -in 'tsp', 'tsp.exe' })) {
            if ((Sha $b.FullName) -eq $h) { return "ours, the same file as the staged binary of release $(Tag)" }
        }
    }
    if (Test-Path -LiteralPath $kept) {
        $was = @(Get-Content -LiteralPath $kept | Where-Object { $_ -like "binary $h *" } | ForEach-Object { ($_ -split ' ')[2] })
        if ($was) { return "ours, release $($was[-1]), as this installer recorded it" }
    }
    'unknown, not a file this installer put there. not run'
}

function Target($t) { if ($t) { Full $t; $t } else { Join-Path (Join-Path (Join-Path $local 'Programs') 'tsp') $exe } }

function Look-Binary($t) {   # reads, hashes, and runs nothing
    $t = Target $t
    "target: $t"
    Links $t
    if (-not (Test-Path -LiteralPath $t)) { 'state: absent' } else { "state: $(WhatIs $t)" }
    $p = Get-Command tsp -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $p) { 'on PATH: no tsp' }
    elseif ($p.Source -eq $t) { 'on PATH: the target' }
    else { "on PATH: $($p.Source), $(WhatIs $p.Source). a shell finds that one, not the target" }
    $on = ($env:PATH -split [IO.Path]::PathSeparator) -contains (Split-Path $t -Parent)
    "target's folder on PATH: $(if ($on) { 'yes' } else { 'no' })"
}

function Backup($p) {   # move what is there to a new backup folder, and return where it went
    $keep = Join-Path (Join-Path $data 'backup') ([guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $keep -Force | Out-Null
    $to = Join-Path $keep (Split-Path $p -Leaf)
    Move-Item -LiteralPath $p -Destination $to
    $to
}

function Put-Binary($how, $t) {
    $t = Target $t
    $b = StagedBinary
    $found = @(Links $t)
    if ($found) { Stop-Install "nothing written, a link is in the way. $found" }
    Preflight
    if (Test-Path -LiteralPath $t -PathType Container) { Stop-Install "$t is a folder" }
    if ((Test-Path -LiteralPath $t -PathType Leaf) -and (Sha $t) -eq (Sha $b)) { Note "reused $t"; "same: $t"; return }
    if ((Test-Path -LiteralPath $t) -and $how -ne 'replace') { Stop-Install "$t exists: look, ask, then replace" }
    $dir = Split-Path $t -Parent
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $new = NewFolder $dir
    $candidate = Join-Path $new $exe
    Copy-Item -LiteralPath $b -Destination $candidate
    if ($unix) { chmod 755 $candidate }
    $v = $null
    try { $v = & $candidate version | Select-Object -First 1 } catch { $v = $null }
    if (-not $v -or $LASTEXITCODE -ne 0) {
        Remove-Item -LiteralPath $new -Recurse -Force
        Stop-Install "nothing replaced, the new binary doesn't run here"
    }
    if (Test-Path -LiteralPath $t) { Note "replaced $t backup $(Backup $t)" } else { Note "created $t" }
    Move-Item -LiteralPath $candidate -Destination $t
    Remove-Item -LiteralPath $new -Force
    Note "binary $(Sha $t) $(Tag) $t"
    "installed: $t, $v"
}

function Tree($d) {   # every file under a folder with its hash, to compare two folders
    $root = (Resolve-Path -LiteralPath $d).Path
    Get-ChildItem -LiteralPath $d -Recurse -File -Force |
        ForEach-Object { $_.FullName.Substring($root.Length).Replace('\', '/') + ' ' + (Sha $_.FullName) } | Sort-Object
}
function Same($a, $b) {
    $x = @(Tree $a); $y = @(Tree $b)
    if (-not $x -or -not $y) { return $false }
    -not (Compare-Object $x $y)
}

function Look-Skill($kind, $folder) {
    $src = Staged $kind
    if (-not (Test-Path -LiteralPath (Join-Path $src 'SKILL.md'))) { Stop-Install "no staged skill for ${kind}: get skill $kind" }
    Full $folder
    $d = Join-Path $folder 'tsp'
    "target: $d"
    Links $d
    if (-not (Test-Path -LiteralPath $d)) { 'state: absent' }
    elseif (Same $src $d) { 'state: same' }
    elseif (Test-Path -LiteralPath (Join-Path $d 'VERSION')) { "state: differs, installed $(VersionIn $d)" }
    else { 'state: differs, with no VERSION. not from this installer' }
}

function Put-Skill($how, $kind, $folder) {
    $src = Staged $kind
    if (-not (Test-Path -LiteralPath (Join-Path $src 'SKILL.md'))) { Stop-Install "no staged skill for ${kind}: get skill $kind" }
    Full $folder
    $d = Join-Path $folder 'tsp'
    $found = @(Links $d)
    if ($found) { Stop-Install "nothing written, a link is in the way. $found" }
    Preflight
    $shared = Join-Path (Join-Path $HOME '.agents') 'skills'
    $above = Split-Path $folder -Parent
    if (-not (Test-Path -LiteralPath $above) -and [IO.Path]::GetFullPath($folder) -ne [IO.Path]::GetFullPath($shared)) {
        Stop-Install "$above is not there: not creating a harness's folder on a guess"
    }
    if (Test-Path -LiteralPath $d) {
        if (Same $src $d) { Note "reused $d"; "same: $d"; return }
        if ($how -ne 'replace') { Stop-Install "$d exists and differs: look, ask, then replace" }
    }
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    $new = NewFolder $folder
    Copy-Item -LiteralPath $src -Destination (Join-Path $new 'tsp') -Recurse
    if (Test-Path -LiteralPath $d) { Note "replaced $d backup $(Backup $d)" } else { Note "created $d" }
    Move-Item -LiteralPath (Join-Path $new 'tsp') -Destination $d
    Remove-Item -LiteralPath $new -Force
    "installed: $d, $(VersionIn $d)"
}

function Has($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Under($parts) { $p = $HOME; foreach ($x in $parts) { $p = Join-Path $p $x }; $p }

function Harnesses {
    $codex = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Under '.codex' }
    $found = @()
    if ((Has claude) -or (Test-Path (Under '.claude'))) { $found += 'claude-code' }
    if ((Has codex) -or (Test-Path $codex)) { $found += 'codex' }
    if ((Has copilot) -or (Test-Path (Under '.copilot'))) { $found += 'copilot-cli' }
    if ((Has cursor) -or (Has cursor-agent) -or (Test-Path (Under '.cursor'))) { $found += 'cursor' }
    if ((Has gemini) -or (Test-Path (Under '.gemini'))) { $found += 'gemini-cli' }
    if ((Has opencode) -or (Test-Path (Under '.config', 'opencode'))) { $found += 'opencode' }
    if ((Has windsurf) -or (Test-Path (Under '.codeium', 'windsurf')) -or (Test-Path (Under '.config', 'devin'))) { $found += 'windsurf' }
    "harnesses: $(if ($found) { $found -join ' ' } else { 'none' })"
    $shared = Under '.agents', 'skills'
    function Dest($kind, $d, $readers) {
        $r = @($readers | Where-Object { $found -contains $_ })
        if (-not $r) { return }
        if (-not (Test-Path -LiteralPath (Split-Path $d -Parent)) -and $d -ne $shared) { return }
        $who = $r -join ' '
        if ($d -eq $shared) { $who += ', and any other tool that reads this shared folder' }
        $tsp = Join-Path $d 'tsp'
        if (Test-Path -LiteralPath (Join-Path $tsp 'VERSION')) { $s = "tsp there: $(VersionIn $tsp)" }
        elseif (Test-Path -LiteralPath $tsp) { $s = 'tsp there: no VERSION, not from this installer' }
        else { $s = 'no tsp there' }
        "dest $d | artifact: $kind | read by: $who | $s"
    }
    Dest 'agents' $shared 'codex', 'copilot-cli', 'cursor', 'gemini-cli', 'opencode', 'windsurf'
    $default = Under '.claude'
    $claude = @($default, $env:CLAUDE_CONFIG_DIR, [Environment]::GetEnvironmentVariable('CLAUDE_CONFIG_DIR', 'User'))
    $claude += Get-ChildItem -LiteralPath $HOME -Directory -Force -Filter '.claude-*' -ErrorAction SilentlyContinue |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'settings.json') } | ForEach-Object { $_.FullName }
    foreach ($c in ($claude | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) } | Select-Object -Unique)) {
        if ($c -eq $default) { Dest 'claude' (Join-Path $c 'skills') 'claude-code', 'cursor', 'opencode' }
        else { Dest 'claude' (Join-Path $c 'skills') 'claude-code' }
    }
    if ($codex -eq (Under '.codex')) { Dest 'agents' (Join-Path $codex 'skills') 'codex', 'cursor' }
    else { Dest 'agents' (Join-Path $codex 'skills') 'codex' }
    Dest 'agents' (Under '.copilot', 'skills') 'copilot-cli'
    Dest 'cursor' (Under '.cursor', 'skills') 'cursor'
    Dest 'gemini' (Under '.gemini', 'skills') 'gemini-cli'
    Dest 'opencode' (Under '.config', 'opencode', 'skills') 'opencode'
    Get-ChildItem -LiteralPath (Under '.codeium') -Directory -Filter 'windsurf*' -ErrorAction SilentlyContinue |
        ForEach-Object { Dest 'windsurf' (Join-Path $_.FullName 'skills') 'windsurf' }
    Dest 'windsurf' (Under '.config', 'devin', 'skills') 'windsurf'
}

function Pack($os, $items) {   # one archive of exactly what another machine was approved for. items: binary, or an artifact
    $list = @('tag', $(if ($os -eq 'windows') { 'tsp-install.ps1' } else { 'tsp-install.sh' }))
    foreach ($item in $items) {
        if ($item -eq 'binary') {
            $use = UseOf $os
            if (-not $use) { Stop-Install "no staged binary for ${os}: get binary $os <arch>" }
            $list += "bin/use-$os", "bin/$use"
        } else {
            if (-not (Test-Path -LiteralPath (Join-Path (Staged $item) 'SKILL.md'))) { Stop-Install "no staged skill for ${item}: get skill $item" }
            $list += "skill/$item"
        }
    }
    foreach ($f in $list) { if (-not (Test-Path -LiteralPath (Join-Path $stage $f))) { Stop-Install "$f is not in the staging folder" } }
    $ship = Join-Path $stage 'ship.tar'
    tar -C $stage -cf $ship @list
    if ($LASTEXITCODE -ne 0) { Stop-Install "ship.tar can't be written" }
    "packed: $ship"
    "holds: $($list -join ' ')"
}

function Undo {   # what takes each recorded step back, newest first. printed, never run
    $lines = @(Get-Content -LiteralPath (Join-Path $stage 'record'))
    [array]::Reverse($lines)
    foreach ($line in $lines) {
        $op, $rest = $line -split ' ', 2
        switch ($op) {
            'created' { "undo: delete $rest" }
            'replaced' {
                $at = $rest.LastIndexOf(' backup ')
                "undo: delete $($rest.Substring(0, $at)), then move $($rest.Substring($at + 8)) back there"
            }
            'reused' { "undo: nothing. $rest was there before this install" }
            'edited' { "undo: take the edit back. $rest" }
        }
    }
}

function Finish {   # save the record where a later session finds it, and print it with its undo
    $record = Join-Path $stage 'record'
    if (-not (Test-Path -LiteralPath $record)) { 'nothing was written here'; "staging folder, to delete: $stage"; return }
    Preflight
    New-Item -ItemType Directory -Path $data -Force | Out-Null
    if (-not (Test-Path -LiteralPath $kept)) { Note "created $kept" }
    $tag = if (Test-Path -LiteralPath (Join-Path $stage 'tag')) { Tag } else { 'unknown' }
    Add-Content -LiteralPath $kept -Value "# $tag $(Get-Date -Format yyyy-MM-dd)"
    Get-Content -LiteralPath $record | Add-Content -LiteralPath $kept
    Get-Content -LiteralPath $record | Where-Object { $_ -notlike 'binary *' }
    Undo
    "kept in: $kept"
    "staging folder, to delete: $stage"
}

$usage = 'usage: harnesses | here | release <tag> | get skill <artifact> | get binary <os> <arch> | get file <pattern> | look|put|replace binary [path] | look|put|replace skill <artifact> <folder> | pack <os> <binary or artifact>... | note <created|replaced|reused|edited> <what> | finish'
$verb, $what, $a, $b = $args
switch ("$verb $what") {
    'harnesses ' { Harnesses }
    'here ' { Here }
    'finish ' { Finish }
    'get skill' { if (-not $a) { Stop-Install 'get skill <artifact>' }; Get-Skill $a }
    'get binary' { if (-not $a -or -not $b) { Stop-Install 'get binary <os> <arch>' }; Get-Binary $a $b }
    'get file' { if (-not $a) { Stop-Install 'get file <pattern>' }; Fetch $a }
    'look binary' { Look-Binary $a }
    'put binary' { Put-Binary 'put' $a }
    'replace binary' { Put-Binary 'replace' $a }
    'look skill' { if (-not $a -or -not $b) { Stop-Install 'look skill <artifact> <skills folder>' }; Look-Skill $a $b }
    'put skill' { if (-not $a -or -not $b) { Stop-Install 'put skill <artifact> <skills folder>' }; Put-Skill 'put' $a $b }
    'replace skill' { if (-not $a -or -not $b) { Stop-Install 'replace skill <artifact> <skills folder>' }; Put-Skill 'replace' $a $b }
    default {
        $rest = @($args | Select-Object -Skip 1)
        if ($verb -eq 'release' -and $what) { Set-Release $what }
        elseif ($verb -eq 'pack' -and $what) { Pack $what @($args | Select-Object -Skip 2) }
        elseif ($verb -eq 'note' -and $what -cin 'created', 'replaced', 'reused', 'edited' -and $rest.Count -gt 1) { Note ($rest -join ' ') }
        else { Stop-Install $usage }
    }
}
