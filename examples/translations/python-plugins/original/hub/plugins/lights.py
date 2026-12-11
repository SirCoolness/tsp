from ..events import PersonArrived, PersonLeft
from ..plugin import Plugin


class Lights(Plugin):
    after = ("presence",)

    def on_event(self, event):
        if isinstance(event, PersonLeft) and self.hub.state.empty:
            for d in self.hub.state.devices.values():
                if d.kind == "light":
                    self.hub.send(d.id, {"on": False})
        elif isinstance(event, PersonArrived) and len(self.hub.state.home) == 1:
            self.hub.scene("welcome")
