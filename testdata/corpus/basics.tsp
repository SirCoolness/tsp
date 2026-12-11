/** Basics: comments, bindings, numbers, dates, strings, `if` as a value, loops, holes and pipes. */
let n: int = 10 ** 30;
/* <- keyword */
/*     ^ type */
/*           ^ number */
/*              ^ operator */
let half = n // 2;
/*           ^ operator */
let due = 2026-12-11;
/*        ^ date */
let label = if (n > 500) { "large" } else { "small" };
/*          ^ keyword */
/*                                   ^ keyword */
/*                         ^ string */
for k, v in totals.items() {
/* <- keyword */
/*       ^ keyword */
    log(`${k}: ${v}`);
/*  ^ function */
/*         ^ variable */
/*           ^ string */
}
function later(x: Money): str { ??? }
/* <- keyword */
/*       ^ function */
/*                ^ type */
/*                        ^ type */
/*                              ^ hole */
let report = path |> read |> parse(_, strict = true);
/*                ^ operator */
/*                                 ^ keyword */
/*                                             ^ keyword */
let all = [*seen, *more.ids];
/*         ^ operator */
/*          ^ variable */
/*                 ^ variable */
/*                      ^ property */
function pickBag(stock: list[Bag]): ?Bag { ??? "the oldest open bag first" }
/*                                         ^ hole */
/*                                             ^ string */
let fee = ??? : Money;
/*        ^ hole */
/*            ^ punctuation */
/*              ^ type */
