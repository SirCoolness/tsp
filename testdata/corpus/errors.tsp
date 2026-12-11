/** Errors and optionals: named errors, messages, try, orelse, catch and panic. */
type ConfigError = error.NotConfigured | error.BadKey;
/*                 ^ keyword */
/*                       ^ enum-member */
function shopKey(cfg: Config): ConfigError!str {
/*                                        ^ operator */
    let key = cfg.get("shop_key") orelse return error.NotConfigured;
/*                                ^ keyword */
    if (len(key) != 32) return Err("bad key");
/*                             ^ function */
    if (key == "") panic("an empty key passed the check");
/*                 ^ keyword */
    key
}
function invoices(shop: Shop): !list[Invoice] {
/*                             ^ operator */
    let key = try shopKey(shop.config);
/*            ^ keyword */
    fetch(key) catch |e| []
/*             ^ keyword */
/*                    ^ variable */
}
function orEmpty(r: !list[Invoice]): list[Invoice] {
    r catch |e| switch e {
        Err(let m) => { log(m); [] },
/*          ^ keyword */
/*              ^ variable */
        _ => [],
    }
}
