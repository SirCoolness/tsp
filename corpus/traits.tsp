/** Traits: copied members, abstract members, an after hook and `is` at runtime. */
trait Audited {
/* <- keyword */
/*    ^ type */
    changes: list[Change] = [];
    abstract auditKey(): str;
/*  ^ keyword */
/*           ^ function */
    after {
/*  ^ keyword */
        this.changes.append(Change.created(this.auditKey()));
/*      ^ keyword */
    }
}
class Order(public id: OrderId, protected region: Region) uses Audited {
/*          ^ keyword */
/*                              ^ keyword */
/*                                                        ^ keyword */
/*                                                             ^ type */
    auditKey(): str => `order:${this.id}`;
}
let audited = typeof x is Audited;
/*            ^ keyword */
/*                     ^ keyword */
/*                        ^ type */
