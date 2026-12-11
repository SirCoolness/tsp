/** Names and namespaces: relative, parent, two-up and global names, namespace lines and blocks, settings, object types, contextual words. */
namespace .Retry;
/* <- keyword */
namespace .Http {
/* <- keyword */
/*        ^ punctuation */
    function send(req: Request): !Response { ??? }
}
let t = ..Ledger.post(entry);
/*      ^ punctuation */
/*        ^ type */
let a = ...Audit.log(entry);
/*      ^ punctuation */
/*         ^ type */
let o = shop.models.Order.find(id);
let g = global.shop.models.Order;
/*      ^ keyword */
settings {
/* <- keyword */
    namespaces.fileLevel = true;
    templates.naming = .camelCase;
/*                     ^ punctuation */
/*                      ^ enum-member */
}
function Badge(props: { label: str, tone?: .Info | .Warn }) {
/*                             ^ type */
/*                                      ^ operator */
/*                                          ^ enum-member */
/*                                               ^ operator */
    <span class={props.tone}>{props.label}</span>
/*        ^ property */
}
type Point = { x: f64, y: f64 };
/* <- keyword */
/*   ^ type */
/*                ^ type */
function label(type: str, class: str, from: date): str { ??? }
/* <- keyword */
/*             ^ variable */
/*                        ^ variable */
/*                                    ^ variable */
let record = Tag("promo", "sale", 2026-12-11);
/*  ^ variable */
let when = record.from;
/*  ^ variable */
/*         ^ variable */
/*                ^ property */
