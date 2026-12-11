/** A native mod loader injected into a game: a labelled step table, with the platform picked when compiling. */

/** Start-up, in order: hooks need the runtime, mods need the hooks. Each step is logged and shown on the overlay. */
@user /* original: bootstrap.cpp, BuildSteps and its #ifdefs */
sequence boot {
    "Read the command line"      => readCommandLine
    "Find the game module"       => findGameModule
    "Initializing Android data"  => initAndroidData    comptime if (target in [.Android, .Quest])
    "Load the scripting runtime" => loadRuntime
    "Install hooks"              => installHooks
    "Initializing bHaptics"      => optional(initHaptics)  comptime if (!flags.noHaptics)
    "Load mods"                  => loadMods
    "Show the welcome message"   => optional(showWelcome)
}

/** Where the game is and what the loader found, filled in as the steps run. */
class Context {
    gameDir: str = "";
    modsDir: str = "";
    gameModule: ?Library = None;
    runtime: ?Library = None;
    hapticsReady: bool = false;
}

let ctx = Context();

/** Runs once, on its own thread, as soon as the library is loaded into the game. */
@agent("claude-opus-5-5", 2026-12-11)
@onLoad
function start() {
    spawn run();
}

/** The table, with the overlay showing each step and the error that stopped it. */
function run() {
    boot.run(
        log = log,
        onStep = step => overlay.show(step.label),
    ) catch |e| overlay.show(`Failed: ${e.step}`);
    overlay.show("");
}

/** A step whose failure is logged and skipped rather than stopping the boot. */
function optional(step: () => !void): () => !void => () => {
    step() catch |e| log(`optional step failed: ${e}`);
};

/** The game's folder: fixed on Android and Quest, GAME_DIR elsewhere. */
@user /* original: platform.cpp, ReadCommandLine */
function readCommandLine(): !void {
    let dir = comptime if (target in [.Android, .Quest]) { "/sdcard/Android/data/com.arena.game/files" }
        else { env("GAME_DIR") orelse return Err("GAME_DIR is not set") };
    ctx.gameDir = dir;
    ctx.modsDir = path(dir, "Mods");
}

/** The game's own module, already loaded by the game. */
function findGameModule(): !void {
    let name = comptime if (target == .Windows) { "GameAssembly.dll" } else { "libil2cpp.so" };
    ctx.gameModule = Some(Library.loaded(name) orelse return Err("the game's module is not loaded yet"));
}

/** The runtime library mods are written against, from the game's folder. */
function loadRuntime(): !void {
    let file = comptime if (target == .Windows) { "modruntime.dll" } else { "libmodruntime.so" };
    ctx.runtime = Some(try Library.load(path(ctx.gameDir, "runtime", file)));
}

/** The haptic vest's player; it has no Linux build. */
function initHaptics(): !void {
    comptime if (target == .Linux) { return Err("bHaptics has no Linux player"); }
    ctx.hapticsReady = true;
}

function initAndroidData(): !void { ??? }
function installHooks(): !void { ??? }
function loadMods(): !void { ??? }
function showWelcome(): !void { ??? }
