/** Classes: construction in three stages, statics, Self and generated declarations. */
class Quote(public customer: Customer, items: list[Item]) {
/*          ^ keyword */
    constructor {
/*  ^ keyword */
        return { rate = 0.2 };
/*      ^ keyword */
    }
    subtotal: Money = sum(items);
    tax: Money = subtotal * rate;
    static count = 0;
/*  ^ keyword */
    after {
/*  ^ keyword */
        Quote.count += 1;
    }
}
class Version(public major: u16) implements Comparable<Self> {
/*                               ^ keyword */
/*                                                     ^ keyword */
    static const MAX: u16 = 99;
/*  ^ keyword */
/*         ^ keyword */
    static parse(s: str): !Self {
/*                         ^ keyword */
        Self(try u16.parse(s))
/*      ^ keyword */
    }
}
comptime for T in [Track, Album] {
/* <- keyword */
/*       ^ keyword */
    @name(`${T.name}Resolver`)
/*  ^ attribute */
/*        ^ string */
    class _ {
        find(id: Ref<T>): !T => try T.load(id);
    }
}
