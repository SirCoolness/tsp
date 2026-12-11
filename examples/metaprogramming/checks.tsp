/** Upload checks called by name: a family of methods the checker follows, `getattr` with a typed name, and `@around`. */
class Checks {
    checkSize(u: Upload): Verdict { ??? }
    checkFormat(u: Upload): Verdict { ??? }
    checkContent(u: Upload): Verdict { ??? }
    summary(u: Upload): str { ??? }
}

/** "Size" | "Format" | "Content": a new `check…` method joins it. */
type CheckName = methodof Checks matching "check*";

let checks = Checks();

/** Runs one check by its name in the family: typed as a normal call. */
function runCheck(name: CheckName, u: Upload): Verdict {
    getattr(checks, `check${name}`)(u)
}

/** Runs every check in the family. */
function runAll(u: Upload): dict[CheckName, Verdict] {
    reflect<CheckName>().values |> map(name => (name, runCheck(name, u))) |> dict
}

/** Runs the check a config file names; a name that isn't a check is an error value. */
function runConfigured(name: str, u: Upload): !Verdict {
    let check = getattr(checks, name) orelse return Err(`no check ${name}`);
    check(u)
}

/** Every call to the vendor's image classifier is logged, whoever makes it. The client isn't ours. */
@around(VisionClient.classify)
function logClassify(original: typeof VisionClient.classify, self: VisionClient, image: bytes): !list[Label] {
    log(`classify: ${len(image)} bytes`);
    let labels = try original(image);
    log(`${len(labels)} labels`);
    labels
}

/** What the classifier says is in an image, and how sure it is. */
record Label(name: str, score: float);

/** A file someone uploaded. */
record Upload(name: str, size: u64, body: bytes);

/** Keep, reject, or a person must look. */
enum Verdict { Keep, Reject, Review(reason: str) }
