/** Overloads: one name, several bodies, picked by the arguments. merge is a built-in one. */
function fmt(x: Money): str => `${x.cents // 100} dollars`;
/* <- keyword */
/*       ^ function */
function fmt(x: date): str => x.isoformat();
/*              ^ type */
function fmt(x: float, *, places: u8 = 1): str { ??? }
/*                     ^ operator */
/*                        ^ variable */
let c = fmt(rate, places = 2);
/*      ^ function */
/*                       ^ operator */
function merge<T extends record>(base: T, *layers: patch<T>): T { ??? }
/*               ^ keyword */
/*                       ^ keyword */
/*                                        ^ operator */
/*                                         ^ variable */
function merge<T, K>(*sources: stream<T> | list[T], by: (item: T) => K): stream<T> { ??? }
/*                    ^ variable */
/*                                                                ^ operator */
let timeline = merge(shipEvents, refundEvents, by = e => e.at);
/*             ^ function */
type Submit = typeof Checkout.submit;
/*            ^ keyword */
