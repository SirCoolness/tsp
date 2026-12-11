/** Laravel two-factor login with three methods behind one interface, a user trait and a config-picked method, distilled. */

/** The settings: the default method, each method's own, and the lockout. */
@user /* original: config/twofactor.php */
record TwoFactorConfig {
    default: MethodName = .Totp;
    totp: TotpConfig = TotpConfig();
    sms: CodeConfig = CodeConfig(ttl = duration.seconds(300), length = 6);
    email: CodeConfig = CodeConfig(ttl = duration.seconds(600), length = 8);
    maxAttempts: u8 = 5;
    lockout: duration = duration.minutes(15);
}

/** The methods there are. A method's class registers under its name. */
enum MethodName: str { Totp = "totp", Sms = "sms", Email = "email" }

/** What every method does: say what to do, then check the code. */
abstract class TwoFactorMethod(public cfg: TwoFactorConfig) {
    abstract challenge(u: User): !str;
    abstract verify(u: User, code: str): bool;
    abstract label(): str;

    /** Builds the subclass it's called on: `SmsMethod.create(cfg)` is an SmsMethod. */
    static create(cfg: TwoFactorConfig): Self => Self(cfg);
}

const methods = registry<TwoFactorMethod>;

/** A user's method, or the default for a user who never picked one. */
function methodFor(u: User, cfg: TwoFactorConfig): TwoFactorMethod {
    let name = (u.twoFactorMethod orelse cfg.default).value;
    let entry = methods.get(name) orelse panic(`no method registered as ${name}`);
    entry.T.create(cfg)
}

/** Users who log in with a second factor: a default method on creation, and attempts counted per user. */
@user /* original: app/Models/Concerns/HasTwoFactor.php */
trait HasTwoFactor {
    twoFactorMethod: ?MethodName = None;
    twoFactorConfirmedAt: ?instant = None;

    after {
        this.twoFactorMethod = this.twoFactorMethod
            orelse config.twoFactor.default;
    }

    /** A wrong code counts against the user; past the limit, even a right one is refused until the lockout ends. */
    attempt(code: str): bool {
        let key = `two-factor:${this.id}`;
        if (RateLimiter.tooMany(key, config.twoFactor.maxAttempts)) {
            return false;
        }
        if (methodFor(this, config.twoFactor).verify(this, code)) {
            RateLimiter.clear(key);
            return true;
        }
        RateLimiter.hit(key, config.twoFactor.lockout);
        false
    }
}

/** A user who logs in with a second factor. */
@table
class User uses HasTwoFactor {
    @key id: uuid;
    email: str;
    phone: ?str = None;
    twoFactorSecret: ?bytes = None;
}

/** The second page of a login: the challenge for the user's method. */
@agent("claude-opus-5-5", 2026-12-11)
@route("GET /two-factor")
function show(r: Request): !Response {
    let u = try pending(r);
    let m = methodFor(u, config.twoFactor);
    view(
        "auth.two-factor",
        message = try m.challenge(u),
        method = m.label(),
    )
}

/** Checks the code; on success the login finishes and the user goes where they were headed. */
@route("POST /two-factor")
function store(r: Request): !Response {
    let u = try pending(r);
    if (!u.attempt(try r.input<str>("code", max = 12))) {
        return back(errors = {
            code: "That code is not right, or you have tried too many times.",
        });
    }
    r.session.forget("login.id");
    Auth.login(u, remember = r.session.pull("login.remember") orelse false);
    redirect.intended("/dashboard")
}

/** The user who passed the password step and waits on the second. */
function pending(r: Request): !User {
    try Users[r.session.get("login.id") orelse return error.NotFound]
}
