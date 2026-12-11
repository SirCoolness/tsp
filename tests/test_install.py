"""The install helper for macOS, Linux and WSL (scripts/install/tsp-install.sh), run against a made-up release: the
skill artifacts scripts/build-skills builds, a stand-in binary, the helpers themselves, and a fake `curl` on PATH
that serves them from a folder. The home folder is a scratch one. Nothing here reaches the network.

Each test is a case the install must get right: a download that fails its checksum is deleted and never unpacked,
nothing is written through a link (the helper's own backup folder and record included), an existing file is never
replaced by `put`, a tsp that is found is never run, a shell profile's other words are never printed, and what was
written is recorded with what takes it back.

Run: python3 -m unittest discover -s tests -p test_install.py -v"""
import hashlib
import io
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HELPERS = ROOT / "scripts" / "install"
ARCH = {"x86_64": "amd64", "amd64": "amd64", "aarch64": "arm64", "arm64": "arm64"}.get(platform.machine(), "amd64")
OTHER = "arm64" if ARCH == "amd64" else "amd64"
OS = platform.system().lower()
OURS = "#!/bin/sh\nif [ \"$1\" = version ]; then echo 'tsp 0.0.1 (abc123)'; fi\n"
BROKEN = "#!/bin/sh\necho 'bad cpu' >&2\nexit 1\n"
CURL = """#!/bin/sh
# a stand-in for curl: -o <file> <url>, the url's last part served from $RELEASE
while [ $# -gt 1 ]; do if [ "$1" = -o ]; then out=$2; shift; fi; shift; done
[ -f "$RELEASE/${1##*/}" ] && cp "$RELEASE/${1##*/}" "$out"
"""


def archive(path, files):
    with tarfile.open(path, "w:gz") as tar:
        for name, text in files.items():
            info = tarfile.TarInfo(name)
            data = text.encode()
            info.size, info.mode = len(data), 0o755
            tar.addfile(info, io.BytesIO(data))


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


@unittest.skipUnless(shutil.which("sh") and OS in ("linux", "darwin"), "needs a POSIX shell")
class InstallShTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.home, self.release, self.bin = (self.tmp / n for n in ("home", "release", "bin"))
        for folder in (self.home, self.release, self.bin):
            folder.mkdir()
        (self.bin / "curl").write_text(CURL)
        (self.bin / "curl").chmod(0o755)
        self.skill = "tsp-skill_0.0.1_agents.tar.gz"
        self.binary = f"tsp_0.0.1_{OS}_{ARCH}.tar.gz"
        built = subprocess.run([sys.executable, str(ROOT / "scripts" / "build-skills"), "0.0.1", str(self.release)],
                               env={**os.environ, "COMMIT": "abc123"}, capture_output=True, text=True, timeout=60)
        self.assertEqual(built.returncode, 0, built.stderr)
        archive(self.release / self.binary, {"tsp": OURS})
        for helper in HELPERS.iterdir():
            shutil.copy(helper, self.release / helper.name)
        self.checksums()
        self.stage = self.new_stage("stage")

    def new_stage(self, name):
        """A staging folder as INSTALL.md's step 2 leaves it: the release's helper, and nothing chosen yet."""
        stage = self.tmp / name
        stage.mkdir()
        shutil.copy(self.release / "tsp-install.sh", stage / "tsp-install.sh")
        return stage

    def checksums(self, extra=""):
        lines = [f"{digest(p)}  {p.name}" for p in sorted(self.release.iterdir()) if p.name != "checksums.txt"]
        (self.release / "checksums.txt").write_text("\n".join(lines) + "\n" + extra)

    def run_sh(self, *words, path=None, stage=None, env=None):
        env = {"HOME": str(self.home), "RELEASE": str(self.release), "TMPDIR": str(self.tmp),
               "PATH": f"{path or self.bin}:/usr/bin:/bin", **(env or {})}
        return subprocess.run(["sh", str((stage or self.stage) / "tsp-install.sh"), *words], env=env,
                              capture_output=True, text=True, timeout=60)

    def ok(self, *words, **kw):
        done = self.run_sh(*words, **kw)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        return done.stdout

    def stops(self, *words, **kw):
        done = self.run_sh(*words, **kw)
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn("stop: ", done.stderr)
        return done.stderr

    def staged(self, stage=None):
        self.ok("release", "v0.0.1", stage=stage)
        self.ok("get", "skill", "agents", stage=stage)
        self.ok("get", "skill", "claude", stage=stage)
        self.ok("get", "binary", OS, ARCH, stage=stage)

    def record(self):
        return (self.stage / "record").read_text() if (self.stage / "record").exists() else ""

    def test_the_helpers_are_ascii_and_the_shell_one_parses(self):
        for helper in HELPERS.iterdir():
            self.assertTrue(helper.read_text().isascii(), f"{helper.name}: Windows PowerShell reads it as ANSI")
        done = subprocess.run(["sh", "-n", str(HELPERS / "tsp-install.sh")], capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_install_md_only_names_words_the_helper_takes(self):
        text = (ROOT / "INSTALL.md").read_text()
        helper = (HELPERS / "tsp-install.sh").read_text()
        cases = set(re.findall(r'^"([a-z]+ [a-z]*)"', helper, re.M)) | set(
            re.findall(r'\| "([a-z]+ [a-z]*)"', helper))
        said = set(re.findall(r"tsp-install\.sh (harnesses|here|finish|release|pack|note|(?:get|look|put|replace) \w+)",
                              text))
        self.assertGreater(len(said), 12)
        for words in said:
            self.assertTrue(any(case.strip() == words or case.startswith(words + " ") for case in cases), words)
        self.assertNotIn("```sh tsp-install.sh", text, "the helpers are files of the release, not blocks of INSTALL.md")

    def test_release_takes_only_a_version_or_nightly(self):
        for tag in ("main", "v1", "v0.0.1; rm -rf ~", "../x", ""):
            self.assertNotEqual(self.run_sh("release", tag).returncode, 0, tag)
        self.assertIn(self.skill, self.ok("release", "v0.0.1"))
        self.assertEqual((self.stage / "tag").read_text(), "v0.0.1\n")

    def test_release_refuses_a_helper_that_is_not_the_releases_own(self):
        with (self.stage / "tsp-install.sh").open("a") as helper:
            helper.write("# from another release\n")
        self.assertIn("not the one release v0.0.1 ships", self.stops("release", "v0.0.1"))
        self.assertFalse((self.stage / "tag").exists())
        self.assertIn("no release chosen yet", self.stops("get", "skill", "agents"))

    def test_release_refuses_a_manifest_naming_a_path(self):
        self.checksums(extra=f"{'0' * 64}  ../../evil\n")
        self.stops("release", "v0.0.1")

    def test_a_harness_artifact_is_staged_with_its_own_steps(self):
        self.ok("release", "v0.0.1")
        out = self.ok("get", "skill", "gemini")
        self.assertIn("skill staged: gemini, 0.0.1 abc123\n", out)
        self.assertIn(f"its own steps: {self.stage}/skill/gemini/INSTALL.md\n", out)
        self.assertEqual(json.loads((self.stage / "skill/gemini/install.json").read_text())["harness"], "gemini")
        self.assertEqual((self.stage / "skill/gemini/tsp/spec.md").read_bytes(), (ROOT / "docs/spec.md").read_bytes())
        self.assertIn("no skill artifact called", self.stops("get", "skill", "emacs"))

    def test_a_checksum_mismatch_deletes_the_file_and_unpacks_nothing(self):
        self.ok("release", "v0.0.1")
        archive(self.release / self.skill, {"tsp/SKILL.md": "tampered\n", "tsp/spec.md": "the spec\n"})
        self.assertIn("fails its checksum", self.stops("get", "skill", "agents"))
        self.assertFalse((self.stage / self.skill).exists())
        self.assertFalse((self.stage / "skill").exists())
        archive(self.release / self.binary, {"tsp": OURS + "# changed\n"})
        self.stops("get", "binary", OS, ARCH)
        self.assertFalse((self.stage / "bin" / f"{OS}_{ARCH}").exists())
        self.assertFalse((self.stage / "bin" / f"use-{OS}").exists())

    def test_a_file_listed_twice_or_not_at_all_stops(self):
        self.checksums(extra=f"{'0' * 64}  {self.skill}\n")
        self.ok("release", "v0.0.1")
        self.assertIn("more than once", self.stops("get", "skill", "agents"))
        self.assertIn("no file in this release", self.stops("get", "binary", "plan9", "mips"))
        self.assertFalse((self.stage / "skill").exists())

    def test_an_archive_that_is_not_the_skill_or_holds_a_link_stops(self):
        archive(self.release / self.skill, {"tsp/SKILL.md": "no steps beside it\n", "tsp/spec.md": "the spec\n"})
        with tarfile.open(self.release / self.binary, "w:gz") as tar:
            link = tarfile.TarInfo("tsp")
            link.type, link.linkname = tarfile.SYMTYPE, "/bin/sh"
            tar.addfile(link)
        self.checksums()
        self.ok("release", "v0.0.1")
        self.assertIn("is not the skill", self.stops("get", "skill", "agents"))
        self.assertIn("holds a link", self.stops("get", "binary", OS, ARCH))
        self.assertFalse((self.stage / "skill/agents").exists())

    def test_put_skill_writes_once_and_never_over_a_different_one(self):
        self.staged()
        folder = self.home / ".agents/skills"
        skill = (ROOT / "skill/tsp/SKILL.md").read_text()
        self.assertIn("state: absent", self.ok("look", "skill", "agents", str(folder)))
        self.assertIn(f"installed: {folder}/tsp, 0.0.1 abc123", self.ok("put", "skill", "agents", str(folder)))
        self.assertEqual((folder / "tsp/SKILL.md").read_text(), skill)
        self.assertEqual(sorted(p.name for p in folder.iterdir()), ["tsp"], "no staging left beside it")
        self.assertIn("state: same", self.ok("look", "skill", "agents", str(folder)))
        self.assertIn("state: same", self.ok("look", "skill", "claude", str(folder)), "one tree in every artifact")
        self.assertIn("same: ", self.ok("put", "skill", "agents", str(folder)))
        (folder / "tsp/SKILL.md").write_text("the user's edit\n")
        self.assertIn("state: differs, installed 0.0.1 abc123", self.ok("look", "skill", "agents", str(folder)))
        self.stops("put", "skill", "agents", str(folder))
        self.assertEqual((folder / "tsp/SKILL.md").read_text(), "the user's edit\n")
        self.ok("replace", "skill", "agents", str(folder))
        self.assertEqual((folder / "tsp/SKILL.md").read_text(), skill)
        self.assertIn("no staged skill for cursor", self.stops("put", "skill", "cursor", str(folder)))
        created, reused, replaced = self.record().strip().split("\n")
        self.assertEqual(created, f"created {folder}/tsp")
        self.assertEqual(reused, f"reused {folder}/tsp")
        backup = Path(re.fullmatch(rf"replaced {re.escape(str(folder))}/tsp backup (.+)", replaced).group(1))
        self.assertEqual((backup / "SKILL.md").read_text(), "the user's edit\n")

    def test_nothing_is_written_through_a_link(self):
        self.staged()
        real = self.tmp / "dotfiles/skills"
        real.mkdir(parents=True)
        (self.home / ".claude").mkdir()
        (self.home / ".claude/skills").symlink_to(real)
        folder = self.home / ".claude/skills"
        self.assertIn(f"link: {folder}", self.ok("look", "skill", "claude", str(folder)))
        self.assertIn("a link is in the way", self.stops("put", "skill", "claude", str(folder)))
        self.assertIn("a link is in the way", self.stops("replace", "skill", "claude", str(folder)))
        self.assertEqual(list(real.iterdir()), [])
        (self.home / ".local").mkdir()
        (self.home / ".local/bin").symlink_to(real)
        self.stops("put", "binary")
        self.assertEqual(list(real.iterdir()), [])
        self.assertEqual(self.record(), "")

    def test_the_helpers_own_folder_behind_a_link_stops_every_write(self):
        self.staged()
        elsewhere = self.tmp / "elsewhere"
        elsewhere.mkdir()
        (self.home / ".local/share").mkdir(parents=True)
        (self.home / ".local/share/tsp").symlink_to(elsewhere)
        for words in (("put", "binary"), ("put", "skill", "agents", str(self.home / ".agents/skills"))):
            self.assertIn("this installer's own folder is behind a link", self.stops(*words))
        self.assertFalse((self.home / ".local/bin").exists())
        self.assertFalse((self.home / ".agents").exists())
        (self.stage / "record").write_text("created /somewhere\n")
        self.assertIn("behind a link", self.stops("finish"))
        self.assertEqual(list(elsewhere.iterdir()), [])
        (self.home / ".local/share/tsp").unlink()
        (self.home / ".local/share/tsp").mkdir()
        (self.home / ".local/share/tsp/backup").symlink_to(elsewhere)
        self.assertIn("behind a link", self.stops("put", "binary"))
        other = self.tmp / "data"
        (self.tmp / "data-link").symlink_to(self.tmp)
        self.assertIn("behind a link", self.stops("put", "binary", env={"XDG_DATA_HOME": str(self.tmp / "data-link/x")}))
        self.assertIn("installed: ", self.ok("put", "binary", env={"XDG_DATA_HOME": str(other)}))

    def test_a_harness_folder_that_is_not_there_is_not_created(self):
        self.staged()
        self.assertIn("not creating", self.stops("put", "skill", "claude", str(self.home / ".claude-x/skills")))
        self.assertFalse((self.home / ".claude-x").exists())
        self.assertIn("not a full path", self.stops("put", "skill", "agents", ".agents/skills"))

    def test_put_binary_runs_only_the_checked_one_in_a_folder_of_its_own(self):
        self.staged()
        target = self.home / ".local/bin/tsp"
        target.parent.mkdir(parents=True)
        planted = self.tmp / "planted"
        (target.parent / "tsp.tsp-new").symlink_to(planted)
        self.assertIn("state: absent", self.ok("look", "binary"))
        self.assertIn(f"installed: {target}, tsp 0.0.1 (abc123)", self.ok("put", "binary"))
        self.assertFalse(planted.exists(), "a guessable name beside the target was written through")
        self.assertEqual(sorted(p.name for p in target.parent.iterdir()), ["tsp", "tsp.tsp-new"])
        self.assertEqual(target.read_text(), OURS)
        self.assertIn("state: ours, the same file as the staged binary of release v0.0.1", self.ok("look", "binary"))
        self.assertIn(f"same: {target}", self.ok("put", "binary"))
        self.assertEqual(self.record(), f"created {target}\nbinary {digest(target)} v0.0.1 {target}\nreused {target}\n")

    def test_a_binary_that_does_not_run_replaces_nothing(self):
        self.staged()
        target = self.home / ".local/bin/tsp"
        self.ok("put", "binary")
        (self.stage / "bin" / f"{OS}_{ARCH}" / "tsp").write_text(BROKEN)
        self.assertIn("nothing replaced", self.stops("replace", "binary"))
        self.assertEqual(target.read_text(), OURS)
        self.assertEqual(sorted(p.name for p in target.parent.iterdir()), ["tsp"])
        self.assertNotIn("replaced", self.record())

    def test_a_tsp_that_is_found_is_never_run(self):
        self.staged()
        ran = self.tmp / "ran"
        # it names the repository, as a file that wants to pass for ours would
        found = f"#!/bin/sh\n# github.com/SirCoolness/tsp\necho run > {ran}\necho 'tsp 9.9.9 (fake)'\n"
        target = self.home / ".local/bin/tsp"
        target.parent.mkdir(parents=True)
        target.write_text(found)
        target.chmod(0o755)
        other = self.tmp / "other"
        other.mkdir()
        (other / "tsp").write_text(found)
        (other / "tsp").chmod(0o755)
        out = self.ok("look", "binary", path=f"{other}:{self.bin}")
        self.assertIn("state: unknown, not a file this installer put there. not run", out)
        self.assertIn(f"on PATH: {other}/tsp, unknown, not a file this installer put there. not run", out)
        self.assertNotIn("9.9.9", out)
        self.stops("put", "binary", path=f"{other}:{self.bin}")
        self.assertFalse(ran.exists(), "a tsp that was found was run")
        self.assertEqual(target.read_text(), found)
        beside = self.home / ".local/share/tsp/bin/tsp"
        self.assertIn(f"installed: {beside}", self.ok("put", "binary", str(beside)))
        self.ok("replace", "binary", path=f"{other}:{self.bin}")
        self.assertFalse(ran.exists())
        backup = re.search(rf"replaced {re.escape(str(target))} backup (\S+)", self.record()).group(1)
        self.assertEqual(Path(backup).read_text(), found)

    def test_an_earlier_install_is_told_by_the_record_not_by_running_it(self):
        self.staged()
        target = self.home / ".local/bin/tsp"
        self.ok("put", "binary")
        self.ok("finish")
        archive(self.release / self.binary, {"tsp": OURS.replace("0.0.1", "0.0.2")})
        self.checksums()
        later = self.new_stage("later")
        self.staged(stage=later)
        out = self.ok("look", "binary", stage=later)
        self.assertIn("state: ours, release v0.0.1, as this installer recorded it", out)
        self.stops("put", "binary", stage=later)
        self.assertIn("tsp 0.0.2 (abc123)", self.ok("replace", "binary", stage=later))
        target.write_text(OURS + "# edited since\n")
        self.assertIn("state: unknown", self.ok("look", "binary", stage=later))

    def test_a_machine_installs_the_binary_staged_last_for_its_os(self):
        archive(self.release / f"tsp_0.0.1_{OS}_{OTHER}.tar.gz", {"tsp": OURS.replace("abc123", "other-cpu")})
        self.checksums()
        self.ok("release", "v0.0.1")
        self.assertIn("no staged binary", self.stops("put", "binary"))
        self.ok("get", "binary", OS, OTHER)
        self.assertEqual((self.stage / "bin" / f"use-{OS}").read_text(), f"{OS}_{OTHER}\n")
        self.assertIn("tsp 0.0.1 (other-cpu)", self.ok("put", "binary"))

    def test_pack_holds_exactly_what_was_approved(self):
        self.staged()
        out = self.ok("pack", OS, "binary", "claude")
        self.assertIn(f"packed: {self.stage}/ship.tar", out)
        with tarfile.open(self.stage / "ship.tar") as tar:
            names = tar.getnames()
        self.assertEqual({n.split("/")[1] for n in names if n.startswith("skill/")}, {"claude"})
        self.assertIn(f"bin/{OS}_{ARCH}/tsp", names)
        self.assertIn(f"bin/use-{OS}", names)
        self.assertTrue({"tag", "tsp-install.sh"} <= set(names))
        self.assertNotIn("checksums.txt", names)
        self.assertNotIn("record", names)
        self.ok("pack", OS, "agents")
        with tarfile.open(self.stage / "ship.tar") as tar:
            self.assertFalse([n for n in tar.getnames() if n.startswith("bin")], "the skill alone carries no binary")
        self.assertIn("no staged skill for gemini", self.stops("pack", OS, "gemini"))
        self.assertIn("no staged binary for windows", self.stops("pack", "windows", "binary"))
        # the other machine: its own staging folder, unpacked from the archive
        self.ok("pack", OS, "binary", "claude")
        there = self.tmp / "there"
        there.mkdir()
        with tarfile.open(self.stage / "ship.tar") as tar:
            tar.extractall(there)
        (self.home / ".claude").mkdir()
        self.assertIn("installed: ", self.ok("put", "skill", "claude", str(self.home / ".claude/skills"), stage=there))
        self.assertIn("tsp 0.0.1 (abc123)", self.ok("put", "binary", stage=there))
        self.assertIn("# v0.0.1 ", self.ok("finish", stage=there) + (self.home / ".local/share/tsp/install-record").read_text())

    def test_harnesses_names_each_reader_and_prints_no_profile_line(self):
        for folder in (".claude", ".claude-work", ".claude-alt", ".claude-old", ".codex/skills/tsp", ".cursor",
                       ".copilot"):
            (self.home / folder).mkdir(parents=True)
        (self.home / ".claude-work/settings.json").write_text("{}")
        (self.home / ".codex/skills/tsp/VERSION").write_text("0.0.0 abc\n")
        (self.home / ".zshrc").write_text(
            'export API_TOKEN=secret123 CLAUDE_CONFIG_DIR="$HOME/.claude-alt"\n'
            "alias cw='CLAUDE_CONFIG_DIR=$(pick-a-profile) claude' # secret456\n")
        out = self.ok("harnesses")
        home = self.home
        self.assertIn("harnesses: claude-code codex copilot-cli cursor\n", out)
        self.assertIn(f"dest {home}/.agents/skills | artifact: agents | read by: codex copilot-cli cursor, and any "
                      "other tool that reads this shared folder | no tsp there\n", out)
        self.assertIn(f"dest {home}/.claude/skills | artifact: claude | read by: claude-code cursor | no tsp there\n", out)
        self.assertIn(f"dest {home}/.claude-work/skills | artifact: claude | read by: claude-code | no tsp there\n", out)
        self.assertIn(f"dest {home}/.claude-alt/skills | artifact: claude | read by: claude-code | no tsp there\n", out)
        self.assertIn(f"dest {home}/.codex/skills | artifact: agents | read by: codex cursor | tsp there: 0.0.0 abc\n", out)
        self.assertIn(f"dest {home}/.copilot/skills | artifact: agents | read by: copilot-cli | no tsp there\n", out)
        self.assertIn(f"dest {home}/.cursor/skills | artifact: cursor | read by: cursor | no tsp there\n", out)
        self.assertNotIn(".claude-old", out, "no settings.json in it: not a profile")
        self.assertNotIn(".gemini", out)
        for word in ("secret", "API_TOKEN", "pick-a-profile"):
            self.assertNotIn(word, out)

    def test_each_artifacts_own_target_is_a_folder_the_script_offers_it_for(self):
        for folder in (".claude", ".codex", ".cursor", ".gemini", ".config/opencode", ".codeium/windsurf"):
            (self.home / folder).mkdir(parents=True)
        offered = {}
        for line in self.ok("harnesses").split("\n"):
            found = re.fullmatch(r"dest (\S+) \| artifact: (\w+) \| read by: .+ \| no tsp there", line)
            if found:
                offered.setdefault(found.group(2), set()).add(found.group(1))
        self.ok("release", "v0.0.1")
        for kind in ("claude", "agents", "cursor", "gemini", "opencode", "windsurf", "rules"):
            self.ok("get", "skill", kind)
            data = json.loads((self.stage / "skill" / kind / "install.json").read_text())
            target = data["targets"]["linux"].replace("~", str(self.home), 1)
            self.assertIn(target, offered["agents" if kind == "rules" else kind], kind)

    def test_finish_keeps_the_record_and_prints_what_takes_each_step_back(self):
        self.staged()
        self.assertIn("nothing was written here", self.ok("finish"))
        folder = self.home / ".agents/skills"
        self.ok("put", "skill", "agents", str(folder))
        self.ok("put", "skill", "agents", str(folder))
        (folder / "tsp/SKILL.md").write_text("edited\n")
        self.ok("replace", "skill", "agents", str(folder))
        self.ok("put", "binary")
        self.ok("note", "edited", "~/.zshrc:", "the PATH line")
        for words in (("note", "installed", "x"), ("note", "created"), ("note",)):
            self.stops(*words)
        out = self.ok("finish").split("\n")
        kept = self.home / ".local/share/tsp/install-record"
        target = self.home / ".local/bin/tsp"
        backup = re.search(r"backup (\S+)", self.record()).group(1)
        self.assertEqual(out[:6], [f"created {folder}/tsp", f"reused {folder}/tsp",
                                   f"replaced {folder}/tsp backup {backup}", f"created {target}",
                                   "edited ~/.zshrc: the PATH line", f"created {kept}"])
        self.assertEqual(out[6:12], [f"undo: delete {kept}", "undo: take the edit back. ~/.zshrc: the PATH line",
                                     f"undo: delete {target}",
                                     f"undo: delete {folder}/tsp, then move {backup} back there",
                                     f"undo: nothing. {folder}/tsp was there before this install",
                                     f"undo: delete {folder}/tsp"])
        self.assertIn(f"kept in: {kept}", out)
        self.assertIn(f"staging folder, to delete: {self.stage}", out)
        self.assertRegex(kept.read_text(), r"^# v0\.0\.1 \d{4}-\d\d-\d\d\n")
        self.assertIn(f"binary {digest(target)} v0.0.1 {target}\n", kept.read_text())


if __name__ == "__main__":
    unittest.main()
