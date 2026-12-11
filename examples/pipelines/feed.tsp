/** A tethered camera's handshake as labelled steps: open, hello, auth, ready, with `goto` for the retries. */
@trace
function connect(cam: Camera): !Session {
    let tries = 0;
    let wait = duration.millis(200);

    open: {
        try cam.open();
    }
    hello: {
        let reply = cam.send(Hello(version = 3)) catch |e| {
            tries += 1;
            if (tries >= 5) return e;
            sleep(wait);
            wait = wait * 2;
            goto open;
        };
        if (reply.version < 3) return Err(`the camera speaks version ${reply.version}`);
        if (reply.needsAuth) goto auth;
        goto ready;
    }
    auth: {
        let token = try Tokens.fresh();
        cam.send(Auth(token)) catch |e| switch e {
            error.Expired => { Tokens.drop(token); goto auth; },
            _ => return e,
        };
    }
    ready: {
        log(`camera ready after ${tries} retries`);
    }
    Session(cam)
}

/** The first message the importer sends. */
record Hello(version: u8);

/** The token that answers the camera's pairing challenge. */
record Auth(token: str);

/** A camera that has finished its handshake. */
record Session(camera: Camera);
