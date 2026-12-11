"""The TSP language server (`tsp lsp`) for sublimelsp/LSP. Without LSP installed, the package still highlights.

`tsp` is a common name (TypeSpec, Debian's task-spooler), so a `tsp` is ours only when `tsp --help` exits 0 and says
"Type-Safe Prototyping"; nothing else ever runs on one that doesn't.
"""
import os
import subprocess

import sublime

SETTINGS = "LSP-tsp.sublime-settings"
IDENTITY = "Type-Safe Prototyping"
PROBE_TIMEOUT_S = 3
INSTALL_HINT = (
    "Build it from the TSP repo (go build ./cmd/tsp) and put it on PATH, "
    "or set tsp_path in Preferences > Package Settings > LSP > Servers > LSP-tsp."
)

_probed = {}
"""(path, mtime, size) -> True/False, for definite answers only: a timeout or a failed start is asked again next time."""


def is_standalone_server(path):
    """tsp-lsp, the standalone server from before the tsp binary, speaks LSP with no arguments."""
    return os.path.splitext(os.path.basename(path))[0] == "tsp-lsp"


def is_tsp(path):
    """`<path> --help`, once per version of the file."""
    try:
        stat = os.stat(path)
    except OSError:
        return False
    key = (path, stat.st_mtime, stat.st_size)
    if key in _probed:
        return _probed[key]
    try:
        done = subprocess.run(
            [path, "--help"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            timeout=PROBE_TIMEOUT_S,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    _probed[key] = done.returncode == 0 and IDENTITY in done.stdout.decode("utf-8", "replace")
    return _probed[key]


def on_path(name, path_env):
    names = [name + ".exe"] if sublime.platform() == "windows" else [name]
    seen, found = set(), []
    for folder in filter(None, path_env.split(os.pathsep)):
        for candidate in (os.path.join(folder, n) for n in names):
            real = os.path.realpath(candidate)
            if real not in seen and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
                seen.add(real)
                found.append(candidate)
    return found


def lookup(configured=None, path_env=None):
    """(binary, None) or (None, why): the tsp_path setting when set (and only it), else each tsp on PATH that is
    TSP's, else tsp-lsp on PATH."""
    if configured is None:
        configured = sublime.load_settings(SETTINGS).get("tsp_path") or ""
    configured = os.path.expanduser(configured.strip())
    if path_env is None:
        path_env = os.environ.get("PATH", "")
    if configured:
        if not (os.path.isfile(configured) and os.access(configured, os.X_OK)):
            return None, "tsp_path is not an executable file: " + configured
        if is_standalone_server(configured) or is_tsp(configured):
            return configured, None
        return None, "tsp_path is not TSP: `{} --help` doesn't say \"{}\"".format(configured, IDENTITY)
    for candidate in on_path("tsp", path_env):
        if is_tsp(candidate):
            return candidate, None
    servers = on_path("tsp-lsp", path_env)
    if servers:
        return servers[0], None
    return None, "no TSP binary on PATH (a tsp whose --help says \"{}\", or tsp-lsp)".format(IDENTITY)


def server_command(binary):
    return [binary] if is_standalone_server(binary) else [binary, "lsp"]


def off_message(why):
    return "TSP language server is off: {}. {}".format(why, INSTALL_HINT)


try:
    from LSP.plugin import AbstractPlugin, register_plugin, unregister_plugin
except ImportError:
    AbstractPlugin = None

try:
    from LSP.plugin import PluginStartError
except ImportError:
    PluginStartError = RuntimeError  # older LSP: any exception from on_pre_start also stops the start


if AbstractPlugin is not None:

    class TspLanguageServer(AbstractPlugin):
        _notified = False

        @classmethod
        def name(cls):
            return "LSP-tsp"

        @classmethod
        def configuration(cls):
            return sublime.load_settings(SETTINGS), "Packages/TSP/" + SETTINGS

        @classmethod
        def can_start(cls, window, initiating_view, workspace_folders, configuration):
            binary, why = lookup()
            if binary:
                return None
            message = off_message(why)
            if not cls._notified:
                cls._notified = True
                print(message)
            return message

        @classmethod
        def on_pre_start(cls, window, initiating_view, workspace_folders, configuration):
            binary, why = lookup()
            if not binary:
                raise PluginStartError(off_message(why))
            configuration.command = server_command(binary)
            return None

    def plugin_loaded():
        register_plugin(TspLanguageServer)

    def plugin_unloaded():
        unregister_plugin(TspLanguageServer)
