/** Values and references: let, const, copy, ref, None with a reason, `is` that compares values, typeof checks and patterns that bind with let. */
let total = 0;
/* <- keyword */
const rate = 0.2;
/* <- keyword */
/*    ^ variable */
const tiers = [10, 20, 50];
let mine = copy(order.lines);
/*         ^ function */
none Archived;
/* <- keyword */
/*   ^ type */
none Redacted(by: UserId);
/* <- keyword */
/*                ^ type */
function profile(id: UserId): ?Profile {
    if (u.archived) return None.Archived;
/*                         ^ keyword */
    Some(u.profile)
}
if (p is None.Archived) { log("archived"); }
/*    ^ keyword */
/*       ^ keyword */
let shown = switch p {
    None.Redacted(let by) => `hidden by ${by}`,
/*                ^ keyword */
/*                    ^ variable */
    Some(let pr) => pr.name,
/*  ^ function */
/*       ^ keyword */
    _ => "not found",
};
if (shape is let c: Circle && c.r > 0) { draw(c); }
/*           ^ keyword */
/*               ^ variable */
/*                  ^ type */
let label = switch pair {
    (let o: Order, "a") => o.id,
/*   ^ keyword */
/*          ^ type */
/*                 ^ string */
    _ => "other",
};
let circle = shape as Circle;
/*                 ^ keyword */
/*                    ^ type */
if (typeof shape is Circle) { draw(shape); }
/*  ^ keyword */
/*               ^ keyword */
/*                  ^ type */
if (pay is Payment.Wire) { log("wire"); }
/*      ^ keyword */
function move(ref p: Point) { p.x += 1; }
/*            ^ keyword */
/*                ^ variable */
/*                   ^ type */
move(ref a);
/*   ^ keyword */
/*       ^ variable */
let ref = 3;
/*  ^ variable */
let rate = TaxTable.for(region);
let guard = rule.if;
/*               ^ property */
let lift = async (x) => await fetchOne(x);
/*         ^ keyword */
/*                   ^ operator */
/*                      ^ keyword */
if (pay is .Card | .Ach) { log("card or bank"); }
/*      ^ keyword */
/*               ^ operator */
let merged = {**base, region: .US};
/*            ^ operator */
