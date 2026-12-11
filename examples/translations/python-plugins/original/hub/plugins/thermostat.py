from ..events import PersonArrived, PersonLeft
from ..plugin import Plugin

AWAY_C = 16.0
HOME_C = 20.5


class Thermostat(Plugin):
    after = ("presence",)

    def on_event(self, event):
        if isinstance(event, (PersonArrived, PersonLeft)):
            target = AWAY_C if self.hub.state.empty else HOME_C
            for d in self.hub.state.devices.values():
                if d.kind == "thermostat":
                    self.hub.send(d.id, {"target_c": target})
