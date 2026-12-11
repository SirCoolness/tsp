/** The hub's state, rebuilt from the log by one reducer per event. */
record HubState {
    devices: dict[str, Device] = {};
    home: set[str] = set();
    lazy empty: bool => !this.home;
}

record Device(id: str, room: str, kind: DeviceKind, value: dict[str, json] = {});

/** One reducer per event: a new event won't compile until it has one. */
@user /* original: state.py, REDUCERS */
const apply: {[k in HubEvent]: (state: HubState, data: k.Data) => HubState} = {
    DeviceAdded: (state, data) => state with {
        devices = state.devices | {[data.device]: Device(data.device, data.room, data.kind)},
    },
    DeviceRemoved: (state, data) => state with {
        devices = state.devices.items()
            |> filter((id, _) => id != data.device)
            |> dict,
    },
    StateChanged: (state, data) => {
        /* a change for a device removed since is ignored, as the live hub does */
        let dev = state.devices.get(data.device) orelse return state;
        state with {
            devices = state.devices | {
                [data.device]: dev with { value = dev.value | data.value },
            },
        }
    },
    PersonArrived: (state, data) => state with { home = state.home | {data.person} },
    PersonLeft: (state, data) => state with { home = state.home - {data.person} },
};

/** The state as of the log's end. */
function replay(path: str): !HubState {
    lines(path)
        |> filter(line => line.strip())
        |> map(Logged.parse)
        |> map(entry => entry.event)
        |> fold(HubState(), apply)
}
