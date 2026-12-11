"""Base class for hub plugins. Subclasses register themselves by name."""
from __future__ import annotations

from typing import ClassVar


class Plugin:
    registry: ClassVar[dict[str, type["Plugin"]]] = {}

    name: ClassVar[str] = ""
    order: ClassVar[int] = 0
    after: ClassVar[tuple[str, ...]] = ()

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        if cls.__dict__.get("abstract"):
            return
        key = cls.name or cls.__module__.rsplit(".", 1)[-1]
        if key in Plugin.registry:
            raise RuntimeError(f"two plugins named {key!r}: {Plugin.registry[key].__qualname__} and {cls.__qualname__}")
        cls.name = key
        Plugin.registry[key] = cls

    def __init__(self, hub):
        self.hub = hub

    def start(self) -> None:
        pass

    def on_event(self, event) -> None:
        pass

    def stop(self) -> None:
        pass
