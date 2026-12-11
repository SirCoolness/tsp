"""Everything that happens in the hub is an event, appended to a log. State is rebuilt by replaying it."""
from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone


@dataclass(frozen=True)
class Event:
    at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    @property
    def kind(self) -> str:
        return type(self).__name__


@dataclass(frozen=True)
class DeviceAdded(Event):
    device: str = ""
    room: str = ""
    kind_: str = ""


@dataclass(frozen=True)
class DeviceRemoved(Event):
    device: str = ""


@dataclass(frozen=True)
class StateChanged(Event):
    device: str = ""
    value: dict = field(default_factory=dict)


@dataclass(frozen=True)
class PersonArrived(Event):
    person: str = ""


@dataclass(frozen=True)
class PersonLeft(Event):
    person: str = ""


EVENT_TYPES = {cls.__name__: cls for cls in (DeviceAdded, DeviceRemoved, StateChanged, PersonArrived, PersonLeft)}


def dump(event: Event) -> str:
    data = asdict(event)
    data["at"] = event.at.isoformat()
    data["type"] = event.kind
    return json.dumps(data)


def load(line: str) -> Event:
    data = json.loads(line)
    cls = EVENT_TYPES.get(data.pop("type", None))
    if cls is None:
        raise ValueError(f"unknown event type in log: {line[:80]}")
    data["at"] = datetime.fromisoformat(data["at"])
    return cls(**data)
