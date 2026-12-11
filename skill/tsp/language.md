# The language, in one tour

The core of TSP, each part with an example from one small system: a coffee shop's order intake. Every part ends with the heading of [spec.md](spec.md) that has its full rules.

## Contents

1. The basics
2. Records, structs and enums
3. Errors and optionals
4. Patterns and `is`
5. Pipes
6. Flows
7. Levels
8. Who decided what
9. Typed holes
10. Templates
11. Other languages
12. Not TypeScript
13. Beyond the core

## 1. The basics

```tsp
/** What one line of an order costs: the drink, its extras, times how many. */
function lineTotal(line: Line, menu: Menu): Money {
    let drink = menu[line.drink];
    const extras = line.extras |> map(extra => extra.price) |> sum;
    (drink.price + extras) * line.qty
}

function label(order: Order): str {
    let size = if (len(order.lines) > 6) { "large" } else { "small" };
    `${size} order for ${order.name}`
}

function printLines(order: Order) {
    for line in order.lines {
        if (line.qty == 0) continue;
        log(`${line.qty} x ${line.drink}`);
    }
}
```

- comments are `/* … */` only, and `/** … */` is the doc comment a hover shows. `//` is floor division
- `let` can change, `const` can't, and nothing changes through a `const`
- a statement ends with `;`. A block's last line without one is its value, so a function ends `total + fees`, not `return total + fees;`
- `if` and `switch` are expressions. There is no ternary
- loops are `for x in xs { … }` and `while (c) { … }`
- numbers: `int` has no size limit, `float` is 64-bit, sized ones are `u8` to `u128`, `i8` to `i128`, `f32`, `f64`, and `decimal(10, 2)` is exact, for money. `/` gives a float, `//` floors
- collections are Python's: `list[T]`, `dict[K, V]`, `set[T]`, tuples that compare by value, slices `xs[1:-1]`, `x in xs`

Full: "Features", "Data and types", "Decisions taken".

## 2. Records, structs and enums

```tsp
record Line(drink: DrinkId, qty: u8, extras: list[Extra]);

record Order {
    id: OrderId;
    name: str;
    lines: list[Line];
    pickup: Pickup;
    placed: instant;
}

enum Pickup {
    Counter
    Table(number: u8)
    Delivery(address: str, by: instant)
}

enum Size: int { Small = 8, Medium = 12, Large = 16 }

newtype OrderId = uuid;
newtype DrinkId = str;

/** A loyalty card's stamp byte, bit by bit. */
@packed struct Stamps {
    count: u4;
    freeDrinkDue: bool;
    tier: u3;
}

function seat(order: Order, table: u8): Order {
    order with { pickup = Pickup.Table(table) }
}
```

- a `record` is an immutable value with named fields. The short form and the long form mean the same, and `with` makes a copy with fields changed
- a `struct` is a value with a fixed layout, for binary formats and shaders. A `class` is an object with identity whose methods change it
- an `enum` member is a value of its own type, never a string or an int. Members can carry data, and an enum can be backed (`: int`)
- where an enum is expected, `.Counter` is enough: `let p: Pickup = .Counter;`
- a `newtype` is a new type over another: an `OrderId` and a `DrinkId` don't mix
- data types a schema needs are built in: `decimal`, `date`, `instant`, `duration`, `uuid`, `bytes`, `json<T>`, `range<T>`

Full: "Records", "Enums", "Structs and bit packing", "Primitives for data", "Classes".

## 3. Errors and optionals

```tsp
type OrderError = error.Closed | error.SoldOut;

function findDrink(menu: Menu, id: DrinkId): ?Drink => menu.drinks.get(id);

function addLine(order: Order, line: Line, menu: Menu): OrderError!Order {
    if (!menu.open) return error.Closed;
    let drink = findDrink(menu, line.drink) orelse return error.SoldOut;
    if (drink.left < line.qty) return error.SoldOut;
    order with { lines = [*order.lines, line] }
}

function place(request: OrderRequest, menu: Menu): !Order {
    let order = try parse(request);
    defer log(`placed ${order.id}`);
    let first = request.first orelse return Err("an order needs a drink");
    addLine(order, first, menu) catch |e| switch e {
        error.SoldOut => order,
        _ => return e,
    }
}
```

- errors are values. `!T` is a `T` or an error, with the possible errors inferred. `E!T` states them, for a contract
- an error is a named one a caller can test for (`error.SoldOut`) or a plain message (`Err("…")`)
- `try x` passes `x`'s error up to the caller. `x catch |e| …` handles it. `defer` runs on any way out, `errdefer` on an error only
- `?T` is a `T` or `None`, the one empty value. `orelse` gives a fallback or leaves: `orelse "guest"`, `orelse return None`
- `panic("…")` is a crash for a broken invariant, never an ordinary error

Full: "Errors and optionals", "None with a reason".

## 4. Patterns and `is`

```tsp
function pickupLabel(order: Order): str {
    switch order.pickup {
        Pickup.Counter => "at the counter",
        Pickup.Table(let number) => `table ${number}`,
        Pickup.Delivery(let address, _) => address,
    }
}

function isLate(order: Order, now: instant): bool {
    if (order.pickup is Pickup.Delivery(_, let by)) return by < now;
    false
}

function needsRunner(order: Order): bool => order.pickup is .Table | .Delivery;
```

- `is` compares values everywhere. A bare name or a literal is a value to compare with, and `let` binds a new name
- a `switch` is an expression whose arms are patterns, and it must cover every member: the checker says which one is missing. `_` matches the rest
- `x is .A | .B` is "equals one of these"
- a type check is written as one, `typeof shape is Circle`, never inferred

Full: "Patterns".

## 5. Pipes

```tsp
function orderTotal(order: Order, menu: Menu): Money {
    order.lines |> map(lineTotal(_, menu)) |> sum
}

function deliveries(orders: list[Order]): list[OrderId] {
    orders
        |> filter(order => order.pickup is Pickup.Delivery)
        |> map(order => order.id)
        |> list
}
```

- `x |> f |> g(2)` reads in the order it runs. The value goes in as the first argument, or where `_` is
- `map`, `filter`, `fold` and `sum` are stages. A stage that returns `!T` stops the pipe at the first error
- a pipe used as a statement runs to its end, so a `map` done for its effects needs nothing after it
- the house rules say when a pipe goes on one line and when one stage per line ([house-rules.md](house-rules.md))

Full: "Pipes and streams".

## 6. Flows

```tsp
/** Every evening: the day's orders in, the summary the owner reads. */
flow closeDay(day: date, context ctx: Shift): !DaySummary {
    orders = day |> ordersOf;
    sales  = orders |> map(orderTotal);
    waste  = day |> wasteOf;
    (sales, waste) |> summarise
}
```

A flow also says which way data goes: a branch is a stage whose arms are stages, and a filter can send what it drops to a stage of its own.

```tsp
/** An order in, a receipt out. */
flow intake(order: Order, context ctx: Shop): !Receipt {
    lines   = order.lines |> filter(inStock, rest = backorder);
    priced  = (order, lines) |> price;
    checked = priced |> if (needsReview) { review } else { approve };
    (checked, lines) |> fulfil
}
```

- a `flow` is a function whose body is a graph: each line is `name = source |> stage;`, a node. A name used by two lines fans out, and a tuple of names joins them
- the last line, with no `;`, is the output
- a stage is a function, a call, `map(f)` or `filter(p)`, or a branch: `|> if (p) { a } else { b }`, `|> switch k { … }`. `filter(p, rest = stage)` routes the items it drops
- nothing else goes in a flow: no `let`, no loops. Logic goes in the stages
- a stage that returns `!T` stops the flow with its error, with no `try` written
- a flow is a function, so it can be a stage in another flow. That is how the levels nest
- keep one small, three to nine nodes, and name the nodes as data (`orders`, `sales`), not as actions
- the site draws every flow as a graph, and a click on a stage opens it one level down

Full: "Flows", "Sequences", "Context parameters".

## 7. Levels

A system reads in levels, and each level is a folder depth. The reader starts at the whole system and drills down one level at a time.

```
design/coffee/
    coffee.tsp            L0  the whole shop as one or two flows. every stage is an area's entry point
    contracts.tsp         L0  the contracts the areas share
    files.json                the order the site lists the files in
    orders/
        index.tsp         L1  the area's entry points, its contracts, and its flow
        pricing.tsp       L2  one stage or concern, with its rules as data
        detail/
            rounding.tsp  L3  the business logic: helpers, numeric and text details
```

- a level root is a folder holding a file of its own name (`coffee/coffee.tsp`), its entry
- within a file the order is high to low too: contracts and the flow first, then the functions they call, then their helpers. Declarations are hoisted, so order follows reading
- a folder is a namespace: `design/coffee/orders/pricing.tsp` is in `coffee.orders`. A folder's `scope.tsp` holds the imports and aliases its files share

Full: "High level first", "Levels", "Names and namespaces".

## 8. Who decided what

```tsp
@user /* the owner, in the kickoff notes: "regulars get every tenth drink free" */
const FREE_EVERY: u8 = 10;

@user
function stampsAfter(card: Card, order: Order): u8 {
    @agent("<your model id>", 2026-03-04) {
        let drinks = order.lines |> map(line => line.qty) |> sum;
        (card.stamps + drinks) % FREE_EVERY
    }
}

@agent("<your model id>", 2026-03-04)
function greet(card: Card): str {
    @user { /* chat, 2026-03-03: "never print a customer's full name on a ticket" */
        if (card.hidden) return "hello";
    }
    `hello ${card.firstName}`
}
```

- `@user` marks a declaration or block a person wrote or settled. `@agent(model, date)` marks what an agent filled in. Unmarked code counts as `@agent`: nothing is decided unless it says `@user`
- `@user { … }` inside agent code is a person's rule kept in an agent's function, with a comment citing where it was decided. `@agent { … }` inside `@user` code is the mirror
- `@user` is the decided design: an agent may propose a change to it and never makes one unasked. `@agent` code is open to rewrite
- a person accepts agent code by changing its tag to `@user`. You never do that for them
- a tagged block changes nothing about what the code does

Full: "Who decided what".

## 9. Typed holes

```tsp
function pickBag(stock: list[Bag], roast: Roast): ?Bag {
    ??? "the oldest open bag of this roast first, then the oldest sealed one"
}

function price(order: Order, menu: Menu): Money {
    let fee = ??? "the delivery fee. flat, or by distance?" : Money;
    orderTotal(order, menu) + fee
}
```

- `???` marks code still to write, anywhere a value can go: a whole body, an argument, the right side of a `let`
- `??? "note"` keeps the intent with the hole. `??? : T` gives its type where it can't be inferred
- a hole always type-checks, so the high level of a design is complete and checked before any detail exists
- `tsp check` lists every open hole with its file, line and note: the design decisions still open
- a hole a person left stays theirs. The code that fills it is tagged `@agent`

Full: "Typed holes".

## 10. Templates

A template is a file of text with TSP inside: `ticket.txt.tspx`, `receipt.html.tspx`. The inner extension is the output's language.

```tspx
<? params order: Order, total: Money ?>
Order for ${order.name}

<? for line in order.lines { ?>
- ${line.qty} x ${line.drink}
<? } ?>
Total: ${total}
```

- text is the default. `${expr}` prints a value, escaped for the output's language, and `<? … ?>` holds TSP code
- `<? params … ?>` on the first line declares the inputs. The file is then a typed function named after it, `ticket(order, total): str`, called like any other
- there is no template mini-language: the logic is TSP

Full: "Template files", "Template names".

## 11. Other languages

```tsp
function busiestHour(orders: list[Order]): int <?python
    from collections import Counter
    return Counter(o.placed.hour for o in orders).most_common(1)[0][0]
?>

function checksum(data: bytes): u32 <?rust crc32fast::hash(data) ?>
```

- `<?python … ?>` holds that language's own code, for a body, a statement or one expression. The TSP around it states the types at the boundary
- use it where another language says the idea better: a NumPy calculation, a SQL window query. The design stays TSP
- `` sql`select …` `` and `` css`…` `` are tagged templates, for SQL and CSS used as values

Full: "Other languages".

## 12. Not TypeScript

TSP starts from TypeScript and drops what reads badly. What you write by habit, and what TSP has instead:

| TypeScript | TSP |
|---|---|
| `// comment` | `/* comment */`. `//` is floor division |
| `null`, `undefined`, `T \| null` | `None`, `?T` |
| `a ?? b` | `a orelse b` |
| `c ? a : b` | `if (c) { a } else { b }` |
| `throw`, `try { } catch { }`, `finally` | an error value (`return error.X;`), `try x`, `x catch \|e\| …`, `defer` |
| `for (const x of xs)` | `for x in xs` |
| `[...xs, y]`, `{...a, x: 1}`, `f(...args)` | `[*xs, y]`, `{**a, x: 1}`, `f(*args)` |
| `x instanceof T` | `typeof x is T` |
| `a === b` | `a == b`, which compares values |
| `xs.filter(f).map(g)` | `xs \|> filter(f) \|> map(g)`, the house form |
| `var` | gone: `let` or `const` |

Full: "Decisions taken", "Two ways".

## 13. Beyond the core

Open spec.md at the heading when a design needs one of these: "Classes", "Traits", "Tables" (stores and schemas), "Attributes and reflection", "Registries", "comptime", "Threads", "Shaders", "Program entry", "Views".
