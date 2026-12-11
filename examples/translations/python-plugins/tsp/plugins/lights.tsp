/** Lights off when the last person leaves; the welcome scene when the first arrives. */
@register("lights", after = ["presence"])
class Lights extends Plugin {
    onEvent(e: HubEvent) {
        switch e {
            HubEvent.PersonLeft(_) when this.hub.state.empty => {
                this.hub.state.devices.values()
                    |> filter(device => device.kind == .Light)
                    |> map(device => this.hub.send(device.id, {on: false}));
            },
            HubEvent.PersonArrived(_) when len(this.hub.state.home) == 1 =>
                this.hub.scene("welcome"),
            _ => {},
        }
    }
}
