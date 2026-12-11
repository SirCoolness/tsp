/** A Python smart-home hub: plugins discovered from a folder and started in order, and state replayed from events, distilled. */

/** A plugin: started once, then told every event. */
abstract class Plugin(public hub: Hub) {
    start(): !void {}
    onEvent(e: HubEvent) {}
}

/** The hub the plugins drive: its state, its message router, and the ways to act. */
class Hub {
    state: HubState = HubState();
    router: Router;
    emit(e: HubEvent) { ??? }
    send(device: str, value: dict[str, json]) { ??? }
    scene(name: str) { ??? }
}

/** Every file in plugins/ is a plugin named by its file; `@order` and `after` set who starts first. */
@user /* original: loader.py, discover and load_order */
@discover("plugins/*.tsp")
const plugins = registry<Plugin>;

/** Starts each plugin in load order; one that fails is logged and left out. */
function startAll(hub: Hub): list[Plugin] {
    let running: list[Plugin] = [];
    for key, entry in plugins.items() {
        let p = entry.T(hub);
        p.start() catch |e| { log(`${key} failed to start: ${e}`); continue; };
        running.append(p);
    }
    running
}

/** Everything that happens. Stored one JSON line each, tagged by "type". */
@user /* original: events.py */
@json(tag = "type")
enum HubEvent {
    DeviceAdded(device: str, room: str, kind: DeviceKind)
    DeviceRemoved(device: str)
    StateChanged(device: str, value: dict[str, json])
    PersonArrived(person: str)
    PersonLeft(person: str)
}

/** What a device is. */
enum DeviceKind { Light, Thermostat, Lock, Sensor }

/** A logged event and when it happened. */
record Logged(at: instant, event: HubEvent);
