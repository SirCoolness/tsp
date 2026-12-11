/** 20.5 °C when anyone is home, 16 °C when no one is. */
@register("thermostat", after = ["presence"])
class Thermostat extends Plugin {
    @user /* original: plugins/thermostat.py, AWAY_C and HOME_C */
    static const AWAY: f32 = 16.0;
    static const HOME: f32 = 20.5;

    onEvent(e: HubEvent) {
        if (!(e is .PersonArrived | .PersonLeft)) return;
        let target = if (this.hub.state.empty) {
            Thermostat.AWAY
        } else {
            Thermostat.HOME
        };
        this.hub.state.devices.values()
            |> filter(device => device.kind == .Thermostat)
            |> map(device => this.hub.send(device.id, {target_c: target}));
    }
}
