# Start visually

From nothing to a design the user clicks through, in six steps. `tsp` below is the binary the install put in place ([install.md](install.md) says where, and what to do when it is missing).

## 1. Write a small design

Three files are enough to see everything. The folder you check and serve is the project: its files are level 0, and each folder below is one level deeper and a namespace of its own.

`design/coffee/coffee.tsp`, level 0:

```tsp
/** A coffee shop's order intake. Level 0: an order comes in at the counter and ends as a ticket at the bar. */
flow takeOrder(request: OrderRequest, context ctx: Shift): !Ticket {
    order  = request |> parseOrder;
    priced = order |> priceOrder;
    paid   = (priced, request.payment) |> charge;
    paid |> printTicket
}
```

`design/coffee/scope.tsp`, what every file of the project sees:

```tsp
/* Every file under coffee/ sees these: the area's entry points and contracts, named once. */
import {
    parseOrder,
    priceOrder,
    charge,
    printTicket,
    OrderRequest,
    Shift,
    Ticket,
} from orders;
```

`design/coffee/orders/index.tsp`, level 1:

```tsp
/** Level 1: the stages `takeOrder` names, and what passes between them. */

record OrderRequest(name: str, lines: list[Line], pickup: Pickup, payment: Payment);
record Line(drink: DrinkId, qty: u8);
record Order(name: str, lines: list[Line], pickup: Pickup);
record Priced(order: Order, total: decimal(8, 2));
record Ticket(number: u16, order: Order);

/** What a stage knows about the shift it runs in. */
record Shift(day: date, till: u8);

enum Pickup {
    Counter
    Table(number: u8)
}

enum Payment {
    Cash
    Card(last4: str)
}

newtype DrinkId = str;

/** The request as an order, or the reason it can't be one. */
function parseOrder(request: OrderRequest): !Order {
    if (!request.lines) return Err("an order needs a drink");
    Order(request.name, request.lines, request.pickup)
}

function priceOrder(order: Order, context ctx: Shift): Priced {
    ??? "each line at the menu's price. the happy-hour rule isn't decided yet"
}

function charge(priced: Priced, payment: Payment, context ctx: Shift): !Priced {
    ??? "cash is taken at the counter. a card goes to the terminal, and a decline is error.Declined"
}

function printTicket(paid: Priced, context ctx: Shift): Ticket {
    ??? "the next ticket number of this shift"
}
```

Add `design/coffee/files.json`, a JSON list that sets the order the site shows them in: `["coffee.tsp", "scope.tsp", "orders/index.tsp"]`. Without one, `scope.tsp` and `index.tsp` come first and the rest by name.

A name from another folder has to be brought in, as `scope.tsp` does here. Leave that out and the check reports each one as an unresolved name.

## 2. Check it

```
tsp check design/coffee
```

It prints one line for every open hole and every error, as `<file>:<line>:<column>: <what>`, then a last line that counts what it checked. For the three files above:

```
orders/index.tsp:31:5: hole : Priced "each line at the menu's price. the happy-hour rule isn't decided yet"
orders/index.tsp:35:5: hole : !Priced "cash is taken at the counter. a card goes to the terminal, and a decline is error.Declined"
orders/index.tsp:39:5: hole : Ticket "the next ticket number of this shift"
3 files, 0 syntax errors, 0 unresolved names, 0 ambiguous names
```

It exits with 1 when there is an error. Fix and run again until what is left is the holes you mean to leave. Those holes are the decisions still open: give the user that list with the design.

## 3. Serve it

```
tsp site serve design/coffee [--port N]
```

It builds the design into a site, serves it on this machine and prints the address. It runs until stopped: start it in the background, give the user the address, and stop it when they are done. After an edit, the page shows the change on reload.

## 4. What the user sees

- the files in an explorer, each with its level (L0 to L3), in the order `files.json` gives
- the code with highlighting, and a hover on any name: its type, its signature and the doc comment above its declaration
- go to definition by clicking a name, across files, with back and forward
- every `flow` drawn as a graph: a node for each stage, edges for what feeds what. A stage opens one level down, and previews pin into a card that keeps a navigation tree of where they have been
- who decided what: `@user` and `@agent` code in different colours, with a filter for either
- three views of any file: House, the form TSP is written in; Familiar, the same code in the form a TypeScript reader would write; and Side by side
- a hover on a `|>` shows its nested calls, and one on an enum-keyed object its table

Tell them what to look at first: the level 0 file, then a click into each stage.

## 5. Build static files

```
tsp site build design/coffee <out> --title "Coffee shop"
```

For a user who wants the design on a host of their own. `<out>` is a new or empty folder outside the design, or an earlier build of it. Any static file server shows it (a web server, a bucket, a pages host). Opened as a `file://` page it stays blank: the viewer fetches its files.

`--comments`, on `build` and `serve`, lets a reader comment on a line, a range or a file. It needs a server that stores them: read `tsp site build -h` before you offer it.

## 6. Change the viewer

The user wants the dashboard itself changed (its layout, its colours, a panel):

```
tsp site eject <dir>
tsp site build design/coffee <out> --viewer <dir>
```

`eject` copies the viewer's source into `<dir>`, which must be new or empty. Edit that copy, then build or serve with `--viewer <dir>`.

## Stable and nightly

TSP ships on two channels. Stable is the newest tagged release. Nightly is rebuilt from the main branch on every change, so it has what stable lacks and may break. The binary and this skill come from the same release, and the skill describes that binary's commands: a command here that the binary lacks means the two are from different releases. [install.md](install.md) says how to check and how to update.
