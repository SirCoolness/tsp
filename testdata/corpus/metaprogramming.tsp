/** Metaprogramming: attributes, reflection, registries, samples, plugins, comptime types, wrapping, interception, exports. */
@attribute record audit(level: AuditLevel = .basic);
/* <- attribute */
/*         ^ keyword */
let audits = reflect<Order>().attrs(@audit);
/*           ^ function */
/*                                  ^ attribute */
let sig = reflect(price).params;
/*        ^ function */
type PriceArgs = Parameters<typeof price>;
/*                          ^ keyword */
let mem = engines["memory"].T();
/*                ^ string */
@sample @register("fake")
/* <- attribute */
/*      ^ attribute */
class FakeEngine extends StatsEngine { rowsPerSecond(): u32 => 1000; }
/*               ^ keyword */
/*                                                      ^ type */
@discover("plugins/*.tsp")
/* <- attribute */
/*        ^ string */
let checks = registry<Check>;
/*           ^ type */
@order(-10)
/* <- attribute */
comptime function prefixed<T>(prefix: str): type {
/* <- keyword */
/*       ^ keyword */
/*                ^ function */
    Type.record([Field(`${prefix}${f.name}`, Type.optional(f.type)) for f in reflect<T>().fields])
}
@around(Checkout.submit)
/* <- attribute */
function audit(original: typeof Checkout.submit, self: Checkout, cart: Cart): !Receipt {
/*                       ^ keyword */
    let receipt = try original(cart);
    receipt
}
@wrap(timed)
/* <- attribute */
@wrap(retry(times = 3))
/* <- attribute */
/*    ^ function */
/*                ^ operator */
function fetchThumbnail(url: Url): !Image { ??? }
function timed<F extends callable>(original: F): F => (*args) => {
/*                       ^ type */
/*                                                 ^ operator */
/*                                                     ^ operator */
/*                                                      ^ variable */
    let result = original(*args);
/*                        ^ operator */
    result
};
function retry(times: u8): <F extends callable>(original: F) => F { ??? }
/*                         ^ operator */
/*                          ^ type */
type CheckName = methodof Checks matching "check*";
/*               ^ keyword */
/*                                ^ keyword */
/*                                        ^ string */
let matching = [c for c in checks if c.ok];
/*  ^ variable */
@export(.graphql)
/* <- attribute */
/*       ^ enum-member */
record OrderView(id: OrderId, step: Step);
