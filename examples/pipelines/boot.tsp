/** The importer's start-up: a labelled step table, each step logged and shown on the load screen. */
sequence boot {
    "Read the settings"      => Settings.load
    "Open the database"      => Db.connect
    "Run the migrations"     => Db.migrate
    "Warm the image model"   => Vision.warm      comptime if (env == .Production)
    "Connect to the camera"  => { session = try connect(camera); }
    "Show the ready message" => { log("ready"); }
}

let session: ?Session = None;

/** Runs the start-up and reports each step to the load screen. */
function start(screen: LoadScreen): !void {
    screen.steps(boot.steps);
    try boot.run(log = screen.progress)
}
