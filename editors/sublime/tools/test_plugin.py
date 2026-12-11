"""plugin.py's binary lookup against fake binaries, with a stub `sublime` module. Usage: test_plugin.py <package-dir>"""
import importlib.util
import os
import stat
import sys
import tempfile
import time
import types

package = sys.argv[1]
settings = {}
sys.modules["sublime"] = types.SimpleNamespace(platform=lambda: "linux", load_settings=lambda name: settings)


class PluginStartError(Exception):
    pass


class AbstractPlugin:
    pass


lsp = types.ModuleType("LSP")
lsp.plugin = types.SimpleNamespace(AbstractPlugin=AbstractPlugin, PluginStartError=PluginStartError,
                                   register_plugin=lambda cls: None, unregister_plugin=lambda cls: None)
sys.modules["LSP"], sys.modules["LSP.plugin"] = lsp, lsp.plugin
spec = importlib.util.spec_from_file_location("tsp_plugin", os.path.join(package, "plugin.py"))
plugin = importlib.util.module_from_spec(spec)
spec.loader.exec_module(plugin)

OURS = "tsp: the Type-Safe Prototyping language"
work = tempfile.mkdtemp()
mark = os.path.join(work, "ran")


def script(name, body):
    folder = tempfile.mkdtemp(dir=work)
    path = os.path.join(folder, name)
    with open(path, "w") as f:
        f.write("#!/bin/sh\n" + body + "\n")
    os.chmod(path, os.stat(path).st_mode | stat.S_IXUSR)
    return path


foreign = script("tsp", "if [ \"$1\" = --help ]; then echo 'TypeSpec compiler'; exit 0; fi\ntouch '%s'" % mark)
ours = script("tsp", "if [ \"$1\" = --help ]; then echo '%s'; exit 0; fi\nexit 2" % OURS)
server = script("tsp-lsp", "exit 0")
slow = script("tsp", "sleep 20; echo '%s'" % OURS)
d = os.path.dirname
both = lambda *paths: os.pathsep.join(d(p) for p in paths)

checks = []


def check(name, got, want):
    checks.append((name, got == want, got, want))


check("foreign tsp first on PATH is skipped", plugin.lookup("", both(foreign, ours))[0], ours)
check("foreign tsp alone falls back to tsp-lsp", plugin.lookup("", both(foreign, server))[0], server)
check("only a foreign tsp: not found", plugin.lookup("", d(foreign))[0], None)
binary, why = plugin.lookup(foreign, d(ours))
check("foreign tsp in tsp_path is refused, saying why", (binary, "is not TSP" in why), (None, True))
check("our tsp in tsp_path", plugin.lookup(ours, "")[0], ours)
check("tsp-lsp in tsp_path, no probe", plugin.lookup(server, "")[0], server)
started = time.time()
check("a --help that hangs is not ours", plugin.lookup(slow, "")[0], None)
check("the probe gives up within its timeout", time.time() - started < 10, True)
check("nothing but --help ran on the foreign tsp", os.path.exists(mark), False)
check("server command for tsp", plugin.server_command(ours), [ours, "lsp"])
check("server command for tsp-lsp", plugin.server_command(server), [server])

# a slow first --help (a timeout) is asked again; a definite "not ours" is not
flag = os.path.join(work, "warm")
cold = script("tsp", "if [ ! -e '%s' ]; then sleep 20; fi\necho '%s'" % (flag, OURS))
check("a timed-out probe says not found", plugin.lookup(cold, "")[0], None)
open(flag, "w").close()
check("the same binary is asked again and found", plugin.lookup(cold, "")[0], cold)
count = os.path.join(work, "count")
counted = script("tsp", "echo x >> '%s'; echo 'TypeSpec compiler'" % count)
plugin.lookup(counted, "")
plugin.lookup(counted, "")
check("a definite not-ours is asked once", open(count).read().count("x"), 1)
missing = os.path.join(work, "gone", "tsp")
check("a binary that can't start is not cached", (plugin.lookup(missing, "")[0], any(k[0] == missing for k in plugin._probed)), (None, False))

# the LSP hooks: no start on the default command when the binary is gone by on_pre_start
server_class = plugin.TspLanguageServer
config = types.SimpleNamespace(command=None)
settings["tsp_path"] = ours
check("can_start passes with our tsp", server_class.can_start(None, None, [], config), None)
server_class.on_pre_start(None, None, [], config)
check("on_pre_start sets the command", config.command, [ours, "lsp"])
config.command = None
os.chmod(ours, 0o644)
try:
    server_class.on_pre_start(None, None, [], config)
    aborted = False
except PluginStartError as e:
    aborted = "is not an executable file" in str(e)
check("on_pre_start aborts when the final lookup fails", (aborted, config.command), (True, None))
with open(os.path.join(package, "LSP-tsp.sublime-settings")) as f:
    check("no default command in the settings", '"command"' in f.read(), False)

for name, ok, got, want in checks:
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else ": got %r, want %r" % (got, want)))
failed = sum(not ok for _, ok, _, _ in checks)
print("plugin.py: %d of %d checks" % (len(checks) - failed, len(checks)))
sys.exit(1 if failed else 0)
