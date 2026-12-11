/** An Electron self-service kiosk: a fullscreen page and hardware modules started in order behind an event bridge, distilled. */

/** Starts the kiosk once Electron is ready, then runs until it quits: @onQuit stops the modules. */
@main
async function run(): !void {
    await App.ready();
    try start.run(log = log);
    await App.quitting();
}

/** Settings: defaults, then /etc/kiosk/config.json over them, field by field. */
record KioskConfig {
    url: str = "https://kiosk.example.com";
    idle: duration = duration.seconds(90);
    modules: dict[str, ModuleConfig] = {};
}

record ModuleConfig(enabled: bool = true, settings: json = {});

/** A hardware module: started with the bridge and its settings, stopped in reverse order on quit. */
interface KioskModule {
    start(bridge: Bridge, cfg: ModuleConfig): !void;
    stop(): !void;
}

/** Each file in modules/ is a module; order and `after` decide who starts first. */
@user /* original: main.js, loadModules */
@discover("modules/*.tsp")
const modules = registry<KioskModule>;

/** Start-up: the window first, so a failing module can still tell the page. */
sequence start {
    "Read the config"       => { config = readConfig(); }
    "Keep the screen awake" => { Power.preventDisplaySleep(); }
    "Open the window"       => {
        window = Some(Window(
            fullscreen = true,
            kiosk = true,
            preload = bridge,
        ));
    }
    "Start the modules"     => startModules
    "Load the page"         => { try window?.load(config.url); }
}

let config = KioskConfig();
let window: ?Window = None;
let running: list[KioskModule] = [];

/** The config file over the defaults. A missing or unreadable file leaves the defaults. */
function readConfig(): KioskConfig {
    let path = env("KIOSK_CONFIG") orelse "/etc/kiosk/config.json";
    let file = try patch<KioskConfig>.parse(readText(path)) catch |_| {};
    merge(KioskConfig(), file)
}

/** Each enabled module in load order. One that fails is reported to the page and skipped. */
@user /* original: main.js, start: a failed module never stops the kiosk */
function startModules(): !void {
    for key, entry in modules.items() {
        let cfg = config.modules.get(key) orelse ModuleConfig();
        if (!cfg.enabled) continue;
        let m = entry.T();
        m.start(bridge, cfg) catch |e| {
            bridge.emit(.ModuleFailed(key, str(e)));
            continue;
        };
        running.append(m);
    }
}

/** On quit, the modules stop newest first. */
@onQuit
function stopModules() {
    reversed(running)
        |> map(kioskModule => kioskModule.stop() catch |e| log(`did not stop cleanly: ${e}`));
}
