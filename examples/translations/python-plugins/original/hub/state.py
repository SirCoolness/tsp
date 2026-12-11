"""The hub's state, rebuilt from the event log by one reducer per event type."""
from __future__ import annotations

from dataclasses import dataclass, field, replace

from .events import DeviceAdded, DeviceRemoved, Event, PersonArrived, PersonLeft, StateChanged, load


@dataclass(frozen=True)
class Device:
    id: str
    room: str
    kind: str
    value: dict = field(default_factory=dict)


@dataclass(frozen=True)
class HubState:
    devices: dict[str, Device] = field(default_factory=dict)
    home: frozenset[str] = frozenset()

    @property
    def empty(self) -> bool:
        return not self.home


def _device_added(s: HubState, e: DeviceAdded) -> HubState:
    return replace(s, devices={**s.devices, e.device: Device(e.device, e.room, e.kind_)})


def _device_removed(s: HubState, e: DeviceRemoved) -> HubState:
    return replace(s, devices={k: v for k, v in s.devices.items() if k != e.device})


def _state_changed(s: HubState, e: StateChanged) -> HubState:
    d = s.devices.get(e.device)
    if d is None:
        return s  # a change for a device removed since: ignored, as the live hub does
    return replace(s, devices={**s.devices, e.device: replace(d, value={**d.value, **e.value})})


def _arrived(s: HubState, e: PersonArrived) -> HubState:
    return replace(s, home=s.home | {e.person})


def _left(s: HubState, e: PersonLeft) -> HubState:
    return replace(s, home=s.home - {e.person})


REDUCERS = {
    DeviceAdded: _device_added,
    DeviceRemoved: _device_removed,
    StateChanged: _state_changed,
    PersonArrived: _arrived,
    PersonLeft: _left,
}


def apply(state: HubState, event: Event) -> HubState:
    reducer = REDUCERS.get(type(event))
    if reducer is None:
        raise TypeError(f"no reducer for {type(event).__name__}")
    return reducer(state, event)


def replay(path: str) -> HubState:
    state = HubState()
    with open(path) as f:
        for line in f:
            if line.strip():
                state = apply(state, load(line))
    return state
