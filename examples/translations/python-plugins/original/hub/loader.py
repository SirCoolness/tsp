"""Finds every module in hub/plugins, imports it, and orders the plugins it registered."""
from __future__ import annotations

import importlib
import logging
import pkgutil

from . import plugins as plugins_pkg
from .plugin import Plugin

log = logging.getLogger(__name__)


def discover() -> None:
    for info in pkgutil.iter_modules(plugins_pkg.__path__):
        if info.name.startswith("_"):
            continue
        before = set(Plugin.registry)
        importlib.import_module(f"{plugins_pkg.__name__}.{info.name}")
        added = set(Plugin.registry) - before
        if not added:
            raise RuntimeError(f"hub/plugins/{info.name}.py registered no plugin")


def load_order() -> list[type[Plugin]]:
    remaining = dict(Plugin.registry)
    ordered: list[type[Plugin]] = []
    placed: set[str] = set()
    while remaining:
        ready = sorted(
            (cls for cls in remaining.values() if all(dep in placed for dep in cls.after)),
            key=lambda c: (c.order, c.name),
        )
        if not ready:
            missing = {n: [d for d in c.after if d not in Plugin.registry] for n, c in remaining.items()}
            unknown = {n: ds for n, ds in missing.items() if ds}
            if unknown:
                raise RuntimeError(f"plugins wait on plugins that don't exist: {unknown}")
            raise RuntimeError(f"plugin order has a cycle among {sorted(remaining)}")
        first = ready[0]
        ordered.append(first)
        placed.add(first.name)
        del remaining[first.name]
    return ordered


def start_all(hub) -> list[Plugin]:
    discover()
    started = []
    for cls in load_order():
        plugin = cls(hub)
        try:
            plugin.start()
        except Exception:
            log.exception("plugin %s failed to start", cls.name)
            continue
        started.append(plugin)
        log.info("started %s", cls.name)
    return started
