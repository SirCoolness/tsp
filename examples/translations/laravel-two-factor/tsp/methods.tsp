/** The three methods. The two that send a code share how they store and check it. */

/** An authenticator app's time-based code. */
@register("totp")
class TotpMethod extends TwoFactorMethod {
    challenge(u: User): !str => "Enter the code from your authenticator app.";
    verify(u: User, code: str): bool => Totp.verify(
        decrypt(u.twoFactorSecret),
        code,
        window = config.twoFactor.totp.window,
    );
    label(): str => "Authenticator app";
}

/** A code sent by text. */
@register("sms")
class SmsMethod extends TwoFactorMethod uses SentCode {
    channel(): Channel => .Sms;
    settings(): CodeConfig => config.twoFactor.sms;
    challenge(u: User): !str => `We sent a code to your phone ending ${(try this.send(u))[-2:]}.`;
    label(): str => "Text message";
}

/** A code sent by email. */
@register("email")
class EmailMethod extends TwoFactorMethod uses SentCode {
    channel(): Channel => .Email;
    settings(): CodeConfig => config.twoFactor.email;
    challenge(u: User): !str { try this.send(u); `We emailed a code to ${u.maskedEmail()}.` }
    label(): str => "Email";
}

/** Where a sent code goes: a text, or a mail. */
enum Channel { Sms, Email }

/** A one-time code: random digits, stored hashed with a time to live, good once. */
@user /* original: SmsMethod.php and EmailMethod.php, the same in both */
trait SentCode {
    abstract channel(): Channel;
    abstract settings(): CodeConfig;

    /** Sends a fresh code and returns where it went. */
    send(u: User): !str {
        let digits = (0..this.settings().length)
            |> map(_ => str(randint(0, 9)));
        let code = "".join(digits);
        Cache.put(
            this.key(u),
            Hash.make(code),
            ttl = this.settings().ttl,
        );
        try u.notify(TwoFactorCode(code), via = this.channel());
        u.contact(this.channel())
    }

    verify(u: User, code: str): bool {
        let hash = Cache.get(this.key(u)) orelse return false;
        if (!Hash.check(code, hash)) return false;
        Cache.forget(this.key(u));
        true
    }

    key(u: User): str => `2fa:${this.channel().name.lower()}:${u.id}`;
}

/** A code's lifetime and length. */
record CodeConfig(ttl: duration, length: u8);

/** How many 30-second steps either side of now a TOTP code may be from. */
record TotpConfig(window: u8 = 1);
