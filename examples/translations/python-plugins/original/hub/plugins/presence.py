from ..events import PersonArrived, PersonLeft
from ..plugin import Plugin


class Presence(Plugin):
    order = -10

    def start(self):
        self.hub.router.subscribe("phones/+/wifi", self.on_wifi)

    def on_wifi(self, topic, payload):
        person = topic.split("/")[1]
        if payload == "connected" and person not in self.hub.state.home:
            self.hub.emit(PersonArrived(person=person))
        elif payload == "disconnected" and person in self.hub.state.home:
            self.hub.emit(PersonLeft(person=person))
