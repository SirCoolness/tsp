/** Who is home, from their phones joining and leaving the wifi. Starts before the plugins that read it. */
@order(-10)
class Presence extends Plugin {
    start(): !void {
        this.hub.router.subscribe("phones/+/wifi", (topic, payload) => {
            let person = topic.split("/")[1];
            if (payload == "connected" && person not in this.hub.state.home) {
                this.hub.emit(.PersonArrived(person));
            }
            if (payload == "disconnected" && person in this.hub.state.home) {
                this.hub.emit(.PersonLeft(person));
            }
        });
    }
}
