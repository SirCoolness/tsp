# TSP: Type-Safe Prototyping (draft)

A language for sketching designs that agents write and people read and edit. TypeScript and TSX are the base. Features are borrowed where another language does them better: Python's data types and operators, C#'s records, LINQ, namespaces and metaprogramming, Zig's error handling, `defer` and `comptime`, Rust's enums, optionals and expression blocks, and PHP's traits and embedded tags. It stays strongly typed throughout.

Status: draft.

## What it's for

The goal of TSP is to give agents and people an easy way to define code that each can understand, so that agents can re-implement it as needed in a more suitable language. The language features are designed to keep it cognitively simple, so people can reason about the code visually.

Some of the language features give automatic flow diagrams. High-level concepts can be communicated to other people, while the low-level concepts and the details are managed by the agents. The language isn't always meant to be written by hand: it can be written as easily as it is defined agentically, and a reader can zoom in and out of different parts and different concepts.

It takes many concepts from computer science and from other programming languages, and gives first-party support for everything that is common or should be reasoned about.

A design choice that makes code harder to read or to picture loses to one that doesn't.

Size is counted in statements, not lines. Layout is free: a pipe written one stage per line, or a call one argument per line, is still one statement, and what a reader carries in their head is the number of statements, not how the lines wrap. So the house rules spend lines to make code easier on the eyes, and the code browser compares a translation with its original by statement count.

TSP is for defining things and concepts quickly. The programmer never fights the language: agents write the implementation, so the language's job is to let a design be said, not to guard it. Where a Rust-style language restricts, TSP informs. The tools show what code does instead of making you mark it: hover says a function changes its argument, that a value is shared with a thread, which overload a call picked, what a `comptime` block generated.

```tsp
function addLine(order: Order, line: Line) {     /* no marker: hover shows "changes order" */
    order.lines.append(line);
}

addLine(order, line);                              /* the call site shows it too */
```

Readable code comes first, and magic is allowed when it is the clearest way to say something. The language converges over time: a feature may start as a built-in, and is re-expressed in TSP itself (a preset in the prelude, a library function) once there is a simple way to do that. Built-ins stay built-ins where that is simplest: per-component tuples are built in today, and could later be tuples marked `@componentwise` in the prelude (Per-component math). Every one of them has a hover note and go to definition into its section of this spec, so where a feature comes from is never a mystery, and presets written in TSP (`@attribute comptime function …`, Field groups and presets) are how you define your own and the direction the built-ins move in.

## Goals, in order

TSP is one language for every part of a system (code, schemas, stores, shaders, templates, pipelines), written to be read. LLMs compile it into the real code, in the real languages. So the first goal is reading, not running.

1. **A consistent definition.** Every feature has one syntax and one meaning, and agents can write it from this spec.
2. **Read it well: the static tools.** Static compiling first: type inference, token navigation and syntax highlighting. So stage 1 is:
   - a tree-sitter grammar, for highlighting in editors and the code browser, with the `<?lang ?>` blocks highlighted by their own languages' grammars
   - a parser and type checker, with inference: TS-style types through tsgo (TypeScript's Go checker) and TSP's own rules on top (see Compiling)
   - a language server: hover with doc comments and types, go to definition, find references, errors as you type. On an overloaded call, hover shows the overload the call resolves to and go to definition opens that overload's body (Types, Overloads)
   Until code runs, an LLM reads the checked TSP and writes the shipped code from it.
3. **Run it, on an existing engine.** Translate to TS/JS and run on Bun or Node, with a small runtime for the Python semantics (value tuples, dicts, unlimited ints), WGSL for shaders, and the stores' own clients for schemas. Writing a runtime of our own comes after, if ever.
4. **Edit it.** An editor where a prototype can be read, navigated and edited, and checked inline, with the `@user` / `@agent` margin, the levels and the flow graph view. T3 Code is the first.
   - first: highlighting from the TextMate grammar (grammar/), and code navigation (go to definition across the project's files, references, hover with doc comments, back and forward), using the code browser's indexer (`tsp.js`) until a language server replaces it
   - then the `@user` / `@agent` margin, which hides the tags until you edit them, and the flow graph view

## How TSP is written

Reach for a feature where it makes the code shorter or clearer, never for show.

### High level first

TSP is code as documentation. A reader starts at the top and sees what the system does; the further down they read, the more business logic and detail they meet. Many features exist to make that order possible:

- a module opens with its contracts (types, interfaces, enums, signatures) and its top-level `flow` or `sequence`
- the functions that do the work come after the code that calls them. Declarations are hoisted, so order follows reading rather than definition
- inside a function, the result comes first and its parts after it (`where`), and the steps are named (labels, `flow`, `sequence`)
- a part not yet designed is a typed hole (`???`): the high level can be complete while the low level is still open
- signature first (`let f: <signature> = …`) puts the contract above the body
- rules are data where they can be: enum-keyed objects, registries, `switch` tables

```tsp
/** Publishes an uploaded video: split into scenes, captioned, encoded, then listed. */
flow publish(upload: Upload, context ctx: JobContext): !Listing {
    clips      = upload |> readClips;
    captioned  = clips |> scenes |> map(captionOne);
    renditions = captioned |> encodeAll;
    (upload, renditions) |> listVideo
}

function readClips(upload: Upload, context ctx: JobContext): !list[Clip] { ??? }

function scenes(clips: list[Clip]): list[Scene] {
    clips |> map(clip => clip.scenes) |> flatten
}
/* … deeper: captionOne, then the rules it uses */
```

#### Levels

A system reads in levels, and each level is a folder depth. A reader drills down one level at a time; the flow graph view opens a node's stage one level down.

| Level | Where | What it holds |
|---|---|---|
| L0 | `src/<system>/<system>.tsp` | the whole system as one or two `flow`s. Every stage is an area's entry point |
| L1 | `src/<system>/<area>/index.tsp` | the area's entry points (the functions L0 calls), its own contracts, and the area's `flow` or `sequence` wiring its L2 stages. Short: about 60 statements |
| L2 | `src/<system>/<area>/*.tsp` | one file per stage or concern, with its rules as data (enum-keyed objects, registries, `switch` tables) |
| L3 | `src/<system>/<area>/detail/*.tsp` | the business logic: helpers, numeric and text details, and `<?python ?>` or `<?sql ?>` blocks where another language reads better |

A level root is a folder holding a file of its own name, its entry, and the project's own source folder whether it has one or not: with no entry, that folder's files are all L0, and each folder below is one level deeper as above. The nearest root wins.

Within a file the order is high to low too: contracts and the flow first, then the functions they call, then those functions' helpers. Shared contracts sit in the system folder beside L0 (`contracts.tsp`).

#### Drawn or written

**Routing is drawn; computing is written.** A stage is a `flow` while its body says where data goes (stages in order, a fan-out, a branch, a filter, a join), and a `function` once it says what a value is (arithmetic, text, a comparison, a lookup). A system is designed flows first: each flow is drawn down to stages that are typed holes, and a hole is filled with code only when its own graph would have no fork or join and the flows above it are `@user`.

How an agent knows when to stop drawing:

- the flow above is not `@user` yet: draw, don't fill. Propose flows whose stages are holes with a note, and write no bodies
- would this stage's graph have a fork or a join (a branch, a filter with a `rest`, a fan-out)? Then it is a flow one level down, and its own stages start as holes
- no fork and no join: it is a function. Stop drawing there. L0 is the one exception: it is drawn even as a straight line
- a branch's condition is a pattern or one named predicate (`needsReview`). The predicate's body is code
- still forking three flows down: stop and say so. The variants probably belong in data (an enum-keyed table), not in a fourth graph

What a reader sees on hover follows the same line. A stage's mark says which it is before the pointer gets there, and each hover gives one answer:

| The stage is | Hover shows | Click |
|---|---|---|
| a flow | its graph, small: the cards and branches, no bodies | opens the graph |
| a function | its code: the signature and the body | opens the file at it |
| a hole | its note and the type it needs | nothing to open yet |
| a branch's condition | the predicate's code, a line or two | opens it |

`examples/pipelines/shop/` is this worked through three levels: an L0 flow a person decided, an L1 flow an agent drew under it, and L2 code where nothing is left to route.

### Who decided what

A prototype mixes what a person thought out with what an agent filled in. TSP marks the difference in the code, so a reader can tell the decided design from the agent's guesses:

```tsp
@user interface Moderator {                      /* a person's contract */
    review(c: Comment): Verdict;
}

@agent("model", 2026-12-11)                      /* filled in by an agent */
class RulesModerator implements Moderator {
    review(c: Comment): Verdict {
        @user {                                      /* a person's ruling, inside agent code */
            if (c.author in moderators) return Verdict(c, "allow");
        }
        classify(c)
    }
}

@user                                            /* a person's signature */
function retryFailed(jobs: list[Job], asked: RetryPlan): !list[JobResult] {
    @agent {                                       /* an agent's body under it */
        jobs
            |> filter(job => job.id in asked)
            |> map(job => runAgain(job, asked[job.id]))
    }
}
```

- `@user` marks a declaration or block a person wrote or settled. `@agent(model, date)` marks one an agent filled in. Unmarked code counts as `@agent`: nothing is decided unless it says `@user`
- a block takes the tag of its declaration unless it carries its own. `@user { … }` inside agent code is a person's rule kept in an agent's function; it carries a comment citing where it was decided. `@agent { … }` inside `@user` code is the mirror: an agent's fill-in under a person's signature
- a tagged block changes nothing about what the code does. Its last line is still the value of whatever encloses it, as if the tag and braces weren't there
- `@user` is the decided design: an agent may not change it without asking, only propose a change. `@agent` code is open for agents to rewrite
- a person accepts agent code by changing its tag to `@user`
- the editor writes the tags itself, from who typed or generated each line, and shows them as a colour in the margin, so nobody has to type them. They stay in the source so that agents, reviews and `reflect` can read them
- a typed hole a person left (`???`) stays `@user`, and the `@agent` code that later fills it is the clearest case: the boundary shows where the person's thinking stopped

How the editor shows them (live preview, as Obsidian does with Markdown):

- the tags are hidden. Who wrote a line shows as a colour in the margin, nothing more
- a tagged block inside code of the other tag is drawn as if it weren't there: no tag, no braces, no extra indent. Its lines sit flush with the code around them, and only the margin colour changes
- with the cursor on a tagged line, or the tags shown on demand, the real text appears (`@user {`, the indent, the closing brace) and can be edited. The cursor moving away hides it again
- the file on disk always has the full text. Only the drawing changes

### House rules

Where TSP allows two forms, a house rule says which one TSP code is written in. A rule is style, not syntax: the other form stays valid TSP, the checker doesn't enforce it, and a reader who prefers it can show it (Views).

- **A call nested more than two deep is written as a pipe**, one stage per line when it runs long. `f(g(x))` is fine; `f(g(h(x)))` is written `h(x) |> g |> f`. The value goes first unless `_` places it (Pipes and streams)

```tsp
/* the house form */
let spec = dot(f.normal, half) |> max(0.0) |> pow(SHINE);

/* the same, nested: valid TSP, not the house form */
let spec = pow(max(dot(f.normal, half), 0.0), SHINE);

/* a long one: one stage per line */
let shaded = distance(f.world, camera.eye)
    |> smoothstep(10.0, 60.0, _)
    |> mix(color, FOG_COLOR, _);
```

- **A simple sequence over items is a pipe.** A loop whose body only filters and does one thing per item, or only does the one thing, is written as a pipe used as a statement: the pipe runs to the end, so the `map` needs no sink (Pipes and streams). A loop stays a loop when its body branches for real, exits early (`return`, `break`, `continue`, `try`) or takes several steps

```tsp
/* the house form: filter, then one thing per item */
c.socket
    |> filter(message => message.op is .Subscribe)
    |> map(message => subscribe(c, message.symbols));

/* the same as a loop: valid TSP, not the house form */
for message in c.socket {
    if (message.op is .Subscribe) await subscribe(c, message.symbols);
}

/* stays a loop: several steps, and an early exit */
for key, entry in plugins.items() {
    let p = entry.T(hub);
    p.start() catch |e| { log(`${key} failed to start: ${e}`); continue; };
    running.append(p);
}
```

- **Pipes over comprehensions.** `xs |> filter(x => x.open) |> map(price)` is the house form. Python's `[price(x) for x in xs if x.open]` stays valid TSP, and isn't house style: a pipe reads in the order it runs, the same way as every other pipe, where a comprehension puts its result first and its source in the middle. `N` copies of a value are `list.repeat(value, n)`, not `[value for _ in 0..n]`

```tsp
/* the house form */
let due = invoices |> filter(invoice => invoice.open) |> map(price);
let bins = list.repeat(0, 256);

/* Python's form: valid TSP, not the house form */
let due = [price(invoice) for invoice in invoices if invoice.open];
let bins = [0 for _ in 0..256];
```

- **A pipe of plain transforms stays on one line; a pipe that processes goes one stage per line.** A stage is a plain transform when it is a bare function name, with no arguments and no lambda (`len`, `u8`, `sum`, `list`, `bytes.concat`), and it does processing when it takes arguments or a lambda (`map(…)`, `filter(…)`, `batchEvery(n)`). A pipe whose stages after the source are all plain transforms stays on one line while it fits in about 80 characters, however many there are: there are no steps to follow one by one. A pipe goes one stage per line, each `|>` indented one level under the source, when a stage does processing and there are three or more stages, or when it runs past about 80 characters. Two short stages may stay on one line: `items |> map(price) |> sum`

```tsp
/* the house form: plain transforms after the source, so one line */
let n = (try await Payments.where(sameDay(_, form))) |> len |> u8;

/* not the house form: a line each for stages with nothing to read in them */
let n = (try await Payments.where(sameDay(_, form)))
    |> len
    |> u8;

/* processing, and three stages: one stage per line */
let net = sales
    |> filter(sale => sale.settled)
    |> map(netOf)
    |> sum;
```

- **A loop or lambda variable over a collection is the singular of its name.** `for lease in leases`, `orders |> map(order => order.total)`, `rows |> filter(row => row.open)`: the name says what each item is, so the reader doesn't carry a letter's meaning in their head. Single letters stay only where they are the convention: indices (`i`, `j`), coordinates and math (`x`, `y`, `t`, `u`, `v`), a shader's built-ins, and `_` for a value left unused. A lambda over an unnamed or obvious value may take a short name only when its body is a single field read and the line is short; a reducer's `(state, data)` is not one of those. When in doubt, the singular

```tsp
/* the house form */
for lease in leases {
    let owed = try await balanceOf(lease);
    if (owed > 0) late.append(Late(lease, owed));
}
let paid = payments |> map(payment => payment.amount) |> sum;

/* not the house form: a letter the reader has to keep resolving */
for l in leases {
    let owed = try await balanceOf(l);
    if (owed > 0) late.append(Late(l, owed));
}
let paid = payments |> map(p => p.amount) |> sum;
```

- **Conditions combine with `all(…)` and `any(…)`.** More than two conditions, or any mix of AND and OR, is written with `all(…)` / `any(…)`, one condition per line (the arguments rule below), nesting `any` inside `all` to show the structure. `&&` and `||` stay for a short pair. "Equals one of these" is `x is .A | .B`, not a chain of `||`

```tsp
/* the house form */
if (all(
    p.lease == lease.id,
    p.paidOn == form.paidOn,
    p.method is .Card | .Ach,
    any(p.settled, p.amount > limit),
    !p.voided,
)) { … }

/* not the house form: a chain whose grouping the reader has to work out */
if (p.lease == lease.id && p.paidOn == form.paidOn && (p.method is .Card || p.method is .Ach) && (p.settled || p.amount > limit) && !p.voided) { … }
```

- **Many arguments go one per line.** A call or constructor with more than two arguments, or any line past about 80 characters, puts one argument per line, indented one level, with a trailing comma, and the closing `)` back at the statement's level. The same for long record and object literals. It costs no statements, so it is free under the measure TSP uses for size (Reading the examples). A short call of plain values, `clamp(x, 0.0, 1.0)` or `vec3(0.6, 0.7, 0.8)`, stays on its line while the line stays under about 60 characters, short enough to take in at a glance

```tsp
/* the house form */
let p = Payment(
    lease = Ref(lease.id),
    paidOn = form.paidOn,
    n = n,
    amount = form.amount,
    method = form.method,
);

/* not the house form: five arguments on one wide line */
let p = Payment(lease = Ref(lease.id), paidOn = form.paidOn, n = n, amount = form.amount, method = form.method);
```

- **A declaration stays on one line up to five fields or parameters.** A record, struct or class header, or a function's declaration, may sit on one line with five fields or parameters or fewer, however wide (`record PaymentForm(lease: LeaseId, amount: decimal(10, 2), paidOn: date, method: PayMethod);`); with six or more it puts one per line. The 80-character and three-argument rule above is for calls and constructors, not declarations. Hover always shows a declaration's fields and parameters one per line, however it is written

- **Indentation shows depth.** Each time a pipe goes into a sub-object or splits, it indents one more level. A stage that pipes into a field's own chain puts that chain on new lines, one level deeper than the stage. A fan-out puts each branch on its own line, one level deeper, and the join continues at the original level. Object and record literals nest one level per sub-object

```tsp
orders
    |> map(order =>
        order.lines
            |> filter(line => line.qty > 0)
            |> map(price)
            |> sum
    )
    |> sum;

let report = {
    period: month,
    totals: {
        gross: sales |> sum,
        net:   sales |> map(netOf) |> sum,
    },
};
```

- **A stage that holds more than one idea is named.** A lambda around a comprehension around a call is a function one level down, named for what it makes, so the pipe reads as plain steps and the detail sits below it (High level first)

```tsp
/* the house form: one stage per line, and the dense stage named one level down */
c.queue
    |> batchEvery(Client.BATCH_EVERY)
    |> map(packBatch)
    |> socket.sendWithin(Client.WRITE_TIMEOUT);

/** One binary message for a batch of ticks. */
function packBatch(ts: list[Tick]): bytes => ts |> map(pack) |> bytes.concat;

/* not the house form: four stages on one line, one of them a lambda around a comprehension around a call */
c.queue |> batchEvery(Client.BATCH_EVERY) |> map(ts => bytes.concat([pack(t) for t in ts])) |> socket.sendWithin(Client.WRITE_TIMEOUT);
```

- **Name the type where a value enters**: a binding, a parameter, a file or function boundary. Inside a body, prefer the shorter form when the lines around it already make the meaning clear; don't make code longer to say what the next few lines already say. A pixel that arrives as a `u32` is typed `Rgba` at the binding, and the body reads `p.rgb`; a number that is a colour for three lines takes `(hex >> (16, 8, 0)) & 0xff`, with no struct declared for it

```tsp
/* the house form: the type named where the pixels enter, the body short */
@binding(0) storage pixels: list[Rgba];
…
let luma = (pixels[id.x].rgb @ REC709) >> 8;

/* a local number, its meaning plain from the next lines: the short form, no type for it */
function css(hex: u32): str {
    let r, g, b = (hex >> (16, 8, 0)) & 0xff;
    `rgb(${r}, ${g}, ${b})`
}

/* not the house form: the binding says u32, so the body spells out what the bits mean */
@binding(0) storage pixels: list[u32];
…
let p = pixels[id.x];
let r, g, b = ((p >> 24) & 0xff, (p >> 16) & 0xff, (p >> 8) & 0xff);
let luma = (r * 54 + g * 183 + b * 19) >> 8;
```

### Two ways

TSP takes its idioms from many languages, so a newcomer meets forms they don't know. A house form is often more lines than its familiar form and seldom more statements: lines are free, and statements are what the reader carries (Reading the examples). Each has a familiar form, the one a TypeScript or JavaScript reader would write. Where TSP allows both, both are TSP; where it doesn't, the familiar form is that language's, labelled with it. `examples/two-ways/` shows every pair working, the familiar form in a `<?ts ?>` or `<?js ?>` block where it isn't TSP, and the code browser's Familiar view rewrites any file this way (Views).

| Idiom | TSP | Familiar | Why the TSP form |
|---|---|---|---|
| Pipe | `dot(n, h) \|> max(0.0) \|> pow(SHINE)` | `pow(max(dot(n, h), 0.0), SHINE)`, TSP too | it reads in the order it runs |
| Loop | `for row in rows { … }` | TS: `for (const row of rows) { … }` | the same header a comprehension has |
| Each item | `rows \|> filter(row => row.late) \|> map(row => remind(row));` | `for row in rows { if (row.late) remind(row); }`, TSP too | a filter and one thing per item read as steps; a loop is kept for branching, early exits and several steps |
| Keep and change items | `rows \|> filter(row => row.active) \|> map(row => row.id)` | Python: `[row.id for row in rows if row.active]`, TSP too; TS: `rows.filter(row => row.active).map(row => row.id)`, TSP too | the steps in the order they run, as every other pipe |
| Optional | `?User`, `s.nick orelse s.name` | TS: `User \| null`, `s.nick ?? s.name` | one empty value, and `orelse` can also leave: `orelse return None` |
| Error | `!list[Row]`, `let f = try open(p);` | TS: `try { … } catch (e) { … }` | the error is in the type, and passing it up is one word at the call that can fail |
| Switch | `switch sky { Sky.Rain(let mm) => …, _ => … }` | `if (sky is Sky.Rain(let mm)) { … } else { … }`, TSP too | the checker sees every case, and each arm binds what it reads |
| Cleanup | `let f = try open(p); defer f.close();` | TS: `try { … } finally { f.close(); }` | the cleanup sits beside the setup |
| Where | ``` `${n} rows` where { n = len(rows); } ``` | ``` let n = len(rows); `${n} rows` ```, TSP too | the result first, its parts after |
| Copy with changes | `s with { retired = true }` | TS: `{ ...s, retired: true }` | a misspelt field doesn't compile, and the copy keeps its type |
| Swizzle | `led.bgr = led.rgb;` | `let red = led.r; led.r = led.b; led.b = red;`, TSP too | one line for one idea, with no temporary |
| Per component | `let r, g, b = (hex >> (16, 8, 0)) & 0xff;` | `let r, g, b = ((hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff);`, TSP too | the shift and the mask are written once, and the three channels read as one |
| Dot product | `(rgb @ REC709) >> 8` | `(r * 54 + g * 183 + b * 19) >> 8`, TSP too | the weights are named once, as data |
| Named bits | `Rgba.fromBits(p).rgb` | `((p >> 24) & 0xff, (p >> 16) & 0xff, (p >> 8) & 0xff)`, TSP too | the layout is declared once and the fields are read by name |
| Program entry | `@main function run(events: str, *, out: str = "heatmap.png"): !str` | C: `int main(int argc, char** argv)`, with `argv` read by hand | the command line is the signature: its names, types, defaults and `--help` are written once, and the return is the exit status |
| Markup in a template loop | `${ top \|> map(player => <li class={…}>{player.name}</li>) }` | `<? for player in top { ?><li …>${player.name}</li><? } ?>`, TSP too | the markup is checked as markup, an attribute left out when `None`, and the loop is a pipe like any other |
| Conditions | `all(ok, fresh, any(a, b))`, one per line when long; `x is .Card \| .Ach` | `ok && fresh && (a \|\| b)`, TSP too; `x is .Card \|\| x is .Ach`, TSP too | the structure shows in the nesting, and a function can be passed, mapped and piped; one name for "equals one of these" |
| Bindings | `const fixed = [0, 10];`: nothing changes through it | JS: `const fixed = [0, 10];` still allows `fixed.push(25)` | `const` means the value doesn't change, not only the name |
| By reference | `function count(ref t: Tally, r: Reading)`, called `count(ref t, r)` | TS: `t = count(t, r)`, the changed value returned | a struct is copied when passed; `ref` at both ends shows the caller's value changes |

### Reading the examples

`…` in an example marks text left out; it isn't syntax. `???` is the typed hole, and is.

Where the spec or the code browser compares sizes (a translation against its original, the house form against the familiar one), it counts statements: each statement ended by `;`, each block statement once (a declaration, an `if … else`), and each block's value line. A pipe over five lines is one statement. The original side is counted by its own language's rule: `;`-ended statements for C#, C++, PHP, JS and TS and GLSL (not the `;` of a `for (;;)` header), the semicolons Go's lexer inserts, Python's logical lines. Line counts are kept for hover.

## Features

Each row's TS column shows what the front end emits. The rows follow the sections below.

| Feature | From | TSP | TS it becomes |
|---|---|---|---|
| **Basics** | | | |
| Types, interfaces, unions, generics, async/await | TS | as in TS, `async (x) => …` lambdas included | the same |
| JSX components | TSX | `<Row label={x} />` in any `.tsp` file, with TSX's parsing rules: no `<T>expr` casts, and a generic arrow is written `<T,>(x) => …`. `<?lang` tags never clash, since a JSX tag never starts with `<?`. `class` is an attribute like any other (`<div class="row">`): it is a contextual word | the same, `class` as `className` for React |
| Comments | TS (block form) | `/* … */` and `/** @param … */` doc comments. No `//` line comments: `//` is floor division, as in Python | the same |
| Bindings | JavaScript | `let total = 0;` can change, as in JS; `const rate = 0.2;` doesn't, and nothing changes through it; no `var`; see Values and references | `let` / `const`, and a frozen view for `const` |
| Copies and references | Python, C# value types and `ref` | numbers, `bool`, `str`, tuples and structs are copied when assigned and when passed (the `copyable` trait); classes, lists and dicts are references; `copy(x)` copies on purpose. `ref` passes a copyable value by reference, written at both ends: `function move(ref p: Point)`, `move(ref a)`. A function may change what it is given: hover says "changes order"; see Values and references | plain assignment, a copy helper, and a box for a `ref` |
| Reserved words | own | only `if`, `else`, `for`, `while`, `switch`, `return`, `break`, `continue`, `goto`, `yield`, `defer`, `errdefer`, `true`, `false`, `None`. Every other keyword is contextual and works as a name where a name fits: `let type = …`, `record Tag(class: str)`. After a dot even a reserved word is a member's name: `TaxTable.for(region)`; see Reserved words | a name TS reserves is renamed |
| Semicolons and values | Rust | a statement ends with `;`; a block's last line with no `;` is its value, so a function ends `total + fees` rather than `return total + fees;` | `return` added |
| `if` and `switch` are expressions | Rust | `let size = if (n > 500) { "large" } else { "small" };`. No ternary `a ? b : c` | a ternary or an immediately run function |
| Loops | Python | `for row in rows { … }`, `for k, v in d.items() { … }`; `while (c) { … }` | `for … of` |
| Expression bodies | C# | `function fmt(x: Money): str => …;`, and the same for methods and operators | a body with one `return` |
| Built-in functions | Python | `len`, `enumerate`, `zip`, `sorted`, `sum`, `min`, `max`, `int(x)`, `str(x)`; `all(a, b, c)` / `any(a, b, c)` combine conditions, and take a list too (`checks \|> all`), so they work as pipe stages and in `map`; `list.repeat(0, 256)` for `n` copies of a value, `bytes.concat(parts)` to join a list of `bytes` | runtime helpers |
| **Data and types** | | | |
| `int`: unlimited size | Python | `let n: int = 10 ** 30;` | `bigint` |
| `uint`: unlimited size, never negative | Rust, Zig (unsigned) | `let count: uint = 0;`; `a - b` below zero is an error, not a wrap | `bigint` with a check |
| `float`: 64-bit, the same type as `f64` | Python | `let r: float = 0.25;` | `number` |
| Sized numbers, overflow checked | Rust, Zig | `u8`…`u128`, `i8`…`i128`, `f32`, `f64`; any width as in Zig (`u3`, `i24`) for bit fields | `number` or `bigint` with range checks |
| Division | Python | `/` gives a float; `//` floors; `%` takes the divisor's sign | runtime helpers |
| Power, bit operations | Python | `**`, `&`, `\|`, `^`, `~`, `<<`, `>>` on `int` | `bigint` operators |
| Chained comparisons | Python | `0 <= i < n`, `a[0] == b[0] == i`. `!=` doesn't chain: Python's `a != b != c` doesn't mean "all different", so it's an error here | each pair, joined with `&&` |
| Membership | Python | `x in xs`, `x not in xs` | `.has()` / `.includes()` |
| Slices | Python | `xs[1:-1]`, `xs[::2]` | `slice()` helper |
| Comma lookups | Python, NumPy | `totals[month, region]` is `totals[(month, region)]` on a dict with tuple keys; `grid[i, j]` and `grid[1:3, 0]` index several dimensions; a class gets the same through `operator [](a: A, b: B)` | a key lookup the compiler builds without allocating a tuple when the key types are known |
| Lists, sets | Python | `list[T]`, `set[T]` | `T[]`, value-aware `Set` |
| Dicts | Python | `dict[K, V]`, ordered, any value key, `.get`, `\|` to merge | runtime `Dict` |
| One literal syntax, the type decides | JS and Python | `{a: 1}` is an object; `let d: dict[str, int] = {a: 1};` is a dict | object or `Dict` |
| Comprehensions | Python | `[row.id for row in rows if row.active]`, `{k: v for k, v in pairs}`: supported, not house style. The house form is a pipe, `rows \|> filter(row => row.active) \|> map(row => row.id)` (House rules) | `map`/`filter` chains |
| Conditional elements | Dart, C's `#ifdef`, JS's `...(x && {…})` | `[a, b, if (cond) c]`, `{id, if (pw) password: pw}`, `comptime if (target == .android) d` | spreads |
| Tuples compare by value | Python | `(1, "a")`, `(x,)`; `==` and dict keys compare contents | runtime tuple (interned) |
| Tuples per component | NumPy broadcasting, HLSL vectors | a tuple of numbers is per component, built in: `(hex >> (16, 8, 0)) & 0xff` shifts and masks each, `(a, b) + (c, d)` adds pairwise, `rgb @ REC709` is the dot product; two lengths that differ are a compile error; see Per-component math | each component written out |
| Tuple return and unpacking | Python | `return total, count;` / `let total, count = f();` / `a, b = b, a;` | an array, then array destructuring |
| Star unpacking and spreading | Python | `let first, *rest = xs;`, `[*xs, y]` in a list, `f(*args, **opts)` in a call, `{**a, x: 1}` in an object or dict. `...` is never the spread: it is only the namespace two up | `const [first, ...rest] = xs` |
| Object destructuring | JS | `let { id, name } = user;` | the same |
| Data primitives | SQL, Python, Temporal | `decimal(12, 2)`, `vector<f32, 1536>`, `date` (literal `2026-12-11`), `instant`, `duration`, `uuid`, `bytes`, `json<T>`, `range<T>` and `a..b`, `newtype`; see Primitives for data | see the section |
| Records and `with` | C# | `record Tag(kind: Kind, note: str)` or the long form with braces; `tag with { kind = "clearance" }`; see Records | a frozen class and a copy |
| Field defaults and deep merge | Python dataclasses, layered configs | `record RetryPolicy(tries: u8 = 3)`; `merge(defaults, file, env)` merges layers field by field, all the way down, where dict `\|` replaces a key's value whole. `merge` is one name with overloads, picked by the arguments; see Records | defaults in the constructor; a runtime merge |
| Lazy fields | C# `Lazy<T>`, Python `cached_property` | `lazy total: Money => …;`: worked out on first read, then kept | a getter that caches |
| Versioned records | own | `@version(2) record Prefs { … }` with `static migrate(old: V1)`: stored data is migrated as it is read; see Records | a parse that reads the version and migrates |
| Types that carry their schema | zod | every record has `T.parse(json): !T` and `T.jsonSchema`, derived from its type with nothing written | generated parse and schema |
| Enums | C#, PHP 8.1, Rust | backed, with methods and data-carrying members; see Enums | a frozen class with one instance per member |
| Enum shorthand | Swift, Zig | `.member` where an enum is expected (a typed `let`, a parameter, a field, a comparison, a `switch` on an enum, a list element of `list[E]`, a `?E`, any value of the enum's type): `endian = .little`, `target == .android`. Where nothing is expected, `.X` is a namespace path | the full name |
| Payload types and folds | own (event reducers) | `Payment.Card.Data` is the record `Card` carries; `events \|> fold(OrderState(), apply)` with `apply: {[k in OrderEvent]: (s: OrderState, d: k.Data) => OrderState}` runs each event through its member's reducer; see Enums | the payload's type; a lookup by tag |
| Nested enums | own (dotted event names) | `enum Event { enum Billing { InvoiceSent, … } }`: `Event.Billing.InvoiceSent`, and `e is Event.Billing` tests membership in the whole group. Instead of long unions of string literals | one tag per leaf, dotted |
| Enum aliases | C# (two names for one value) | `alias Submitted = Placed` inside the enum: another name for the same member | the same member |
| Enums stored as JSON | serde's tagged enums | a data-carrying enum is one JSON value under its tag, `{"kind": "Card", "last4": "4242"}`, and is parsed back by it; `@json(tag = "type")` renames the tag; in a table, one `jsonb` column; see Enums | a parse that switches on the tag |
| Enum-keyed objects | own | `let steps: {[k in Step]: StepConfig} = { Placed: …, Paid: … };`: every member is required, unless a `_: …` entry gives the default for the rest. Over a nested enum the object nests the same way, with `_` at any level; see Nested enums | an object keyed by member |
| Optionals | Rust `Option`, Zig `?T` | `?User` is `Option<User>`: `Some(u)` or `None`. There is one empty value; JS's `null` and `undefined` are gone; see Errors and optionals | `User \| null` |
| None with a reason | own | `none Archived;`, `none Redacted(by: UserId);` declared at file or namespace level, beside types, and named the same everywhere; a `?T` may return `None.Archived`; `x is None` is true for every reason, `x is None.Archived` for that one; see None with a reason | `null`, or a frozen reason object |
| Object types | TS | `props: { label: str, tone?: .Info \| .Warn }`, `type Point = { x: f64, y: f64 };`: a field list, `?` for an optional field. `.Info \| .Warn` declares an inline enum, as a TS string-literal union does, anywhere a type is written | the same, the inline enum as a string-literal union |
| Structs | C, C#, Zig, Rust | `struct Header { magic: u32; … }`: fixed-size fields, a size known when compiling, copied by value; `@packed` for bit layout, and `T.fromBits(n)` / `x.toBits()` to and from the unsigned integer of its exact size; see Structs and bit packing | a view over an `ArrayBuffer`; shifts and masks for `fromBits` |
| Field groups and swizzles | HLSL, GLSL swizzles | `group rgb = (r, g, b);` in a struct or record; `@swizzle("rgba") struct Pixel { … }` makes every group of its letters (`p.rgb`, `p.bgr`, `p.rgba`); `p.(r, a)` is an ad-hoc group; groups read and write; see Field groups and presets | the fields read and written one by one |
| Per-component math | HLSL, NumPy broadcasting, made explicit | `@componentwise` on a type, a group or a function: a scalar applies to each component, two groups of one size go component by component. `p.rgb \|> map(curve.at)` always works; `curve.at(p.rgb)` only where something is marked `@componentwise`; `min`, `max`, `clamp`, `avg`, `sum`, `abs`, `mix` take groups through overloads in the prelude | a loop over the components, unrolled |
| Presets | C# source generators, Zig `comptime` | a `comptime function` marked `@attribute` that edits a declaration while it compiles: `@swizzle` and `@componentwise` are written this way, or built in until they can be; see Field groups and presets | the edited declaration |
| Byte packing | Python `struct`, `int.from_bytes` | `unpack("<HI", buf)`, `pack(">BBH", …)`, `n.to_bytes(4, "big")`, format checked when compiling | `DataView` reads and writes |
| Pointers and pointer math | C, Zig | `&x`, `*p`, `p + 1`, `p[i]`, `q - p`, `**Node`; bounds checked; see Pointers | a reference object: an array and an index, an object and a field, or a box |
| Generic newtypes | phantom type tags | `newtype Ref<T> = (str, int)`: a `Ref<Order>` and a `Ref<User>` don't mix | a branded type |
| Generics that exist at runtime | C# | inside `load<T>()`, `T` is a value: `reflect<T>()`, `T.parse(s)`, `T()`; see Types | a hidden type argument the compiler passes |
| Partial type arguments | curried generics | `generate<Tenant, _>("tenant", opts)`: `_` infers the rest | the inferred arguments filled in |
| Overloads with their own bodies | C# | two `function fmt(…)` with different parameter types, picked by the call's arguments. Hover on a call shows the overload it picked, and go to definition opens that one's body; see Overloads | separately named functions, picked at compile time |
| Static interface members | C# 11 | `interface Parsable { static parse(s: str): !Self; }` | static methods, reached through the type argument |
| Class values | PHP `new $klass`, C# `typeof` | `class<StatsEngine>` is the type of a class that extends `StatsEngine`; `let engines: dict[str, class<StatsEngine>]`, `engines[cfg.engine]()` | constructors |
| Constructor promotion | PHP 8, C# 12 | `class Order(public id: Id, protected region: Region, private discount: float)` | TS parameter properties |
| Construction in three stages | own, C# field initializers | `constructor { … return { rate = … }; }` runs first, then the field initializers top to bottom, each seeing the fields above it, then `after { … }`; see Construction | one constructor in that order |
| Static members | C#, Java | only `static` makes a class member; an instance field through the class, or a static through an instance, is a compile error; a class can't gain fields at runtime; see Statics and `Self` | `static` members |
| Traits | PHP, Laravel's trait hooks | `trait Audited { abstract auditKey(): str; after { … } }`, then `class Order uses Audited` copies its fields and methods in. Abstract members the class must write, an `after` block run once each instance's fields are set, `typeof x is Audited` at runtime; conflicts are resolved with `insteadof` / `as`; see Traits | members copied into the class |
| `Self` | Rust, PHP's late static binding | `static create(): Self` in a base class returns the subclass the caller named: factories without overriding. `class Version implements Comparable<Self>` in generics and interfaces; see Statics and `Self` | `this.constructor`, and the class's own name in types |
| Operator overloading | Python dunders, C# `operator` | `operator +(other: Money): Money`, and the same for `[]`, `in`, `==`, `()`, `<` and iteration; see Custom syntax | a method call, chosen by the operand's type |
| Dynamic calls by name | Python `getattr`, `setattr`, `hasattr` | `getattr(svc, name)(x)`; see Dynamic calls | a lookup, typed by the checker or checked at runtime |
| Method names | own | `methodof Checks` is the union of `Checks`'s method names; with methods `checkStock` and `checkAddress`, `methodof Checks matching "check*"` is `"Stock" \| "Address"`, the part `*` stands for, so a suffix is a checked name. Names only: a method's type is `typeof Checks.stock`; see Dynamic calls | a string union |
| `nameof` | C# | `nameof(user.email)` | `"email"` |
| **Metaprogramming** | | | |
| Attributes | C# | `@table record Order { @key id: Id<Order>; }`; an attribute of your own is a record marked `@attribute`; see Attributes and reflection | metadata kept for reflection |
| Reflection | C# | `reflect<Order>().fields`, `.attrs(@table)`, `.implements(Audited)`; see Attributes and reflection | metadata emitted for types that reach `reflect` or carry attributes |
| Function types as values | C# `MethodInfo`, beside TS's `Parameters<>` / `ReturnType<>` | `reflect(price).params`, `reflect(price).returns`: a function's parameters and return type as data. `typeof price` and `typeof Checkout.submit` are a function's and a method's type, as in TS | metadata for functions that reach `reflect` |
| Registries | factories and plugin lists | `@register("db") class DbEngine extends StatsEngine`, then `registry<StatsEngine>` lists every registered class at compile time, and each entry keeps its type: `engines["db"].T` is `DbEngine`; a duplicate key is a compile error; see Registries | a generated table |
| Samples | example implementations | `@sample` on an example implementation: docs, tests and go to definition see it; production registries leave it out; see Registries | dropped from production builds |
| Plugin discovery | plugin folders | `@discover("plugins/*.tsp") let checks = registry<Check>;` registers each file's class under the file's name, in the order `@order(n)` and `after = […]` give; see Plugins | a generated table |
| Wrappers | Python decorators | `@wrap(timed) @wrap(retry(times = 3)) function fetchThumbnail(…)`: the function names its wrappers, plain functions that take the original and return a function of its type; see Wrapping | the function replaced by its wrapped form where it is defined |
| Interception | method patching, AOP's around advice | `@around(Checkout.submit) function audit(original: typeof Checkout.submit, self: Checkout, …)` wraps a method of code you don't own, and `original` still runs it; see Wrapping | the method wrapped where it is defined |
| `comptime` | Zig | `comptime for field in reflect<T>().fields { … }`, `comptime if (…)`: runs in the compiler and generates code; a `comptime function` returning `type` builds a type, member names computed (Zig's `@Type`); see comptime | the generated code |
| Generated declarations | Zig's `comptime`, C# source generators | `comptime for T in [Track, Album] { @name(`${T.name}Resolver`) class _ { … } }`: whole declarations, named by `@name`. The names are real to the tools: hover shows the expansion, go to definition lands on the template; see comptime | the generated declarations |
| External schemas as types | schema codegen, F# type providers | `comptime import Api from schema("./api.graphql")` turns a GraphQL or JSON Schema file into types | the generated types |
| Exports to other schemas | the same codegen, the other way | `@export(.graphql)`, `@export(.jsonSchema)` on a record or enum writes it into another layer's schema; see Exports | the schema files |
| **Functions and control flow** | | | |
| Named arguments | Python, PHP 8, C# | `price(amount = 10, tax = false)`, for any function, record or class constructor, mixed with positional ones as in Python. Inside a call `=` always names an argument (JS's assignment inside a call is dropped). `*` in a signature makes the rest keyword-only, `**opts: Opts` collects the rest into a typed record | positional arguments, or an options object for `**` |
| Call spreading | Python `*args`, `**kwargs` | `f(*args, **opts)`, checked against `f`'s signature | spread arguments and an options object |
| Partial application | Python `functools.partial` | `partial(price, tax = false)`; `f(_, x)` is the one-argument function `v => f(v, x)` | a closure |
| One or many | `T \| T[]` arguments | a parameter typed `many<T>` takes one value or a list, and the body always sees `list[T]` | a wrap at the call |
| Signature first | TS | `let resolve: <P extends keyof Rule>(state: State, path: ?P = None) => ?Resolved<P> = (state, path) => …;`: the typed name, then an untyped body; the front end treats it exactly like a `function` declaration | the same |
| Context parameters | Kotlin, Scala 3 `using` | `function transcode(f: MediaFile, context ctx: JobContext)`: a call leaves `ctx` out and the compiler passes the caller's; see Context parameters | an ordinary last argument |
| Pattern `switch` expressions | C# | `switch x { let r: Refund when r.amount > 0 => …, _ => … }` | `if` chains; the checker requires every variant to be covered |
| `is` compares values | Python, C# patterns | `is` compares values, everywhere: `x is None`, `pay is Payment.Wire`, `a is (i, "a")` tests `a[0] == i`; `let` binds: `pay is Payment.Card(let n)`, `a is (let i, _)`. A type check is written `typeof shape is Circle`, or as a typed binding, `shape is let c: Circle && c.r > 0`; it is never inferred. `x as T` is a `?T`; see Patterns | the field checks, joined with `&&` |
| Error unions | Zig | `function parse(s: str): !Amount`; the possible errors are inferred; an error is named (`error.NotConfigured`) or a message (`Err("…")`); see Errors and optionals | a `Result` type |
| Panics | Zig, Rust | `panic("…")` for a broken invariant: a crash, never an ordinary error; see Errors and optionals | a thrown `Error` |
| `try` | Zig | `let a = try parse(s);` returns the error to the caller | a check and return |
| `orelse` / `catch` | Zig | `let u = find(id) orelse return None;`, `parse(s) catch \|e\| 0` | a check with a fallback |
| `defer` / `errdefer` | Zig | `defer f.close();` runs on any exit; `errdefer tx.rollback();` runs on an error exit only | `try`/`finally` |
| Bare and named blocks | C, JS, Zig | `{ … }` on its own groups code and scopes its variables; `parse: { … }` names the section (the editor's outline shows it, `break parse` leaves it); `let x = do { …; v };` makes a block a value | blocks, labels, an immediately run function |
| `where` blocks | Haskell | `base + fees where { base = …; fees = …; }` | constants defined before the return |
| Typed holes | Haskell, Idris | `???` marks code still to write, anywhere a value can go: `{ ??? "oldest open bag first" }`, `let fee = ??? : Money;`. It always type-checks, `tsp check` lists every open hole, and the code browser has an open-holes panel; see Typed holes | `throw` with that type and the note in the message |
| Pipes and streams | F#, Elixir | `x \|> f \|> g(2)`: with no `_` the value is the first argument, as in Elixir; `g(2, _)` places it elsewhere; `map`, `filter`, `fold`, `stream<T>`, `parallel(n, f)`, and `merge(a, b, by = …)` for sorted streams, an overload of `merge`; see Pipes and streams | calls; streams as async iterators |
| Flows | own, dataflow graphs | `flow f(x: In): !Out { a = x \|> one; b = a \|> two; (a, b) \|> three }`: named pipes that fan out and join. Inside a pipe, `\|> (header: count, body: bytes.concat)` fans out into a tuple, and `flow { … }` is an inline flow, an expression; see Flows | calls in dependency order |
| Branches in a flow | own, dataflow graphs | `checked = priced \|> if (needsReview) { review } else { approve };`, `paid = checked \|> switch checked.payment { .Card \| .Wallet => charge, … };`: a stage whose arms are stages, the value going through one and the paths rejoining after it; a `switch` covers every member. An `if` condition is a bare predicate applied to the value (`if (needsReview)`) or uses `_` for it (`if (_.total > 1000)`); an `if` with no `else` passes the value through; see Branches, filters and sources | an `if` chain or a `switch` around the arms' calls |
| Filters that route the rest | own | `lines = order.lines \|> filter(inStock, rest = backorder);`: the items kept go on, the rest go to a stage that ends there. `partition(p)` gives both halves as `.kept` and `.rest`; see Branches, filters and sources | one pass that splits the list, and a call for the rest |
| A flow's input by type | own | `flow intake(input)` with `order = input \|> switch { let form: WebForm => fromWebForm(form), … };` at its top: the input's type is the union the arms accept, shown on hover. Written out (`input: WebForm \| CsvRow`), the checker requires an arm for every member. A missing arm for an existing adapter is a hint, and `settings { hints.notSources = [AuditRow]; }` remembers a no; see Branches, filters and sources | a type test per arm |
| Sequences | own (step tables) | `sequence boot { "Load config" => Config.load, … }`; see Sequences | an array of labelled steps and a runner |
| Labels and `goto` | C, Zig | `goto auth;`, `goto (next);` between labelled blocks of one function; see Labels and goto | a loop around a `switch` |
| **Concurrency** | | | |
| Threads | C, C++ (`std::async`, OpenMP), Rust's safety rule | `spawn f(x)`, `parallel for`, `shared` values, `await m.lock()`; see Threads | worker threads and shared memory |
| Shaders | HLSL, WGSL | `@shader module`, `@vertex` / `@fragment` / `@compute` functions, `vec4`, `mat4`, swizzles; see Shaders | WGSL |
| **Stores** | | | |
| Tables and stores | ORMs, SQL, search and document stores | `@table`, `@search(.meilisearch)`, `@document(.mongodb)`, `@wide(.cassandra)`, `@cache(.redis)` on one record; `@key` (one or several), `Ref<T>`, `many`; see Tables | a schema per store, typed queries |
| **Other languages and templates** | | | |
| String interpolation | JS | `` `${n} months` ``, multi-line; no Python f-strings | the same |
| Embedded languages | JS tagged templates | `` sql`select … where id = ${id}` ``, `` css`…` ``: the tag decides highlighting and checks | the same |
| Other languages inside TSP | PHP's `<?php ?>` | `function score(rows: list[Row]): float <?python … ?>`; also for one statement or expression; see Other languages | per stage: the reader, the language's own toolchain, or an LLM's translation |
| Template files | JS template literals, PHP, ERB | `reminder.md.tspx`: text by default, `${expr}` prints, `<? … ?>` holds TSP code. `invoice-email.md.tspx` is the function `invoiceEmail(…)` in its folder's namespace; `<? template name(params) ?>` names it otherwise; see Template files | a typed function returning `str` |
| **Modules and tooling** | | | |
| Namespaces from folders | C#, Python packages | `src/billing/invoices/send.tsp` is in `billing.invoices`; `namespace .Retry;` or `namespace .Retry { … }` adds a level, relative to the folder's namespace; `settings { namespaces.fileLevel = true; }` makes each file one, templates aside; see Names and namespaces | ES modules |
| One rule for names | C# | `a.b` looks around: `a` is found like any name, locality first: level by level up to the root, a declaration before a namespace at each level, the nearer level always winning; then `.b` is read from it. `.X` is relative to this namespace, `..X` to its parent, `...X` two up, and `global.A.B` absolute from the root, as C#'s `global::`; `global` can't name a variable, parameter or field. The same for types, functions and values; see Names and namespaces | imports the compiler adds |
| Program entry | C's `main` | `@main function run(events: str, *, out: str = "heatmap.png"): !str`: the parameters are the command line, read as `std.cli.parse` reads a record of them; the return is the exit status; see Program entry | a `main` that parses `argv`, sets up the contexts and exits with the status |
| The command line | Rust's clap | `std.cli.parse<T>(argv): !T`: a record's fields are arguments and options, an enum with data subcommands, doc comments `--help`; `@short("o")`, `@env("X")`, `@flag`, `@positional`, `@choices(…)`; see The command line | a generated parser |
| Settings | own (editorconfig, per folder) | `settings { templates.naming = .snakeCase; }` in a `scope.tsp`: the root's for the project, a folder's own overriding below it; see Settings | read by the compiler, nothing emitted |
| Scoped aliases and imports | C# `global using`, made scoped | a folder's `scope.tsp` declares aliases and imports for the files in that folder and every one below it. A namespace's own declaration beats an alias from a `scope.tsp` above it; see Names and namespaces | the imports added to each file in scope |
| Who decided what | own | `@user` on what a person wrote or settled, `@agent(model, date)` on what an agent filled in, and `@user { … }` / `@agent { … }` blocks inside the other; see How TSP is written | dropped, or kept as metadata |
| House rules | own | where TSP allows two forms, the one its code is written in: a call nested more than two deep is a pipe; the type is named where a value enters, and a body takes the shorter form; a loop that only filters and does one thing per item is a pipe; a pipe that processes over three stages or more is one stage per line, and one of plain transforms stays on one line; a loop or lambda variable over a collection is the singular of its name; a dense stage is named; see How TSP is written | nothing: style only |
| Parameter names inline | JetBrains' parameter hints | `clamp(x, ‹min›0.0, ‹max›1.0)`: the editor labels each argument passed by position with its parameter's name, except a variable or field of that name and a one-argument call; see Views | nothing: display only |
| Views | own | every construct can be shown in other forms the language defines: a pipe as nested calls, a `@packed struct` as its bits, a file in its familiar form; the language server's `tsp/views`; see Views | nothing: display only |

## Data and types

### Values and references

Names are mutable by default, as in JavaScript. `let` declares a variable that can change; `const` opts in to "doesn't change":

```tsp
let total = 0;
total += 5;                          /* a let changes */

const rate = 0.2;                    /* a const doesn't: no reassignment */
const tiers = [10, 20, 50];
tiers.append(80);                    /* compile error: nothing changes through a const */

let lines = order.lines;             /* a list is a reference: the same list as order.lines */
lines.append(line);                  /* order.lines has it too */
let mine = copy(order.lines);        /* a list of its own */

let p = Point(1.0, 2.0);             /* a struct is copyable */
let q = p;                           /* a copy: changing q leaves p alone */
```

A copyable value is copied when it is passed, too. `ref` passes it by reference instead, written at both ends, as in C#:

```tsp
function nudge(p: Point) { p.x += 1; }          /* changes its own copy: the caller's point stays */
function move(ref p: Point) { p.x += 1; }       /* changes the caller's point: hover says "changes p" */

let a = Point(1.0, 2.0);
nudge(a);                                        /* a.x is still 1.0 */
move(ref a);                                     /* a.x is 2.0 */
```

- `let` can be reassigned and changed through. `var` is gone
- `const` can't be reassigned, and nothing changes through that name: no field set, no append, no call of a method that changes its object. The checker knows which methods change their object, the same inference hover shows (below)
- a `const` made from a fresh value (a literal, a constructor call, a `copy`) freezes the value, and that value is safe to share between threads. A `const` given an existing reference (`const view = order.lines;`) is a read-only view: the value can still change through its other names, so it isn't safe to share until it is copied
- copyable types are copied when assigned and when passed; everything else is a reference. Which types copy is a trait, `copyable`: numbers, `bool`, `str`, tuples and structs have it; classes, lists, dicts and sets don't. A record is an immutable value, so whether it is copied or shared never shows
- `ref` passes a copyable value by reference. It is written on the parameter (`ref p: Point`) and again at the call (`move(ref a)`), so both ends show it. The argument is something that can be assigned: a `let` variable, a field, an element. Classes, lists and dicts are references already, so `ref` matters only for copyable types
- `copy(x)` makes an explicit copy: one level deep for a list, dict or set, a field-by-field copy for a class (its fields that are references still point at the same values). `copy(x, deep = true)` copies all the way down
- a function may change what it is given, with no marker in its signature. The language server infers it and shows "changes order" on hover and at each call site, the way it shows a context parameter. It never shows for a copied parameter, whose changes stay inside the function, and does for a `ref` one. A `const` argument passed to a parameter the function changes, or to a `ref` one, is a compile error at the call
- the threads rule is checked where a value is shared with `spawn` (Threads), not on every function

### Types

TypeScript's type system stays whole: unions, intersections, mapped, conditional and template-literal types, `keyof`, inference, narrowing. What it lacks is C#'s: TS erases a type argument at runtime, so `parse<User>(json)` can't use `User`. TSP keeps type arguments, so the type you pass changes what the function does:

```tsp
interface Parsable { static parse(s: str): !Self; }   /* C# 11 static interface members; Self is the implementing type */

function load<T extends Parsable>(rows: list[str]): !list[T] {
    log(`loading ${reflect<T>().name}`);              /* T is a value here */
    rows |> map(T.parse)                             /* the first error stops the pipe: !list[T] */
}

let orders = try load<Order>(lines);                /* Order.parse runs */
let rates = try load<Rate>(lines);                  /* Rate.parse runs */

function fmt(x: Money): str => `${x.cents // 100} dollars`;   /* real overloads: each has its own body */
function fmt(x: date): str => x.isoformat();
```

- only a generic that uses `T` as a value gets the hidden type argument; the rest translate as TS does
- behaviour that differs by type inside one body: `comptime if (T == int) { … }` or `switch T { … }`
- constraints use TS's `extends`, not C#'s `where T :`: `where` is taken by `where` blocks
- a function, method or operator whose body is one expression can be written `=> expr;`, as in C#
- `Self` in a type is the type it is written in, or the one implementing it in an interface: `interface Parsable { static parse(s: str): !Self; }` replaces the `T extends Parsable<T>` pattern (Statics and `Self`)
- lambdas are TS's, `async` ones included: `rows |> parallel(4, async (row) => await enrich(row))`

#### Object types

TypeScript's object types stay: a list of fields in braces, `?` on a field that may be left out. They suit a shape used in one place, such as a component's props or an option bag, where a record would be ceremony:

```tsp
function Badge(props: { label: str, tone?: .Info | .Warn }) {
    <span class={props.tone orelse .Info}>{props.label}</span>
}

type Point = { x: f64, y: f64 };
let origin: Point = {x: 0.0, y: 0.0};
```

- fields are separated by `,` or `;`, as in TS. A field with `?` has the type `?T` and may be left out of a literal
- an object type is structural, as in TS: any value with those fields fits. A record is nominal and carries its schema, `==` and hashing; reach for one when the shape has a name in the design
- `.Info | .Warn` declares an inline enum wherever a type is written: a field of an object type, a parameter (`function badge(tone: .Info | .Warn)`), a `let`, a return type. It is one, as a TypeScript string-literal union (`"info" | "warn"`) is a type with no name. Its members are written with the shorthand wherever the field is expected (`Badge({label: "Saved", tone: .Warn})`, `props.tone == .Info`), and it is an enum like any other: `switch` must cover its members, and they never turn into strings
- two inline enums with the same members are the same type, as two string-literal unions are, so a field's value passes to another object type that lists the same members

#### Overloads

One name can have several functions, each with its own parameters, doc comment and body, as in C#. A call picks one by its arguments:

```tsp
/** Money as a reader says it: "12 dollars". */
function fmt(x: Money): str => `${x.cents // 100} dollars`;

/** A date in its ISO form: "2026-12-11". */
function fmt(x: date): str => x.isoformat();

/** A rate as a percentage, to `places` decimals: "2.5%". */
function fmt(x: float, *, places: u8 = 1): str { ??? }

let a = fmt(price);                  /* price: Money, so the first */
let b = fmt(2026-12-11);             /* a date: the second */
let c = fmt(rate, places = 2);       /* places names the third's parameter */
let d = fmt("soon");                 /* compile error: no fmt takes a str */
```

- overloads differ in their parameters: how many, their names or their types. Two that no call can tell apart (the same types in the same positions and the same named parameters) are a compile error
- a call is resolved when compiling. The overloads it fits are those whose parameters take its arguments: the count, each named argument a parameter of that overload, each argument's type assignable. Of those the most specific wins: an exact type beats a generic or a wider one
- none fits: a compile error listing each overload and why it doesn't fit. Two fit equally well: an ambiguity warning naming both, and a named argument or a typed value settles it
- the editor follows the resolution. Hover on a call shows the overload it picked, its signature and its doc comment. Go to definition opens that overload's body, not the first one's, and find references on an overload lists the calls that picked it
- a tool that can't type a call, such as the code browser's scanner, resolves it by what it sees: the argument count, the named arguments, and the types of literals and of names declared with one. When that leaves more than one, hover lists them all with the likeliest first, and go to definition opens the likeliest
- methods, constructors and operators overload the same way. A built-in can be overloaded too: `merge` is (Records)
- the overloads of one name may be spread over the files of one namespace; a call sees them all. Two that fit a call equally well there are an ambiguity warning, and hover lists the candidates

### Primitives for data

The types a database or modern app stores, built in so a schema written in TSP maps to columns with nothing lost:

| Type | What it is | Column it maps to | TS it becomes |
|---|---|---|---|
| `decimal`, `decimal(12, 2)` | exact base-10 numbers, for money and rates. `0.1 + 0.2 == 0.3` | `numeric(p, s)` | a decimal runtime type |
| `vector<f32, 1536>` | a fixed-length vector, for embeddings. `a @ b` is the dot product (Python's matrix operator), with `cosine(a, b)` and `norm(a)` | pgvector `vector(1536)` | `Float32Array`, its length checked |
| `date`, `time`, `datetime`, `instant`, `duration` | a calendar date, a wall-clock time, a date and time with no zone, an exact moment in UTC, a length of time. Never one `Date` for all of them | `date`, `time`, `timestamp`, `timestamptz`, `interval` | JS Temporal types |
| `uuid` | a UUID, its own type, not a string | `uuid` | a branded string |
| `bytes` | raw bytes. `bytes.concat(parts)` joins a list of them, and works as a pipe stage: `ts \|> map(pack) \|> bytes.concat` | `bytea` | `Uint8Array` |
| `json` | a JSON value, typed as `json<T>` when its shape is known | `jsonb` | a parsed value |
| `range<T>`, `a..b`, `a..=b` | a range of numbers, dates or instants, end excluded or included (Rust's syntax) | `int4range`, `tstzrange`… | a runtime range |
| `newtype` | a new type over another: `newtype OrderId = uuid`, `newtype Email = str` with a check. Two ids of different types don't mix | the underlying column | a branded type |

- a number literal takes the type it is expected to be: `0.1` passed where a `decimal` is expected is the exact decimal 0.1, with no suffix (`let r: decimal = 0.1;`, `price(0.1)` for a `decimal` parameter). With nothing expected, `1` is an `int` and `0.1` a `float`
- a `date` is written as its ISO form with no spaces, `2026-12-11`: four digits, a dash, two, a dash, two. Subtraction is written with spaces (`a - b`), so the two never meet
- `newtype` covers the long tail (email, URL, IP, phone) without a primitive for each
- a `newtype` can be generic: `newtype Ref<T> = (str, int)` stores the same tuple for every `T`, and a `Ref<Order>` still doesn't mix with a `Ref<User>`. `T` is a tag the checker keeps, with nothing stored for it

### Records

A record is an immutable value with named fields of any type. It can be written short, with its fields in parentheses, or long, one field per line in braces; the two mean the same:

```tsp
record Tag(kind: Kind, note: str);

record Invoice {
    customer: CustomerId;
    period: range<date>;
    lines: list[Line];
}

let t = Tag("promo", "winter sale");
let fixed = t with { kind = "clearance" };  /* a copy with one field changed */
```

- `==` compares the fields, and hashing agrees with it, so records work as dict keys with nothing written
- every record carries its schema: `T.parse(json): !T` and `T.jsonSchema`, derived from the type
- a record can have methods and operators (see Custom syntax); it never changes after it is made
- record, struct, class: a record is an immutable value with fields of any type; a struct is a value with a fixed layout (Structs and bit packing); a class is an object with identity and methods that change it

#### Defaults, lazy fields and versions

A field can have a default, in either form. Layered settings (defaults, then a file, then the environment) merge with `merge`:

```tsp
record RetryPolicy(tries: u8 = 3, wait: duration = duration.seconds(2), backoff: float = 2.0);

record Settings {
    retry: RetryPolicy = RetryPolicy();
    region: Region;
    labels: dict[str, str] = {};
}

let defaults = Settings(region = .US);
let file = try patch<Settings>.parse(read("settings.json"));     /* only the fields the file sets */
let env = try patch<Settings>.parse(envSettings());
let settings = merge(defaults, file, env);                       /* later layers win, field by field */
```

- a field with a default can be left out of the constructor and out of the JSON `parse` reads; the default is part of `T.jsonSchema`
- `patch<T>` is `T` with every field optional, all the way down: what a layer of settings is
- `merge(base, *layers)` goes down through records and dicts: a field or key a layer leaves out keeps the value below it, and a nested record or dict is merged in turn. A list, a set or a plain value is replaced whole
- dict `|` stays Python's shallow merge: a key's value from the right replaces the left's whole

`merge` is one name with overloads (Overloads), picked by the arguments' types: records or dicts merge deep, and streams or lists given `by =` merge sorted (Pipes and streams). The runtime declares them as any overloads are:

```tsp
/** The deep merge of layered settings: later layers win, field by field, all the way down. */
function merge<T extends record>(base: T, *layers: patch<T>): T { ??? }

/** The deep merge of dicts: a key a layer leaves out keeps the value below it. */
function merge<K, V>(base: dict[K, V], *layers: dict[K, V]): dict[K, V] { ??? }

/** The sorted merge: sources each sorted by `by`, joined into one sorted stream. */
function merge<T, K>(*sources: stream<T> | list[T], by: (item: T) => K): stream<T> { ??? }

let settings = merge(defaults, file, env);                       /* records: the deep merge */
let timeline = merge(shipEvents, refundEvents, by = event => event.at);  /* by = is the sorted merge's */
let rows = merge(oldRows, newRows);                              /* compile error: two lists with no by = fit no merge */
```

- `T extends record` takes any record type, and `F extends callable` any function type: a function, a method, a lambda or a wrapper's result (see Wrapping)
- `by` comes after `*sources`, so it can only be named, and it has no default: a call without `by =` never picks the sorted merge
- hover on a `merge` call shows the overload it resolves to, as on any overloaded call

```tsp
record Invoice {
    lines: list[Line];
    lazy total: Money => this.lines |> map(line => line.amount) |> sum;   /* worked out on first read, then kept */
}

@version(2)
record Prefs {
    theme: Theme;
    locale: str = "en";

    @version(1) record V1(darkMode: bool);
    static migrate(old: V1): Prefs =>
        Prefs(theme = if (old.darkMode) { .Dark } else { .Light });
}

let prefs = try Prefs.parse(stored);         /* a version 1 value is read as a V1, then migrated */
```

- a `lazy` field is an expression body, worked out the first time it is read and kept. It isn't stored, parsed, compared by `==` or part of the schema. A record can have one, since keeping the value changes nothing anyone can see
- `@version(n)` stores the version beside the fields (`"_v": 2` in JSON). `parse` reads it, parses that version's record and runs `migrate` up to the current one, one step at a time: version 3 adds `@version(2) record V2` and a `migrate(old: V2)`. Writing always writes the current version
- an earlier version with no `migrate` from it is a compile error

### Enums

C#'s model, with less ceremony, and the parts PHP 8.1 and Rust add. The point: a member is a value of its own type. It never quietly turns into a string or an int.

```tsp
enum Step: int {                 /* backed: each member has a raw value of one type */
    Placed = 1
    Paid = 2
    Shipped = 3

    next(): ?Step => Step.tryFrom(this.value + 1);   /* methods, as in PHP and Java */
}

enum Payment {                   /* members that carry data, as in Rust */
    Ach(routing: str, account: str)
    Card(last4: str)
    Wire
}

@flags enum Perm: u8 { Read = 1, Write = 2, Admin = 4 }   /* C# [Flags] */

let s: Step = .Paid;             /* the shorthand: the type is known */
```

- members are separated by a line break or a comma, as fits the line
- every enum is its own type. `Step.Placed == 1` and `Step.Placed == "Placed"` don't type-check: compare members, or use `.value` / `.name` on purpose
- `.member` stands for a member where an enum is expected: a typed `let`, a parameter, a field, a comparison with a value of the enum, a `switch` on an enum, an element of a `list[E]` (`let picked: list[Shade] = [.Red, .Teal];`), a `?E`, and any other place a value of the enum's type goes. `.A.B` reads a nested group's member the same way (`.Billing.InvoiceSent`). Where nothing is expected, `.X` is a namespace path (Names and namespaces), never a member, so the two readings never meet and there is no ambiguity to settle
- backed enums convert explicitly: `Step.from(2)` (an error if absent), `Step.tryFrom(9)` (an optional)
- `Step.cases` lists the members, so reflection and UI can loop over them
- a `switch` over an enum must cover every member, and the checker says which one is missing
- an enum can implement an interface, like any class
- Python's `auto()` for members whose raw value doesn't matter
- `alias Submitted = Placed` inside the enum gives a member a second name, for an old name kept in stored data. `Step.Submitted == Step.Placed`; `cases` lists it once, and `.name` is `"Placed"`. Parsing and `from` take both names

#### Payloads and folds

A member's payload is a record type of its own, reached through the member: `Payment.Card.Data` is the record `(last4: str)`. That makes a table of reducers, one per member, a typed enum-keyed object:

```tsp
enum OrderEvent {
    Placed(total: Money, at: instant)
    Shipped(on: date)
    Returned(amount: Money)
    Closed
}

type Shipping = OrderEvent.Shipped.Data;              /* the record (on: date) */

let apply: {[k in OrderEvent]: (state: OrderState, data: k.Data) => OrderState} = {
    Placed: (state, data) => state with { total = data.total },
    Shipped: (state, data) => state with { shippedOn = data.on },
    Returned: (state, data) => state with { returned = state.returned + data.amount },
    Closed: (state, _) => state with { open = false },
};

let state = events |> fold(OrderState(), apply);      /* each event through its member's reducer */
```

- `E.Member.Data` is the payload's record; a member that carries nothing has the empty record `()`
- in an enum-keyed type, `k` is the member, so `k.Data` gives each entry its own payload type
- `e.tag` is the member an enum value is, without its payload: `e.tag == .Shipped`
- `fold(init, f)` is a reduce. Given an enum-keyed object of functions instead of one function, it calls the entry for each item's member with the item's payload. A new member is then a compile error until it has a reducer

#### Nested enums

A name with parts (`billing.invoice_sent`) is an enum inside an enum, not a long union of string literals:

```tsp
enum Event {
    enum Billing {
        InvoiceSent(invoice: InvoiceId)
        PaymentFailed(invoice: InvoiceId, reason: str)
    }
    enum Delivery { Packed, Shipped(on: date) }
    Unknown(raw: json)
}

let e: Event = .Billing.InvoiceSent(invoice);
if (e is Event.Billing) { notifyFinance(e); }          /* a member of the group */

let topic = switch e {
    Event.Billing.PaymentFailed(_, let reason) => `billing: ${reason}`,
    let b: Event.Billing => "billing",
    Event.Delivery.Shipped(let on) => `shipped ${on}`,
    _ => "other",
};
```

- the inner enum is a group of the outer one's members. `Event.Billing` is a type too, so a function can take billing events only. `e is Event.Billing` tests membership in the group: a group is a set of members, so `is` compares with each, and no warning applies
- a member's `.name` is its path, `"Billing.InvoiceSent"`, and so is its JSON tag. The shorthand takes the path too: `.Billing.InvoiceSent`
- `Event.cases` lists the leaves; `Event.Billing.cases` lists the group's
- a `switch` covers a group by naming it or by naming each of its members

An enum-keyed object over a nested enum is a nested object that mirrors the enum: a key per group, holding an object keyed by that group's members, and so on down. `_` is the default at any level:

```tsp
type Handler = (e: Event) => !void;

let handlers: {[k in Event]: Handler} = {
    Billing: { InvoiceSent: notifyCustomer, _: logOnly },
    Delivery: { Packed: printLabel, Shipped: emailTracking },
    _: logOnly,                                         /* Unknown, and any group added later */
};

try handlers[e](e);                                     /* the leaf's entry, else the nearest _ above it */
```

- the checker requires every member of each group unless that group's object has `_`. `Billing` names one member and defaults the rest; `Delivery` names both, so it needs none
- a `_` covers its own level only: the top level's `_` above stands for `Unknown`, a leaf, and for any group added later, never for a member missing inside `Billing` or `Delivery`
- a lookup takes the leaf's path, so `handlers[e]` is the entry for `e`'s member, or the nearest `_` above it
- a group can take one value for all its members: `Billing: logOnly` means `Billing: {_: logOnly}`

#### Stored as JSON

Every enum has `parse` and `jsonSchema`, as a record does. A plain enum is stored as its name, a backed one as its raw value, and one with data as one JSON object under its tag:

```tsp
@json(tag = "type")
enum Payment {
    Ach(routing: str, account: str)
    Card(last4: str)
    Wire
}
/* Payment.Card("4242") is stored as {"type": "Card", "last4": "4242"}; Wire as {"type": "Wire"} */

@table record Order {
    @key id: OrderId;
    payment: Payment;                         /* one jsonb column */
}

let p = try Payment.parse(body);              /* the tag picks the member, then its fields are checked */
```

- the tag's key is `"kind"` unless `@json(tag = …)` names another. A field with the tag's name is a compile error
- `jsonSchema` is a `oneOf` with one branch per member, told apart by the tag
- in a `@table`, a field of a data-carrying enum is one `jsonb` column; a plain or backed one is a column of its name or value

### Structs and bit packing

A `struct` is a value whose layout is known when the program compiles: every field has a fixed size, so the compiler knows its size, its offsets and its bytes. That's what makes it usable in shaders, binary formats, files, network packets and a native runtime.

```tsp
/** A file header: 12 bytes, little-endian. */
struct Header {
    magic: u32;
    version: u16;
    flags: Flags;              /* a packed struct, one byte */
    kind: Kind;                /* an enum backed by u8 */
    length: u32;
}

/** One byte, bit by bit: Zig's packed structs with any-width ints. */
@packed struct Flags {
    compressed: bool;          /* 1 bit */
    level: u3;
    channel: u4;
}

let h = try Header.unpack(buf[0:12], endian = .little);
if (h.flags.compressed) { … }
let out: bytes = h with { length = len(body) } |> pack;   /* 12 bytes back */
let size = sizeof(Header);                                /* 12, known when compiling */
```

- fields are fixed-size only: sized numbers, `bool`, `f32`/`f64`, vectors and matrices, `[T; N]`, enums with a sized backing, other structs. No `int`, `str`, `list` or `dict`: those can't have a fixed size. A field that breaks the rule is a compile error
- a struct is a value: assigning copies it, `==` compares the fields. Its fields can change through a `let`; through a `const` it is frozen. Structs are `copyable` (Values and references)
- `@packed` lays fields out bit by bit with no padding, so `u3` takes 3 bits. Without it, fields are aligned as C aligns them, so a struct can cross into C, Rust, Zig or a GPU buffer as it is
- `[T; N]` is a fixed-size array

A `@packed` struct converts to and from the unsigned integer of its exact size: `T.fromBits(n)` reads one, `x.toBits()` gives it back. The first field takes the lowest bits, as the bit-layout view shows, so a pixel stored as `0xRRGGBBAA` declares its fields from alpha up:

```tsp
/** One pixel packed in a u32: 0xRRGGBBAA. */
@packed @swizzle("rgba")
struct Rgba { a: u8; b: u8; g: u8; r: u8; }      /* a: bits 0–7, b: 8–15, g: 16–23, r: 24–31 */

let c = Rgba.fromBits(0xff8000ff);                /* r = 255, g = 128, b = 0, a = 255 */
let n = (c with { a = 0 }).toBits();             /* 0xff800000, a u32 */
let f = Flags.fromBits(0b0101_0011);              /* Flags is 8 bits: a u8 */
```

- the integer's type must have the struct's bit width: `Rgba.fromBits` takes a `u32`, `Flags.fromBits` a `u8`, a 3-bit one a `u3`. A literal is checked against the width; a value of another type is a compile error: a `u64` is converted first, `Rgba.fromBits(u32(x))`, which fails if it doesn't fit
- `fromBits` and `toBits` are shifts and masks, nothing stored. They are how a packed struct crosses into code that holds plain integers
- in a `@shader module`, a `@packed` struct that fits a GPU word (four `u8` in a `u32`, two `u16`, any fields summing to 32 bits) can be a storage element: `storage pixels: list[Rgba]`. WGSL has no `u8`, so the compiler stores the `u32` and lowers each field read to the shift and mask, `pixels[i].r` to `(pixels[i] >> 24) & 0xff`. A packed struct of another width in a buffer is a compile error

- `list[Header]` stores the structs side by side in one block of memory. On JS that's one `ArrayBuffer`, not an array of objects
- shader bindings and stage inputs and outputs are structs

Python's byte functions are there too, with their format strings checked when the program compiles:

```tsp
let tag, size = unpack("<HI", buf[0:6]);       /* tag: u16, size: u32, typed from the format */
let packet: bytes = pack(">BBH", 2, flags, port);
let n = int.from_bytes(buf[0:4], "little");
let raw = n.to_bytes(4, "big");
```

- `pack` and `unpack` read Python's format letters (`<` `>` for byte order, `B` `H` `I` `Q` `b` `h` `i` `q` `f` `d` `s`). The format is read by `comptime`, so the tuple's types come from it and a wrong count or type is a compile error
- they are plain functions rather than a `struct` module, because `struct` is a keyword here

### Field groups and presets

A group names several fields of a struct or record as one: read together, written together, and passed through a function together. A preset is a `comptime` function marked `@attribute`, which edits the declaration it sits on while it compiles. Swizzles are a preset that makes groups:

```tsp
@attribute
comptime function swizzle(T: type, letters: str) {
    permutations(letters, 1..=4)
        |> map(combo => T.addGroup(combo, combo |> map(T.field)));
}

@swizzle("rgba") struct Pixel { r: u8; g: u8; b: u8; a: u8; }

p.rgb = p.rgb |> map(curve.at);  p.bgr = p.rgb;  p.rgba += 1;
```

```tsp
struct Color {
    r: u8; g: u8; b: u8; a: u8;
    group rgb = (r, g, b);           /* a group by hand */
}

let ra = c.(r, a);                   /* an ad-hoc group: (u8, u8) */
c.(r, a) = (255, 128);
```

- a group reads as a tuple of its fields, in order, and is written from a tuple or another group of the same size. `p.bgr = p.rgb` swaps red and blue
- `group name = (a, b, …);` declares one by hand. `x.(a, b)` makes one where it's used, from any fields
- `@swizzle("rgba")` adds a group for every arrangement of one to four of its letters. Each letter names a field
- the shader types are declared the same way: the prelude has `@swizzle("xyzw") @componentwise struct vec4 { … }`, so `v.xyz` and `v * 2.0` are no special case. Built in for now, where that's simpler, with the prelude declaration showing what they do
- hover on a generated member (`p.bgr`) names its preset; go to definition lands in the preset
- a preset receives the declaration as a value (`T: type`) with what it can change: `addGroup`, `addField`, `addMethod`, `addOperator`. What it adds is checked like code written out

#### Per-component math

Per-component math is defined, never implicit. `@componentwise` is a preset that gives a type or a group its per-component operators:

```tsp
@swizzle("rgba") @componentwise struct Pixel { r: u8; g: u8; b: u8; a: u8; }

p.rgb = p.rgb * 2;                    /* a scalar applies to each component */
p.rgb = p.rgb + other.rgb;            /* two groups of one size: component by component */
let level = avg(p.rgb);               /* avg takes a group: an overload in the prelude */

p.rgb = p.rgb |> map(curve.at);       /* any function, always */
p.rgb = curve.at(p.rgb);              /* only where curve.at or the type is @componentwise */
```

- `@componentwise` goes on a type (every group of it), on one group (`@componentwise group rgb = (r, g, b);`) or on a function
- on a type or group marked `@componentwise`, an operator with a scalar applies it to each component, and an operator with a group of the same size pairs the components in order. Two groups of different sizes are a compile error
- `min`, `max`, `clamp`, `avg`, `sum`, `abs` and `mix` take groups through overloads declared in the prelude, which go to definition opens
- for a function of your own, `p.rgb |> map(f)` always works. `f(p.rgb)` works only where `f` or the group's type is marked `@componentwise`, so the short form always traces back to a definition

Tuples of numbers are per component by default, as the shader vectors are. Nothing marks them; it is built in:

```tsp
const REC709 = (54, 183, 19);                     /* Rec. 709 weights, out of 256 */

let rgb = (p >> (24, 16, 8)) & 0xff;              /* (p >> 24, p >> 16, p >> 8), each masked */
let luma = (rgb @ REC709) >> 8;                   /* the dot product: r * 54 + g * 183 + b * 19 */
let mid = ((x1, y1) + (x2, y2)) // 2;             /* pairwise, then each halved */
```

- a scalar broadcasts against a tuple, on either side: `p >> (24, 16, 8)` is `(p >> 24, p >> 16, p >> 8)`, and `t & 0xff` masks each component
- two tuples of the same length go pairwise. Two lengths that differ are a compile error, as with groups
- `@` on two tuples of the same length is the dot product, as on `vector` and the shader vectors: one number, the sum of the pairwise products
- a tuple with a component that isn't a number (`(1, "a")`) has no per-component operators; `==` and `<` compare it whole, as before
- the operators are the arithmetic, bit and shift ones. A comparison (`==`, `<`) on tuples stays whole, so `(1, 2) < (1, 3)` is ordering, not a tuple of `bool`s
- convergence: this is a built-in for now. It could later be written in TSP, as tuples being `@componentwise` in the prelude, the same preset groups and the shader vectors use. Hover on the operator names it either way

### Pointers

Pointers make some algorithms say what they mean: walking a buffer, two cursors meeting in the middle, unlinking a node through a pointer to the link. TSP has C's syntax and Zig's kinds, with every access bounds-checked:

```tsp
function reverse(xs: list[int]) {
    let lo: [*]int = &xs[0];                        /* a many-item pointer: math allowed */
    let hi = lo + (len(xs) - 1);
    while (lo < hi) {
        *lo, *hi = *hi, *lo;
        lo += 1;
        hi -= 1;
    }
}

function remove(head: **Node, target: *Node) {    /* a pointer to the link, so the first node needs no special case */
    let link = head;
    while (*link != target) { link = &(*link).next; }
    *link = target.next;
}
```

- `*T` points at one value, with no math. `[*]T` points into a list, buffer or `bytes`, and allows `p + n`, `p[i]`, `q - p` (the distance) and `<`. `?*T` may be `None`; `*T` can't be
- `&x` takes a pointer to a variable, a field or an element; `*p` reads or writes through it
- math stays inside the list it started in: stepping past either end is an error when read, not undefined behaviour as in C
- on JS a pointer is a small object (a list and an index, an object and a field, or a box for a local), so pointers cost an allocation there. A native runtime would make them real addresses

### Custom syntax

Python lets a class define what `+`, `[]`, `in`, `==` or a call mean for it (`__add__`, `__getitem__` and the rest). TSP keeps the power and uses C#'s spelling, which reads as what it is:

```tsp
record Money(cents: int, currency: Currency) {
    operator +(other: Money): Money =>
        Money(this.cents + other.cents, this.currency);
    operator <(other: Money): bool => this.cents < other.cents;   /* gives <, <=, >, >= and sorting */
}

class Inventory {
    operator [](sku: Sku): Item => …;            /* inventory[sku] */
    operator in(sku: Sku): bool => …;            /* sku in inventory */
    operator for(): Iterator<Item> => …;         /* for item in inventory */
    operator ()(q: Query): list[Item] => …;      /* inventory(q) */
}
```

- `==` and hashing come with every record. A class defines `operator ==` and gets a hash that agrees with it
- `defer`, and guards that release when their scope ends (`await m.lock()` in Threads), cover what Python's `__enter__` / `__exit__` do
- no `__getattr__`-style catch-alls: a missing member stays a type error: no magic objects

### Traits

A trait is PHP's: fields and methods copied into each class that `uses` it. It can also leave members for the class to write, and run code once each instance's fields are set, as Laravel's trait hooks do:

```tsp
trait Audited {
    changes: list[Change] = [];
    abstract auditKey(): str;                    /* every class that uses the trait writes this */

    after {                                      /* runs once each instance's fields are set */
        Change.created(this.auditKey()) |> this.changes.append;
    }

    note(c: Change) { this.changes.append(c); }
}

class Order(public id: OrderId) uses Audited {
    auditKey(): str => `order:${this.id}`;
}

if (x is let a: Audited) { a.note(Change.viewed(user)); }
```

- an `abstract` member has a signature and no body. A class that uses the trait and doesn't write it is a compile error, as with an interface
- a trait's `after` block runs when an instance of a class that uses it is built, once every field is set: the traits' blocks in the order the `uses` list gives, then the class's own `after` (Construction)
- a trait is a type: `typeof x is Audited` is true for an instance of any class that uses it, and `x is let a: Audited` narrows. A function can take `Audited`
- two traits with the same member: `uses A, B { A.touch insteadof B; B.touch as touchB; }`

### Classes

A class is an object with identity and methods that change it. Its constructor parameters sit in its header, and the ones marked `public`, `protected` or `private` are its fields too (constructor promotion, as in PHP 8 and C# 12):

```tsp
class Invoice(public customer: Customer, protected region: Region, lines: list[Line]) {
    /* lines has no marker: a constructor parameter, not a field */
}
```

- `public` is seen everywhere, `protected` by the class and its subclasses, `private` by the class alone
- a header parameter with no marker is a plain constructor parameter: the construction stages see it, and it isn't kept

#### Construction

An instance is built in three stages, always in this order:

```tsp
class Quote(public customer: Customer, items: list[Item]) {
    constructor {                                            /* 1: the parameters, nothing else yet */
        let rates = TaxTable.for(customer.region);
        return {
            rate = rates.standard,
            priced = items |> map(rates.price) |> list,
        };
    }

    subtotal: Money = sum(priced);                          /* 2: top to bottom */
    tax: Money = subtotal * rate;                           /* sees subtotal, above it */
    total: Money = {
        let t = subtotal + tax;
        if (customer.vip) { t * 0.95 } else { t }           /* a block: its last line is the value */
    };
    created: instant = now();

    static count = 0;                                        /* once, when the class loads */

    after {                                                  /* 3: every field is set */
        Quote.count += 1;
        log(`quote for ${this.customer.name}: ${this.total}`);
    }
}
```

1. `constructor { … }` runs first, with the parameters. It may `return { name = value, … }`: a name that is a field sets that field, and the rest are names the field initializers can read. It can't read `this`
2. the field initializers run top to bottom. Each is an expression or a `{ … }` block whose last line is the value, and sees the parameters, the names stage 1 returned and the fields above it, by their bare names. A field below it is a compile error, so the order on the page is the order things happen
3. `after { … }` runs once every field is set, with `this`. The `after` blocks of the class's traits run first, in `uses` order, then the class's own

- a field set both by the constructor's `return` and by an initializer is a compile error, and so is a field nothing sets, unless its type is optional (`?T`, then `None`)
- `static` initializers run once, when the class loads, top to bottom
- a subclass's stages run after its base class's whole construction, `after` included

#### Statics and `Self`

Only `static` makes a member of the class rather than of each instance, and the two never mix:

```tsp
class Version(public major: u16, public minor: u16) implements Comparable<Self> {
    static latest = Version(2, 4);                           /* the type is inferred: Version */
    static const MAX_MINOR: u16 = 99;

    static parse(s: str): !Self {                            /* Self: the class it was called on */
        let a, b = s.split(".", 1);
        Self(try u16.parse(a), try u16.parse(b))
    }

    operator <(other: Self): bool =>
        (this.major, this.minor) < (other.major, other.minor);
}

let v = try Version.parse("2.5");
let m = Version.MAX_MINOR;
let wrong = v.latest;              /* compile error: a static, reached through an instance */
let worse = Version.major;         /* compile error: an instance field, reached through the class */
```

- a static is reached through the class, an instance member through an instance. Anything else is a compile error, and so is setting a field a class doesn't declare: classes can't gain fields at runtime
- a static field's type is inferred from its initializer unless written. `static const` makes it a constant
- `Self` is the class a call named. A static factory in a base class that returns `Self` builds the subclass the caller named (`Admin.parse(s)` is an `Admin`), which is what PHP's late static binding does
- in generics and interfaces `Self` is the implementing type: `implements Comparable<Self>`, and `interface Parsable { static parse(s: str): !Self; }` with `load<T extends Parsable>`. It replaces the `T extends Model<T>` pattern
- a static and an instance member can't share a name in one class (Dynamic calls)

### Dynamic calls

Python's `getattr(obj, name)(…)` is the fun part: config or the backend names a behaviour, and the code calls it. JS can do `obj[name]()`, but the types disappear. TSP keeps both: dynamic, and typed as far as the name is known.

```tsp
class Checks {
    stock(o: Order): Verdict => …;
    address(o: Order): Verdict => …;
}
let checks = Checks();

let run = (name: methodof Checks, o: Order) => getattr(checks, name)(o);   /* name is "stock" | "address": fully typed */
let fromConfig = getattr(checks, cfg.check);         /* cfg.check: str, so this is ?(o: Order) => Verdict */

function runConfigured(order: Order): !Verdict {
    let check = getattr(checks, cfg.check)
        orelse return Err(`unknown check ${cfg.check}`);
    check(order)
}

hasattr(checks, "stock");         /* true */
setattr(form, field, value);      /* field: fieldof Form, value: that field's type */
f(*positional, **named);          /* spread, checked against f's signature */
```

- `methodof T` and `fieldof T` are the names of `T`'s methods and fields. With one of them, the call is checked like a normal call
- they are names only. The type of a method is `typeof Checks.stock`, as in TS (Attributes and reflection)
- with a plain `str`, the result is optional and must be handled (`orelse`, `?.`, `try`): an unknown name is a value, not a crash
- the reflection data makes it work: the same metadata `reflect<T>()` reads, so a type reached by `getattr` keeps its metadata
- registries are the typed form of calling by name: an enum-keyed object of functions (`{[k in Check]: (o: Order) => Verdict}`) or a `@register` decorator that fills one

A family of methods named by a prefix is a set the checker can follow:

```tsp
class Checks {
    checkStock(o: Order): Verdict => …;
    checkAddress(o: Order): Verdict => …;
    summary(o: Order): str => …;
}

type CheckName = methodof Checks matching "check*";      /* "Stock" | "Address" */

function runCheck(name: CheckName, o: Order): Verdict {
    getattr(checks, `check${name}`)(o)                  /* checked: the name is one of the family */
}

let verdicts = reflect<CheckName>().values
    |> map(name => runCheck(name, order))
    |> list;
```

- `methodof T matching "check*"` is the union of what `*` stands for in `T`'s method names that match. The pattern has one `*`, at either end or in the middle. `fieldof T matching` works the same for fields
- a method added with the prefix joins the union, and one renamed leaves it. A `switch` over a `CheckName` must then cover the new one
- a template string that rebuilds the name (`` `check${name}` ``) is a name of the family, so `getattr` with it is typed as a normal call

## Functions and control flow

### Errors and optionals

Errors are values, as in Zig. A function that can fail returns an error union, `!T`: a `T` or an error. An error is one of two kinds:

- a named error, `error.NotConfigured`: a name the caller can test for
- a plain message, `Err("the shop has no customers")`: for a failure nobody branches on

```tsp
type ConfigError = error.NotConfigured | error.BadKey;   /* a set, written out when it is part of a contract */

function shopKey(cfg: Config): ConfigError!str {
    let key = cfg.get("shop_key") orelse return error.NotConfigured;
    if (len(key) != 32) return error.BadKey;
    key
}

function invoices(shop: Shop): !list[Invoice] {          /* the set inferred: ConfigError, a message, and fetch's */
    let key = try shopKey(shop.config);
    if (!shop.customers) return Err("the shop has no customers");
    try fetch(key, shop.customers)
}

function invoicesOrNone(shop: Shop): !list[Invoice] {
    invoices(shop) catch |e| switch e {
        error.NotConfigured => [],              /* a shop not set up yet: no invoices */
        Err(let m) => { log(m); [] },           /* any message */
        _ => return e,                          /* the rest go up */
    }
}
```

- the possible errors of `!T` are inferred from the body, as Zig infers an error set: the editor shows them on hover, and a `switch` over them must cover each one or end in `_`. `E!T` states the set, for an interface or a public contract
- `try x` returns `x`'s error to the caller; `x catch |e| …` handles it; `defer` and `errdefer` run on the way out. TS's `try { } catch { }` and `throw` are dropped
- `?T` is `Option<T>`, an enum of `Some(value)` and `None`, read with the same tools as any enum: `orelse`, `?.`, `x is Some(let u)`, `switch`
- `orelse` takes a fallback value or leaves: `find(id) orelse return None`, `row.day orelse continue`. It is TSP's spelling of TS's `??`, which is dropped
- `null` and `undefined` are gone; `None` is the one empty value

#### None with a reason

There is one `None` type, and it can say why a value is missing. A reason is declared once, at file or namespace level beside the types, and a function returning `?T` may return a reason in place of plain `None`:

```tsp
none Archived;                                 /* declared once, beside the types */
none Redacted(by: UserId);                     /* a reason can carry data */

function profile(id: UserId): ?Profile {
    let u = Users.get(id) orelse return None;
    if (u.archived) return None.Archived;
    if (u.redactedBy is Some(let who)) return None.Redacted(who);
    Some(u.profile)
}

let p = profile(id);
if (p is None) { … }                           /* true for None and for every reason */
if (p is None.Archived) { … }                  /* only for that one */
let shown = switch p {
    None.Redacted(let by) => `hidden by ${by}`,
    None.Archived => "archived",
    None => "not found",                        /* a reason before a bare None, or it never matches */
    Some(let pr) => pr.name,
};
```

- `x is None` is true for every reason; `x is None.Archived` only for that one. `x is not None` is the usual check that a value is there
- `==` compares exactly: `None.Archived == None` is false, and so is `None == None.Archived`. Test with `is` to mean "missing, for any reason"
- a `switch` arm for a reason matches before one for bare `None`; an arm `None` after the reasons takes the rest. An arm for a reason below a bare `None` arm is a compile error, since it can't match
- a reason is declared at file or namespace level, beside types, or generated by `comptime` code there: a `comptime` function, an attribute, a `comptime` block. Never inside a runtime function's or method's body: a reason needs its value when compiling, and every caller must be able to name it
- reasons live in one project-wide namespace, so `None.Archived` means the same everywhere. A second `none Archived` is a compile error
- `orelse`, `?.` and truthiness treat every reason as `None`
- the type stays `?T`: a function doesn't declare which reasons it returns. Hover lists the ones its body can return, as it lists an error set

```tsp
comptime for reason in ["Expired", "Revoked", "Superseded"] {   /* generated at file level, so every caller can name them */
    @name(reason) none _;
}

function token(id: TokenId): ?Token {
    let t = Tokens.get(id) orelse return None;
    if (t.revokedAt is Some(_)) return None.Revoked;
    Some(t)
}
```

A broken invariant is not an error: it is a bug, and the program stops. `panic(msg)` is Zig's and Rust's:

```tsp
record Money(cents: int, currency: Currency) {
    operator +(other: Money): Money {
        if (other.currency != this.currency) panic(`mixing ${this.currency.name} and ${other.currency.name}`);
        Money(this.cents + other.cents, this.currency)
    }
}
```

- `panic` stops the program, or the thread, request or test it runs in, with the message and the stack. `defer`s run on the way out
- `catch` doesn't catch it, and it isn't in any error set. A test checks for one with `expectPanic(() => …)`
- its type is `never`, so it fits where any value is needed
- use it only for what no input can cause. A bad file, a missing key or a refused call is an error value

### Typed holes

`???` marks code still to write. It is how the high level of a design is finished before its details exist: the hole stands where the detail goes, and everything around it is checked.

```tsp
function pickBag(stock: list[Bag], roast: Roast): ?Bag {
    ??? "the oldest open bag of this roast first, then the oldest sealed one"
}

function price(order: Order): Money {
    let fee = ??? : Money;                         /* a hole as a value; `: Money` gives its type */
    let base = order.lines |> map(line => line.amount) |> sum;
    base + fee
}
```

- a hole stands anywhere a value can: a whole body, a statement, an argument, the right side of a `let`
- `??? "note"` keeps the intent with the hole, for whoever fills it. `??? : T` gives its type where inference can't; both together are `??? "note" : T`
- a hole always type-checks. The program is checked around it as if it held a value of the expected type, so the high levels are complete and checked before any detail exists. The editor shows the type the hole needs on hover
- `tsp check` lists every hole: its file and line, the expected type and the note. The code browser has an "open holes" panel with the same list for the whole project: the design decisions still open
- a hole a person left is `@user`. When an agent fills it, the code that fills it is tagged `@agent` (Who decided what)
- run before it is filled, a hole fails with its type and its note in the message

### Patterns

`is` compares values, as Python's does, everywhere it appears: in an `if`, a `switch` arm, a pattern inside a pattern. A bare name or a literal is a value to compare with, and `let` binds a new name:

```tsp
if (x is None) { … }                           /* x has no value */
if (pay is Payment.Wire) { … }                 /* that member */
if (pay is Payment.Card(let n)) { log(n); }    /* that member, binding its field */
if (pay is .Ach | .Wire) { … }                 /* one of these: pay is .Ach || pay is .Wire */

let a = (3, "a");
let i = 3;
if (a is (i, "a")) { … }                       /* compares: a[0] == i */
if (a is (let n, _)) { log(n); }               /* binds n to a[0] */
```

A type check is written as one, never inferred: `typeof x is T`, or a typed binding inside a pattern:

```tsp
if (typeof shape is Circle) { … }              /* a type check */
if (shape is let c: Circle && c.r > 0) { … }   /* type-tests, then binds */
if (shape is Circle) { … }                     /* warning: Circle is a type, and shape can never equal it */

let label = switch pair {
    (let o: Order, "a") => o.id,               /* a type test inside a tuple */
    (let o: Order, let tag) => `${o.id} ${tag}`,
    _ => "other",
};

let circle = shape as Circle;                  /* ?Circle: Some if it is one, else None */
```

- a bare name or a literal compares with `==`'s meaning: `a is (i, "a")` is `a[0] == i && a[1] == "a"`. `x is None` holds for `None` and every reason (None with a reason)
- an enum member or record in a pattern takes patterns for its fields: `Payment.Card(let last4)`, `Some(let u)`, `Event.Billing.PaymentFailed(_, let reason)`. A member that carries data, written without its fields, matches that member whatever it carries: `r.sky is Sky.Rain` is `r.sky is Sky.Rain(_)`
- `let n` binds whatever is there. `let n: T` tests that the value is a `T` and binds it with that type
- `typeof x is T` is the type check: true when the value's type is `T` or extends, implements or uses it. `typeof x is not T` is its negation. `typeof x` alone, in an expression, is the value's type as data, as `reflect` reads it
- a nested enum group is a set of members, so `e is Event.Billing` tests membership in it, with no warning (Nested enums)
- a type written where a value is compared is a lint warning, since the value can never equal a type: on `shape is Circle`, "Circle is a type, and shape can never equal it: did you mean `typeof shape is Circle`?" A value whose own type is `type` (a field's type from `reflect`) compares with a type as a value, with no warning: `f.type is uuid`
- alternatives: `p.method is .Card | .Ach` is `p.method is .Card || p.method is .Ach`, the `|` of inline enums and object types. It works in a `switch` arm too, `.Card | .Ach => …`, and for any pattern (`x is None | None.Archived`, `f.type is Ref | many`). Alternatives can't bind with `let`: each would bind something else
- `_` matches anything and binds nothing
- `x as T` is a type test that gives a `?T`, never a cast that can fail: `shape as Circle orelse return`
- a `switch` arm is a pattern, optionally `when` a condition: `let r: Refund when r.amount > 0 => …`

### Context parameters

Some values reach nearly every call of a subsystem: the job, its log, its metrics. Passing them by hand buries the data in plumbing, and a global hides who needs them. A context parameter is in the signature but not in the call, as Kotlin's context parameters and Scala 3's `using` are:

```tsp
record JobContext(job: JobId, metrics: Metrics, log: Log);

function transcode(f: MediaFile, context ctx: JobContext): !Rendition {
    ctx.log.info(`transcoding ${f.name}`);
    try encode(f)                                  /* encode takes a JobContext too: passed on, unwritten */
}

function encode(f: MediaFile, context ctx: JobContext): !Rendition { ??? }

function processUpload(upload: Upload): !list[Rendition] {
    context let ctx = JobContext.start(upload);    /* calls below this line get it */
    upload.files |> map(transcode)
}
```

- a parameter marked `context` comes after the others. A call leaves it out, and the compiler fills it with the caller's value of that type: one of the caller's own context parameters, or a `context let` in scope
- it is found by type, not by name. No value of the type in context, or two, is a compile error at the call
- a call can still pass one by name, to override it: `transcode(f, ctx = testJob)`
- a `flow`'s context parameters reach its stages the same way, so its lines show data only
- the editor shows a filled context as a faint hint at the call; TS gets an ordinary last argument

### Pipes and streams

`|>` passes the value on its left to the function on its right, as in F# and Elixir. The rule is Elixir's: with no `_`, the value is the first argument; `_` places it elsewhere:

```tsp
let report = path
    |> read
    |> parse(strict = true)
    |> validate
    |> summarise;
/* the same as summarise(validate(parse(read(path), strict = true))) */

let total = order |> applyDiscount(code);     /* applyDiscount(order, code) */
let line = total |> format("{} due", _);      /* format("{} due", total): _ places it */
```

The same pipe works on lists and on streams. Writing code as a pipeline tells the compiler its shape, and that is what lets it optimise:

```tsp
lines(path)                              /* stream<str>: read as it arrives */
    |> skip(1)                           /* the header */
    |> map(parse)
    |> parallel(4, classify)             /* four threads: the Threads rule checked on what classify is given */
    |> filter(row => row.kind == "sale")
    |> batch(500)
    |> map(db.insert);                   /* one insert per batch, with back pressure up the pipe */
```

A pipe used as a statement runs its stream to the end, so the last `map` above needs nothing after it. A sink (`|> sum`, `|> list`) is only for a value the code keeps:

```tsp
let inserted = lines(path)
    |> skip(1)
    |> map(parse)
    |> batch(500)
    |> map(db.insert)                    /* the rows each insert wrote */
    |> sum;
```

- a stage is a function name, or a call: `|> f(x)` is `f(value, x)`, and a call with `_` puts the value where `_` is. `f(_, x)` outside a pipe is the one-argument function `v => f(v, x)`, so `|> map(f(_, x))` maps it
- a tuple on the left spreads into the stage's first parameters: `(a, b) |> f` is `f(a, b)`
- the stage functions take their source first, so `rows |> map(parse)` is `map(rows, parse)` and `|> fold(init, f)` is `fold(rows, init, f)`. A method chain (`rows.map(parse)`) reads the same
- the stage functions: `map` (each item through a function), `filter`, `skip`, `take`, `batch`, `parallel`, `fold`, `sum`, `count` and `list`. There is no separate `each`: `map` is the one name for running a stage on every item, and a pipe used as a statement runs to the end, so `rows |> map(send);` sends every row with no sink after it. In an `async` function the statement waits for the stream to finish. `fold(init, f)` is a reduce, and with an enum-keyed object of reducers it picks one per item (Enums, Payloads and folds)
- `merge(a, b, by = key)` joins streams or lists that are each sorted by `key` into one sorted stream, taking the smaller head each time; on a tie the earlier argument goes first: `merge(shipEvents, refundEvents, by = e => e.at)`. It is one overload of `merge`: given records or dicts, `merge` is the deep merge of layered settings, and two lists with no `by =` fit neither, a compile error (Records)
- `stream<T>` is an async stream of values. Each stage takes items as they come, and a slow stage slows the ones before it (back pressure) rather than piling items up in memory
- on a list, a pipe is lazy and fused: `map`, `filter` and `skip` become one loop with no list in between. Where a list is expected (a typed `let`, a parameter, a field, a return) the pipe collects into one by itself; elsewhere `|> list` collects it, and `|> dict` collects `(key, value)` pairs into a dict
- `flatten` joins a list of lists into one, as a stage: `clips |> map(clip => clip.scenes) |> flatten`
- a stage that returns `!T` stops the pipe at the first error, as a flow's stage does, so the pipe's value is `!`: `rows |> map(T.parse)` is a `!list[T]`, returned as it is or passed up with `try (rows |> map(T.parse))`
- `parallel(n, f)` runs a stage on `n` threads and keeps the order; `parallel(n, f, ordered = false)` doesn't
- the LINQ operators are plain functions too, so `rows |> Where(row => row.active) |> GroupBy(row => row.month)` and the method chain are the same code. A pipe also takes free functions, which a method chain can't
- a pipeline is data the compiler and tools can read: `@trace` logs each stage, and the editor can show items per second for each one

### Flows

A `flow` is a graph of named pipes: a function whose body says which data feeds which stage. It is what a level's top shows, and the editor draws it as nodes:

```tsp
/** Level 0: an uploaded video in, one published listing out. */
@user
flow publishVideo(upload: Upload, context ctx: JobContext): !Listing {
    probes     = upload.files |> map(probeFile(_, upload));
    firsts     = probes |> map(transcode);
    languages  = firsts |> detectLanguages;          /* firsts feeds two lines: the pipe fans out */
    captions   = (probes, languages) |> transcribe;  /* a tuple joins two pipes */
    renditions = (firsts, captions) |> burnIn;
    thumbs     = renditions |> pickThumbnails;
    manifest   = renditions |> packageStreams;
    (manifest, thumbs) |> publishListing             /* the last line is the output */
}
```

- each line is `name = source |> stage |> …;`, a node. A source is a parameter, an earlier node, a field of one, or a tuple of them, which joins them. A name used by two lines fans out
- the last line, with no `;`, is the flow's output
- a stage is a function name, a call (the value goes first, or where `_` is), a stage function (`map(f)`, `filter(p)`, `filter(p, rest = stage)`), or a branch (`if` or `switch` whose arms are stages: Branches, filters and sources). Nothing else goes in a flow: no `let`, no loops, no other statements. Logic goes in the stages
- a node's name binds once, like a `const` or a `where` name
- a stage that returns `!T` stops the flow with its error, naming the node: no `try` is written. The flow's return type is then `!`
- a node runs once its inputs are ready. Two nodes that don't depend on each other may run at the same time when their stages are async
- a flow is a function: it is called like one, and it can be a stage in another flow. That is how the levels nest
- `publishVideo.graph` is its nodes and edges as data, for the editor's graph view, `@trace` and a progress UI
- keep a flow small (3 to 9 nodes), and name the nodes as data (`rows`, `checked`), not as actions

#### Fan-outs and inline flows

Chaining is the default: each stage takes the one before it. When a value feeds more than one later stage, a pipe can split. A small split is a tuple of stages inside the pipe, a fan-out: each stage gets the same value, the result is a tuple, and the next stage takes it as its arguments, by the `(a, b) |> f` rule. Branches may be named, and named branches arrive as named arguments:

```tsp
ts
    |> map(pack)
    |> (
        header: count |> Header.forCount,
        body:   bytes.concat,
    )
    |> socket.sendFramed;                /* socket.sendFramed(header = …, body = …) */
```

A bigger one (a branch name used more than once, more than one join, branches that branch again) is an inline `flow { … }`: an expression with a flow's body and no declaration. Its last line is its value:

```tsp
let sent = flow {
    packed = ts |> map(pack);
    header = packed |> count |> Header.forCount;
    body   = packed |> bytes.concat;
    (header, body) |> socket.sendFramed
};
```

- a branch is a chain of stages with no source of its own: the value goes into its first stage, as it would after `|>`
- a branch's name is the parameter it fills in the next stage; unnamed branches fill the first parameters in order
- an inline flow follows a named flow's rules (Flows): each line is a node, a name binds once, a stage that returns `!T` stops it with its error. It sees the names in scope around it
- an inline flow is always valid in place of a fan-out. Both draw as the same graph in the code browser, on hover
- not taken: Elixir's `then(v => …)`, a `|&` operator, a `|> let name` in the middle of a chain. The fan-out and the inline flow say the same with the pipe and the flow TSP already has

Which to use:

| Use | When | Shape |
|---|---|---|
| a plain pipe | one value through a chain of stages, anywhere in code | an expression |
| a fan-out, `\|> (a, b)` | a value feeds two or three stages that join right after | a tuple of stages inside a pipe |
| a branch, `\|> if (p) { a } else { b }` or `\|> switch k { … }` | a value takes one of several paths, which rejoin | a stage whose arms are stages (Branches, filters and sources) |
| an inline `flow { … }` | a value feeds several stages that are used more than once, joined more than once, or branch again | an expression with a flow's body |
| `flow` | a function's body is data moving between stages, with intermediate results that fan out or join | a dataflow graph, drawn as nodes |
| `sequence` | ordered steps run for their effects (boot, setup, a migration), with labels for logging and a progress UI | a labelled list, run top to bottom |
| labels and `goto` | steps that branch and loop back (a protocol, a retry dance) | a state machine inside one function |

#### Branches, filters and sources

A flow says where data goes, and that includes which way. `if` and `switch` are pipe stages whose arms are stages, and a filter sends the items it drops to a stage of their own with `rest =`. One decision stays in one place, and the checker still names a member with no arm:

```tsp
/** L0: an order in, a receipt out. */
@user
flow intake(order: Order, context ctx: Shop): !Receipt {
    lines   = order.lines |> filter(inStock, rest = backorder);
    priced  = (order, lines) |> price;
    checked = priced |> if (needsReview) { review } else { approve };
    paid    = checked |> switch checked.payment {
        .Card | .Wallet => charge,
        .Invoice        => invoice |> awaitTransfer,
        .GiftCard       => redeem,
    };
    (paid, lines) |> fulfil
}
```

- `|> if (p) { a } else { b }` is a stage: the value goes through `a` when the condition holds and through `b` when it doesn't
- the condition takes two forms. A bare predicate name is applied to the value, as `filter`'s is: `if (needsReview)`. Otherwise `_` stands for the value: `if (_.total > 1000)`, `if (inStock(_, warehouse))`. The precedents are point-free style (Haskell's `filter isOpen`, F#'s `List.filter isOpen`, Python's `filter(is_open, xs)`) and Scala's `_` placeholder (`orders.filter(_.total > 1000)`)
- an `if` with no `else` passes the value through unchanged when the condition doesn't hold, as a `map` would: `held = checked |> if (_.total > 1000) { hold };`. The arm gives the value's own type. Dropping is `filter`'s job, never `if`'s
- `|> switch k { pattern => arm, … }` is a stage. With a subject, `switch checked.payment`, the arms match the subject and the piped value travels. With none, `|> switch { … }`, the arms match the piped value itself (sources, below)
- an arm that names a stage (a function, a chain such as `invoice |> awaitTransfer`, a call with `_`) is given the piped value. Any other arm is the result itself, as in every `switch`: `let form: WebForm => fromWebForm(form)` uses its own binding
- the arms rejoin: the branch's value is the value of the arm that ran, and the pipe goes on from there. The arms give one type, as a `switch` expression's arms do
- a `switch` stage covers its subject, as a `switch` expression does (Patterns): every member of an enum, every member of a union, or a `_` arm. The checker names a missing one
- an arm that returns an error leaves the flow with it, naming the node, as any stage does (Flows)
- `filter(p, rest = stage)` keeps the items `p` holds for and sends the rest to `stage`, which ends there: its value is not the node's. `filter(p)` with no `rest` drops them
- `partition(p)` stays a plain function: `stock = lines |> partition(inStock);` gives a record with `.kept` and `.rest`, and both go on as sources of nodes of their own
- per item, inside a `map`, a branch is an ordinary `if` expression: `map(line => if (inStock(line)) { reserve(line) } else { backorder(line) })` branches and rejoins for each item
- an arm that runs past three stages, or branches again, is a named `flow` one level down (Drawn or written)

Which to use:

| Use | When |
|---|---|
| `\|> if (p) { a } else { b }` | one value takes one of two paths, which rejoin |
| `\|> switch key { .A => a, .B \| .C => b }` | an enum picks the path; the checker names a member with no arm |
| `\|> filter(p, rest = stage)` | many items: keep some, and the rest go to a stage that ends there |
| `partition(p)`, then `.kept` and `.rest` | both halves go on as nodes of their own |
| a named `flow`, one level down | an arm runs past three stages, or branches again |

**Where the input comes from.** A flow that takes its input in several shapes says so at its top, with a `switch` stage on the input's type. Each arm binds its value with a type (`let row: CsvRow`) and turns it into the one the flow works on:

```tsp
/** An order, however it arrives, in; a receipt out. */
@user
flow intake(input, context ctx: Shop): !Receipt {
    order = input |> switch {
        let order: Order    => order,
        let form: WebForm   => fromWebForm(form),
        let row: CsvRow     => fromCsv(row),
        let call: PhoneCall => fromCall(call),
    };
    lines = order.lines |> filter(inStock, rest = backorder);
    /* … the rest of intake */
}
```

- the input's type is inferred: `input` carries no type, and is the union of what the arms test for, as `!T` infers its error set. Hover on `intake`, and the graph's inputs card, show `Order | WebForm | CsvRow | PhoneCall`. A new arm widens the flow and nothing else changes
- writing the union out is allowed, for a flow that is a public contract: `flow intake(input: WebForm | CsvRow | PhoneCall)`. The checker then requires the switch to cover it, and a member with no arm is an error, as a missing enum member is. The two are checked both ways, as `E!T` is against its body
- an untyped parameter is allowed only on a flow whose first node switches on it by type. Anywhere else a parameter takes its type, by the house rule to name the type where a value enters; here the arms' typed bindings name it
- the arm for the flow's own type (`let order: Order => order`) lets code that already holds one call the same flow
- one flow and one place: a source is an ordinary branch, drawn as every other branch is (below)
- two sources of the same shape (a phone order typed into the web form) look the same to a type switch: one of them takes a `newtype`, or the switch is over an enum that carries the data
- a source not designed yet is an arm with a hole: `let scan: FaxScan => ??? "scanned orders, not designed"`

When a function that makes the flow's type from a new one exists (`fromFax(scan: FaxScan): !Order`) and the switch has no arm for it, the tools offer one:

| What happened | What the tools say | How loud |
|---|---|---|
| `fromFax(scan: FaxScan): !Order` exists, and `intake` has no arm for `FaxScan` | one hint on the switch, and a dashed arm in the graph: "add an arm for FaxScan?" The code action writes the arm. "Not a source" records the answer, and the hint is gone for good | a hint: no squiggle, and never among the errors of `tsp check` |
| code calls `intake(scan)` | a type error at the call, with the same offer when an adapter exists | an error: that call can't run |
| a written union gains `FaxScan`, with no arm | "intake's switch has no arm for FaxScan" | an error, as a missing enum member is |

- writing the type switch is the opt-in: a flow with no type switch on its input never gets the hint. One hint per flow, however many candidates. A `@sample` or private function is never a candidate
- "Not a source" is kept in the code, in a `scope.tsp`, so it travels with the code and teammates and agents aren't asked again: `settings { hints.notSources = [AuditRow]; }`. `hints.sources = false` turns the hint off for a folder and the folders below it (Settings)

**How they are drawn.** The code browser draws a branch as a card. Its condition or subject is its body, and each arm is a row with its own diamond socket, labelled in the card: the enum member, the type, or `then` and `else`. Each arm's stage is a card of its own. The paths rejoin on the socket of the node that reads them; read by two nodes, they meet in a join dot first. A filter is the same card with one more row, `rest`, whose socket is hollow: it leads to the `rest` stage, or ends in a stub when nothing takes the dropped items, so what is dropped still shows. The eye tells "all of these" (one round socket, several edges) from "one of these" (several diamond sockets) without reading. `if` is drawn as a `switch` with two arms, `then` and `else`.

### Sequences

A labelled list of steps, run in order. It makes the code easy to trace: each step can log its start and end, a UI can show which step is loading, and a developer can jump to the source of each step.

```tsp
sequence boot {                                /* run in order, stop at the first error */
    "Read the command line"     => CommandLine.read
    "Open the database"         => Db.open
    "Load the mobile settings"  => MobileSettings.load   comptime if (target == .android)
    "Show the welcome message"  => { welcome(); }
}

try boot.run(log = log);                       /* logs each step's start and end */
let labels = boot.steps;                       /* the labels, for a progress UI or a load state */
```

- a step is a label and a function, or an inline block. Steps are separated by a line break or a comma, as enum members are. Go-to-definition on a step goes to its function
- a step runs for its effects and returns `!void`; `run` stops at the first error, naming the step
- conditions sit inside the table, as they did with `#ifdef`: a step ends with `if (…)` or `comptime if (…)`
- `boot.steps` is plain data, so a UI can show which step is running

### Labels and goto

Named blocks already take a label (`parse: { … }`) for `break` and `continue`. `goto` adds jumps between them, so a function can be written as its steps: a protocol, a retry dance, a pipeline whose stages branch and loop back. Written with loops and flags instead, these are a pain to follow.

```tsp
@trace                                      /* logs each label as it is entered, as a sequence does */
function connect(dev: Device): !Session {
    let tries = 0;                            /* shared by the steps: declared before the first label */

    open: {
        try dev.open();
    }
    handshake: {
        let reply = dev.send(HELLO) catch |e| {
            tries += 1;
            if (tries < 3) goto open;             /* back to an earlier step */
            return e;
        };
        if (reply.needsAuth) goto auth;
        goto ready;                             /* forward, past auth */
    }
    auth: {
        try dev.send(Auth(token));
    }
    ready: {
        log(`connected after ${tries} retries`);
    }
    Session(dev)
}
```

- the labelled blocks run top to bottom, like a sequence; `goto` changes the order
- a `goto` stays inside its function and lands on a labelled block at its own level or an enclosing one, never in the middle of a nested block
- leaving a block by `goto` runs its `defer`s, as `break` does
- variables the steps share are declared before the first label, so a jump never skips an initialisation
- `goto (next);` with `next: labelof connect` picks the step from a value: GCC's computed goto, for interpreters and dispatch tables
- `labels(connect)` lists a function's steps, so `@trace`, a progress UI and the editor's outline read them, as with `sequence`
- in TS it becomes a loop around a `switch` over the step, the usual state-machine shape. Zig's labelled `switch` with `continue :label` is the prior art

## Metaprogramming

Systems built from registries, factories and generic types need what a C# platform developer reaches for, so TSP keeps it: attributes, reflection that keeps the types, registries filled at compile time, and `comptime` to generate the rest. All of it runs when compiling where it can, so a missing plugin or a misspelled member is a compile error, not a runtime surprise.

### Attributes and reflection

```tsp
@attribute record audit(level: AuditLevel = .basic);    /* an attribute of your own: a record */

@table @audit(level = .full)
record Order {
    @key id: OrderId;
    total: Money;
}

let t = reflect<Order>();
let keys = t.fields                                     /* ["id"] */
    |> filter(field => field.has(@key))
    |> map(field => field.name)
    |> list;
let audits = t.attrs(@audit);                           /* [audit(level = .full)]: each use's arguments, typed */
let tracked = t.implements(Audited);                    /* a bool: an interface or a trait */

function price(amount: Money, *, tax: bool = true): !Money { ??? }

let sig = reflect(price);
let names = sig.params |> map(param => param.name) |> list;     /* ["amount", "tax"] */
let returns = sig.returns;                              /* the type !Money, as a value */
type PriceArgs = Parameters<typeof price>;              /* TS's, at the type level */
type Priced = ReturnType<typeof price>;                 /* !Money */
type Submit = typeof Checkout.submit;                   /* (cart: Cart) => !Receipt: a method's type */
```

- `reflect<T>()` describes a type: `name`, `fields` (each with `name`, `type`, `default` and its attributes), `methods`, `attrs(@a)`, `has(@a)`, `implements(I)`; for an enum `cases`, and for a union of literals `values`
- `reflect(f)` describes a function or method value: `params` (each with `name`, `type`, `default`, and whether it is keyword-only or a context parameter) and `returns`. TS's `Parameters<>` and `ReturnType<>` stay for the same facts at the type level
- `typeof price` is a function's type and `typeof Checkout.submit` a method's, as in TS: the instance method's parameters and its return, called on an instance. It is never ambiguous: a static and an instance member can't share a name in one class (a compile error), so `Checkout.submit` names one member
- an attribute is a record marked `@attribute`, so its arguments are typed and `attrs` returns them as records. The built-in ones (`@table`, `@key`, `@register` and the rest) are declared the same way
- `reflect.types(namespace = billing)` lists a namespace's types, for a `comptime for` that generates code over every `@table` record or every `Audited` class
- reflection runs at compile time when its argument is known then (in `comptime`, or on a type written out), and reads the emitted metadata otherwise

### Registries

`@register` puts a class into its base's registry under a key, and `registry<Base>` is the table, built when compiling. Each entry keeps the type it was registered with:

```tsp
@register("db") class DbEngine extends StatsEngine { rowsPerSecond(): u32 => …; }
@register("memory") class MemoryEngine extends StatsEngine { flush() { … } }

let engines = registry<StatsEngine>;

let mem = engines["memory"].T();          /* mem: MemoryEngine, so mem.flush() checks */
type Db = engines["db"].T;                /* the entry's type, as a type: DbEngine */

function engineFor(cfg: Config): !StatsEngine {
    let entry = engines.get(cfg.engine) orelse return Err(`no engine ${cfg.engine}`);
    entry.T()                             /* a key known only at runtime: the base type */
}

/** An example engine: how a new one is written, and the one the tests use. */
@sample @register("fake")
class FakeEngine extends StatsEngine { rowsPerSecond(): u32 => 1000; }
```

- an entry has `key`, `T` (the class as a value, `class<DbEngine>`) and the class's attributes. With a key written in the code, `T` is the registered class itself, in a value or a type. With a key known only at runtime, `engines.get(key)` is optional and its `T` is `class<StatsEngine>`
- `engines.keys` and `for key, entry in engines.items()` list them in load order (Plugins); a duplicate key is a compile error
- `@sample` marks an example implementation. Docs, tests and the editor see it (hover, go to definition, the code browser), and it is checked like any code, so it can't drift from the interface it shows. A production build leaves it out: registries don't list it, and production code that names it is a compile error

### Plugins

A registry can fill itself from a folder: each file is a plugin, named by its file.

```tsp
/* src/checks/index.tsp */
@discover("plugins/*.tsp")
let checks = registry<Check>;

/* src/checks/plugins/stock.tsp: registered as "stock", its file's name */
class StockCheck implements Check { run(o: Order): Verdict => …; }

/* src/checks/plugins/address.tsp */
@order(-10)                                /* before the rest */
class AddressCheck implements Check { run(o: Order): Verdict => …; }

/* src/checks/plugins/fraud.tsp */
@register("fraud", after = ["stock"])
class FraudCheck implements Check { run(o: Order): Verdict => …; }
```

- `@discover(glob)` on a registry loads every file the glob matches, relative to the file it is in, when compiling. Each class in it that extends or implements the registry's type is registered under its `@register` key or, with none, its file's name
- a matching file with no such class, or with two and no keys, is a compile error
- the load order is `@order(n)`, lowest first (0 when absent), then the key. `after = [...]` moves an entry after the ones it names. A cycle, or an `after` naming no entry, is a compile error
- discovery is still compile time: `checks.keys` is known, and a missing plugin fails the build, not a request

### comptime

`comptime` runs code in the compiler: `comptime if` picks code, as `#ifdef` did; `comptime for` generates it; `comptime import` reads a schema file into types. A `comptime function` that returns `type` builds a type, as Zig's `@Type` does, member names included:

```tsp
/** T's fields with a prefix and made optional: the old values beside the new in an audit row. */
comptime function prefixed<T>(prefix: str): type {
    reflect<T>().fields
        |> map(field => Field(`${prefix}${field.name}`, Type.optional(field.type)))
        |> Type.record
}

type OrderBefore = prefixed<Order>("old_");       /* record { old_id: ?OrderId; old_total: ?Money; } */

record OrderChange(id: uuid, before: OrderBefore);
let was = change.before.old_total;               /* a computed name, checked like a written one */
```

- `Type.record(fields)`, `Type.enum(members)`, `Type.optional(t)` and `Field(name, type, default = …, attrs = […])` build types. The result is checked like a type written out, and hover shows its members
- a computed member name is known when compiling, so code uses it by name and the editor follows it
- `comptime` parameters (`LitMesh<FOG = true>`) make variants (Shaders)

#### Generated declarations

A `comptime for` at the top level can generate whole declarations: classes, functions, records. `@name` gives each its name, and `_` stands for it in the template:

```tsp
comptime for T in [Track, Album] {
    @name(`${T.name}Resolver`)
    class _ {
        find(id: Ref<T>): !T => try T.load(id);
        list(page: Page): !list[T] => try T.query(page);
    }
}

let tracks = TrackResolver();                   /* a real name: checked, completed, navigable */
let album = try AlbumResolver().find(id);
```

- `@name(expr)` is a `comptime` string, so the names are known when compiling, and code uses them as if they were written out
- the tools treat a generated name as real: hover on `TrackResolver` shows the expansion with `T` filled in, go to definition lands on the template inside the `comptime for`, and find references lists the uses of every expansion's members
- two expansions that make the same name are a compile error naming both
- `_` as a declaration's name is only allowed under `@name`

### Wrapping

A function names its wrappers above it, as Python's decorators do. A wrapper is a plain function: it takes the original and returns a function of the same type.

```tsp
/** Fetches one thumbnail: timed, and tried up to three times. */
@wrap(timed)
@wrap(retry(times = 3))
function fetchThumbnail(url: Url): !Image { ??? }

/** Logs how long each call took. */
function timed<F extends callable>(original: F): F => (*args) => {
    let start = now();
    let result = original(*args);
    log(`took ${now() - start}`);
    result
};

/** Calls again on an error, up to `times` tries in all. */
function retry(times: u8): <F extends callable>(original: F) => F { ??? }
```

- `@wrap(w)` on a function or method applies the wrapper `w`, which has the type `<F extends callable>(original: F) => F`. `callable` is the constraint for any function type, so `F` can be called (`original(*args)`) and the wrapper fits any function. The checker holds it to that, so a wrapped function keeps its signature and its calls are checked against it
- wrappers apply in the order written, and the first is the outermost: a call to `fetchThumbnail` goes through `timed`, then `retry`, then the function, as Python's stacked decorators do. Here `timed` times all three tries. On one line, `@wrap(timed) @wrap(retry(times = 3)) function fetchThumbnail(…)` means the same
- a wrapper with settings is a function that returns one: `retry(times = 3)` runs once, where the function is defined, and its result does the wrapping
- `(*args) => … original(*args)` passes a call on unchanged, so the lambda has `F`'s type
- a wrapper that never calls `original` replaces the function
- it is applied when compiling. Hover on `fetchThumbnail` shows its `@wrap` lines with the rest of its signature, and go to definition on `timed` in `@wrap(timed)` opens the wrapper

#### Code you don't own

Wrapping another module's method, and keeping the original callable, is a common need. When the method is a library's, a framework's or another area's, there is no declaration of yours to put `@wrap` on, so `@around` names the target from the wrapper's side, an around advice checked like any function:

```tsp
/** Every checkout is logged, whoever calls it. Checkout is the payment library's class. */
@around(Checkout.submit)
function audit(original: typeof Checkout.submit, self: Checkout, cart: Cart): !Receipt {
    log(`submit ${self.id}: ${len(cart.items)} items`);
    let receipt = try original(cart);              /* the method as it was */
    log(`receipt ${receipt.id}`);
    receipt
}
```

- `@around` is only for code you don't own. For your own function or method, put `@wrap` on it: the declaration then says what wraps it, where a reader looks
- `@around(T.m)` wraps method `m` of `T` for every call, wherever it is made. `@around(price)` wraps a function
- the wrapper takes `original`, then `self` for a method, then the method's own parameters, and returns what the method returns. The checker holds it to that signature
- `original` has the method's type, `typeof Checkout.submit`, bound to `self`: `original(cart)` runs it, or the next wrapper in. A wrapper that never calls it replaces the method
- several wrappers on one method nest by `@order(n)`, lowest outermost
- it is woven when compiling. Hover on the target, at its declaration or at a call, shows `wrapped by: audit (payments/audit.tsp:12)`, a line per wrapper, and go to definition on the target in `@around(…)` opens it

### Exports

`comptime import` turns another layer's schema into TSP types. `@export` goes the other way: a record or enum written once in TSP becomes another layer's schema.

```tsp
@export(.graphql)
@export(.jsonSchema, to = "schemas/order-view.json")
record OrderView(id: OrderId, total: Money, step: Step);

@export(.graphql)
enum Step: int { Placed = 1, Paid = 2, Shipped = 3 }
```

- the formats: `.graphql` (a type or enum), `.jsonSchema`, `.openapi` (a component), `.protobuf` (a message or enum) and `.typescript` (declarations)
- `to =` names the file. Without it the build writes under `generated/<format>/`, by namespace
- a type a field uses goes with it, or maps to the format's own scalar (`str` to `String`, `date` to an ISO string). One that maps to neither is a compile error
- the export is rebuilt with the code, so the schema never drifts from the type

## Concurrency

### Threads

C and C++ let you run a function on a thread (`std::thread`, `std::async`, OpenMP's parallel `for`) without building any machinery around it. TSP keeps that, and makes it look different from `async` on purpose: `async` waits on the same thread; `spawn` runs on another one.

```tsp
let a = spawn score(batch1);         /* runs on another thread now: a Task<Score> */
let b = spawn score(batch2);
let total = (await a) + (await b);

parallel for row in rows {             /* OpenMP's parallel for: the iterations are split across threads */
    row.label = classify(row);             /* each iteration changes only its own item */
}

shared const seen: Mutex<set[Id]> = Mutex(set());
const rules = loadRules();            /* const, made fresh: safe to share */
spawn function track(id: Id) {
    let s = await seen.lock();         /* awaiting a mutex, as with any await */
    s.add(id);                         /* the lock is released when the scope ends, like defer */
}
```

- a spawned function reads the same memory as its caller, with one rule the checker enforces where a value is shared with `spawn` (or `parallel`), not on every function: what it touches is either immutable (a `const` value made fresh, a record, a copyable value, which is copied in) or declared `shared` (`Mutex<T>`, `RwLock<T>`, `Atomic<T>`, `Channel<T>`). Rust's rule, reduced to one keyword. That rule is what lets threads "just work": a data race is a type error, not a bug found later
- a `parallel for` body may also change the item its iteration was given, and nothing else that isn't `shared`: the same rule a compute shader follows
- `await m.lock()` gives a guard; the guard unlocks when its scope ends
- `Channel<T>` for Go-style passing of values between threads

On JS this runs on worker threads: `shared` values live in shared memory (`SharedArrayBuffer` and `Atomics`), and immutable ones are copied in once. A native runtime later would run real threads with no copy. That gap is the reason `shared` is explicit.

### Shaders

A shader is written in TSP, not in HLSL or WGSL. The language already has what one needs: sized numbers, vectors with `@` for matrix products, operator overloading, attributes, structs, `comptime` for variants, and `Atomic<T>` from Threads. A shader adds three things: vector and matrix types with swizzles, a `@shader module` whose code is checked against what a GPU can run, and attributes for the bindings and stage inputs and outputs.

```tsp
struct Camera { viewProj: mat4; eye: vec3; }
struct Light { dir: vec3; color: vec3; }

@shader module LitMesh<comptime FOG: bool> {
    @group(0) @binding(0) uniform camera: Camera;
    @group(0) @binding(1) uniform light: Light;
    @group(1) @binding(0) texture albedo: texture2d<f32>;
    @group(1) @binding(1) sampler smooth: sampler;

    let FOG_COLOR = vec3(0.6, 0.7, 0.8);

    struct VertexIn {
        @location(0) pos: vec3;
        @location(1) normal: vec3;
        @location(2) uv: vec2;
    }

    struct Varyings {                          /* vertex out, fragment in */
        @builtin(position) clip: vec4;
        world: vec3;                             /* locations numbered in order when not given */
        normal: vec3;
        uv: vec2;
    }

    @vertex
    function vs(v: VertexIn): Varyings {
        let world = vec4(v.pos, 1.0);
        Varyings(
            clip = camera.viewProj @ world,        /* @ is the matrix product, * is per component */
            world = world.xyz,                     /* swizzles */
            normal = normalize(v.normal),
            uv = v.uv,
        )
    }

    @fragment
    function fs(f: Varyings): @location(0) vec4 {
        let base = albedo.sample(smooth, f.uv).rgb;
        let lambert = max(dot(f.normal, -light.dir), 0.0);
        let color = base * light.color * lambert + base * 0.05;     /* a little ambient */
        let shaded = comptime if (FOG) {
            distance(f.world, camera.eye)
                |> smoothstep(10.0, 60.0, _)
                |> mix(color, FOG_COLOR, _)
        } else { color };
        vec4(shaded, 1.0)
    }
}

@shader module Histogram {
    const REC709 = (54, 183, 19);                            /* Rec. 709 weights, out of 256 */

    @binding(0) storage pixels: list[Rgba];                  /* read-only; a packed u32 each (Structs and bit packing) */
    @binding(1) storage mut bins: list[Atomic<u32>];         /* written by every thread, so atomic */

    @compute @workgroup(64)
    function count(@builtin(global_id) id: vec3<u32>) {
        if (id.x >= len(pixels)) return;
        let luma = (pixels[id.x].rgb @ REC709) >> 8;         /* a dot product of tuples (Per-component math) */
        bins[luma].add(1);
    }
}
```

- `vec2`…`vec4` and `mat2`…`mat4` are `f32` by default; `vec3<u32>`, `vec4<f16>` for others. They are the same family as the embedding `vector<f32, 1536>`: one vector type, with short names for the small ones. Swizzles (`.xyz`, `.rgb`, `.zyx`) read and write, and `*` is per component: the prelude declares them `@swizzle("xyzw") @componentwise` (Field groups and presets)
- inside a `@shader module` the checker allows only what a GPU runs: sized numbers, vectors, matrices, fixed-size arrays, records, loops, `comptime`. No `int`, `str`, `dict`, closures, recursion or allocation. Breaking the rule is a compile error that names the line
- the Threads rule holds on the GPU too: a compute shader's threads may only write their own element or an `Atomic`
- `comptime` parameters (`LitMesh<FOG = true>`) make the variants that `#ifdef` makes in HLSL
- `reflect<LitMesh>().bindings` lists the groups, bindings and their types, so the host code builds the pipeline layout from it instead of repeating it
- the compiler emits WGSL for WebGPU. A shader is also plain TSP, so a unit test can call `LitMesh.fs(…)` on the CPU and check the colour it returns

#### Compute shaders, and the side that runs them

The same module form covers compute work. Unity's compute shaders (HLSL `.compute` files run from C#) map one to one:

| Unity (HLSL + C#) | TSP |
|---|---|
| `#pragma kernel Horizontal` | `@compute function horizontal` |
| `[numthreads(64, 1, 1)]` | `@workgroup(64, 1)` |
| `StructuredBuffer<T>` / `RWStructuredBuffer<T>` | `storage list[T]` / `storage mut list[T]` |
| `RWTexture2D<float4>` | `storage texture2d<vec4> write` |
| `groupshared float4 row[72]` | `workgroup let row: [vec4; 72]` |
| `GroupMemoryBarrierWithGroupSync()` | `barrier()` |
| `shader.SetTexture(k, "src", t); shader.Dispatch(k, x, y, 1)` | `blur.horizontal.dispatch({src: t, dst: out}, groups = (x, y, 1))`, checked |

```tsp
@shader module Blur<comptime RADIUS: u32 = 4> {
    @binding(0) texture src: texture2d<f32>;
    @binding(1) storage dst: texture2d<vec4> write;

    workgroup let row: [vec4; 64 + 2 * RADIUS];        /* shared by the 64 threads of a group */

    @compute @workgroup(64, 1)
    function horizontal(@builtin(global_id) g: vec3<u32>, @builtin(local_id) l: vec3<u32>) {
        let size = vec2<i32>(src.size());
        let x = i32(g.x) - i32(RADIUS);                  /* u32 into i32 can lose, so it's written out */
        row[l.x] = vec2(clamp(x, 0, size.x - 1), i32(g.y)) |> src.load;
        if (l.x < 2 * RADIUS) {
            row[l.x + 64] = vec2(min(x + 64, size.x - 1), i32(g.y)) |> src.load;
        }
        barrier();                                        /* every thread has loaded its pixel */

        let sum = vec4(0.0);
        for i in 0..=2 * RADIUS { sum += row[l.x + i]; }
        if (i32(g.x) < size.x) dst.store(g.xy, sum / f32(2 * RADIUS + 1));
    }
}

/* the side that runs it */
let blur = Blur<RADIUS = 6>.compile(gpu);
blur.horizontal.dispatch(
    {src: photo, dst: out},
    groups = (ceil_div(width, 64), height, 1),
);
```

- `dispatch` takes a record whose type the compiler builds from the module's bindings. A misspelled or missing binding is a compile error, where Unity's `SetTexture(kernel, "src", …)` fails at runtime
- `[T; N]` is the only array a shader can declare
- the checker knows `barrier()` must be reached by every thread of a group, so a `return` before it is an error. That's why the last line guards the store instead of returning early

## Stores

### Tables

A table is a record with `@table`. Its key, relations and indexes are attributes on its fields, so the type is the schema: one declaration, and the columns, the parse and the queries all come from it.

```tsp
@table record Invoice {
    @key shop: ShopId;                /* three @key fields: one composite primary key */
    @key customer: CustomerId;
    @key period: Month;
    number: str;
    issued: date;
    order: Ref<Order>;                /* belongs to: stored as order_id */
    lines: many Line.invoice;         /* has many: the other side of Line.invoice */
}

@unique(Invoice.shop, Invoice.number)              /* a second key: unique, not primary */
@index(Invoice.customer, Invoice.issued)

@table record Line {
    @key invoice: Ref<Invoice>;       /* a key made of a relation: its three columns */
    @key n: u32;
    amount: decimal(12, 2);
}

let inv = try Invoices[shop, customer, month];     /* comma lookup by the key */
let byNumber = Invoices.by(shop, number);          /* lookup by the unique key: ?Invoice */
let key = Invoice.Key;                             /* the type (ShopId, CustomerId, Month) */
```

- a store's rows are reached through a value named for the record in the plural: `Invoices` for `Invoice`, `OrderEvents` for `OrderEvent`. Where adding an `s` reads wrong, the attribute names it: `@table(rows = People)`
- several `@key` fields make one composite primary key, in the order written. `T.Key` is its tuple type, and `Rows[a, b, c]` looks a row up by it, the comma lookup used everywhere else
- `Ref<T>` to a table with a composite key stores every key column (`invoice_shop`, `invoice_customer`, `invoice_period`), and a key can include a `Ref`
- `@unique(…)` adds a second key, which gets a typed lookup (`by`). `@index(…)` adds an index with no uniqueness
- relations are typed both ways: `Ref<T>` (belongs to), `many T.field` (has many, the other side of a `Ref`), `many T via Join` (many to many). `invoice.lines` reads as a query
- a field of a data-carrying enum is one `jsonb` column, stored under its tag (Enums, Stored as JSON)
- migrations: later

#### Other stores

`@table` is one store among several. A record names where it lives, and the attributes for that store's ideas sit on its fields. One record can live in several stores at once, the usual shape of a database row with a search index beside it:

```tsp
@table                                      /* Postgres: the source of truth */
@search(.meilisearch, index = "orders")     /* and a search index built from it */
record Order {
    @key id: OrderId;
    @searchable customerName: str;
    @filterable @sortable status: OrderStatus;
    @filterable shippedOn: ?date;
    @vector(dims = 1536) summary: vector<f32, 1536>;
}

@document(.mongodb, collection = "carts")
record Cart {
    @key id: uuid;                            /* _id */
    items: dict[str, json];                   /* nested documents are records, dicts or lists */
    @embedded owner: Contact;
}

@wide(.cassandra, table = "events_by_order")
record OrderEvent {
    @partition order: OrderId;                /* which node holds the row */
    @cluster(order = .desc) at: instant;      /* order within the partition */
    @cluster seq: u32;
    kind: EventKind;
    data: json;
}
```

| Attribute | Store kinds | Means |
|---|---|---|
| `@table` | Postgres, MySQL, SQLite | a SQL table: `@key`, `Ref`, `many`, `@unique`, `@index` |
| `@search(engine)` | Elasticsearch, OpenSearch, Meilisearch, Typesense | a search index: `@searchable`, `@filterable`, `@sortable`, `@analyzer("…")`, `@vector` |
| `@document(engine)` | MongoDB, DynamoDB, Firestore | a collection of documents: `@key`, `@embedded`, `@index` |
| `@wide(engine)` | Cassandra, ScyllaDB, Bigtable | a wide-column table: `@partition`, `@cluster(order)` |
| `@cache(engine)` | Redis, Valkey | a keyed value with `@ttl(duration)` |

- the engine names the store, and an attribute it can't honour is a compile error (`@cluster` on a `@table`)
- the record stays one type, so a query in any store returns `Order` and the editor follows its fields wherever they're stored
- queries are typed per store: `Orders.search("acme", filter = order => order.status == .Shipped)` on a search index, `OrderEvents[order]` over a partition ordered by its clustering keys

## Other languages and templates

### Other languages

Some ideas read better in another language: a NumPy calculation, a Rust bit trick, a SQL window query, a Haskell fold. TSP switches language the way PHP does: `<?python` enters Python, `?>` comes back. A body, a statement or a single expression can be in another language, and the TSP around it gives the types at the boundary:

```tsp
function score(rows: list[Row]): float <?python
    import numpy as np
    amounts = np.array([r.amount for r in rows])
    return float(np.percentile(amounts, 90))
?>

function crc(data: bytes): u32 <?rust crc32fast::hash(data) ?>

let p90: float = <?python np.percentile(amounts, 90) ?>;      /* an expression: its type is declared on the TSP side */
```

- what is inside the tags is that language's own code, not a string: no escaping, and the editor highlights it as that language. Its comments and syntax are its own (`#` in Python). TSP names in scope (`rows`, `amounts`) are visible inside under the same names
- the TSP side states the types: a function's signature, or the declared type of the variable an expression lands in. The values that cross are the plain ones: numbers, strings, lists, dicts, records as objects
- code that itself contains `?>` uses a longer pair, `<??python … ??>`, the way a longer code fence holds a shorter one
- tagged templates (`` sql`…` ``) stay for SQL and CSS used as values; `<?lang ?>` is for code that runs

What a `<?lang ?>` block means grows with the stages:

1. **Spec.** The reader understands it: a person, or an agent building from the sketch. Only the TSP side is checked
2. **Run by its own toolchain**, where one is easy to call: Python in a subprocess or Pyodide, Rust compiled to WebAssembly, SQL sent to the database
3. **Translated by an LLM.** A model translates the block into TSP, using the types at its boundary and the code around it. The translation is checked against those types, kept beside the source and pinned in a lock file keyed by a hash of the block, so a build doesn't change unless the block does. A changed block is translated again and the diff shown

### Template files

A template is a file of text with TSP inside, the other way round from a `.tsp` file. Its file type is `.tspx`, which is for templates first, with the output's type before it, as ERB and Blade do: `reminder.md.tspx`, `page.html.tspx`, `prompt.txt.tspx`, `model.py.tspx`. The inner extension says what the text is, so the editor highlights it as that language and the output is escaped for it. Text is the default. `${ }` prints a value, as in a JS template literal, and `<? ?>` holds plain TSP code, the same tags that hold other languages inside TSP. There is no template mini-language: the logic is TSP, and its braces can span text, as PHP's do. `<? ?>` rather than `{{ }}`, because `{{` is common in the text templates generate (Jinja, Handlebars, Vue, JSX):

```
<? params customer: Customer, waiting: list[Item] ?>
Dear ${customer.name},

<? if (waiting) { ?>
Still on their way:
<? for item in waiting { ?>
- ${item.name}, due ${item.due |> format("d MMM")}
<? } ?>
<? } else { ?>
Everything you ordered has shipped.
<? } ?>
```

- `${expr}` prints a value, escaped for the file's language (HTML in `.html.tspx`); `${raw(expr)}` doesn't escape. Any TSP expression works inside, pipes included
- `<? … ?>` is TSP unless it names another language: `<?python … ?>` runs Python, as it would in a `.tsp` file. TSP is the default in both kinds of file
- `<? … ?>` is any TSP: a statement, a `let`, the opening or closing of a block
- `<? params … ?>` on the first line declares the inputs. The file compiles to a typed function, `reminder(customer, waiting): str`, imported like any other: a missing or misspelled value is a compile error

JSX works in a template wherever TSP does, in `${ }` and in `<? ?>`. `${ }` prints a JSX value, or a list of them, rendered into the output and escaped for it (HTML for `.html.tspx`, `.svg.tspx` and `.xml.tspx`). Inside a `<? ?>` block, a JSX element used as a statement is printed where it runs. An attribute whose value is `None` is left out, so `class={if (p.isFriend) { "friend" }}` writes the attribute for a friend only. Two house forms, picked by taste:

```
<? /* pipe style: the list is a value, each player mapped to an <li> */ ?>
<ol class="board">
    ${top |> map(player =>
        <li class={if (player.isFriend) { "friend" }}>
            <span>{player.name}</span> <b>{player.score}</b>
        </li>
    )}
</ol>

<? /* loop style: a for loop whose body is the markup, printed as it runs */ ?>
<ol class="board">
    <? for player in top {
        <li class={if (player.isFriend) { "friend" }}>
            <span>{player.name}</span> <b>{player.score}</b>
        </li>
    } ?>
</ol>
```

- switching back to text inside a loop (`<? for player in top { ?> … <? } ?>`) stays valid, but markup inside a loop or a condition is written as JSX, in either style: the house form. Text with values in it stays text with `${ }`
- layout: no line break right after `${` or `<?`. The expression starts on the same line, its own line breaks come inside it, and its closing brackets close together (`)}`, `} ?>`). The markup is indented as markup is, one level per nested element, and the TSP inside follows the indentation of the markup it sits in
- the JSX is checked as JSX is in a `.tsp` file: a misspelt attribute or an unclosed tag is a compile error, where text mode would print it

#### Template names

A template's function is named after its file, in camelCase by default: the name before the extensions, its dashes and underscores joined. `.snakeCase` splits the name at dashes, underscores and case changes, and joins the parts with `_`.

```
<? template lateNotice(tenant: Tenant, daysLate: u16) ?>
Dear ${tenant.name}, your payment is ${daysLate} days late.
```

```tsp
/* scope.tsp */
settings { templates.naming = .snakeCase; }      /* invoice-email.md.tspx is invoice_email(…) */
```

| File | `.camelCase` (the default) | `.snakeCase` | `.asIs` |
|---|---|---|---|
| `invoice-email.md.tspx` | `invoiceEmail` | `invoice_email` | a compile error: `invoice-email` isn't a name |
| `weekly_report.md.tspx` | `weeklyReport` | `weekly_report` | `weekly_report` |
| `photoGrid.md.tspx` | `photoGrid` | `photo_grid` | `photoGrid` |

- `settings { templates.naming = .camelCase | .snakeCase | .asIs; }` in a `scope.tsp` changes the rule for the folders it covers (Settings)
- `<? template name(params) ?>` on the first line names the function and declares its inputs at once, in place of `<? params … ?>`. It wins over the setting
- with `.asIs`, a file name that isn't a valid name is a compile error that asks for a `template` line
- a template adds no namespace level of its own, even with `namespaces.fileLevel` (Settings): its function sits in its folder's namespace, and is called like any function there. `src/billing/mail/invoice-email.md.tspx` is `invoiceEmail(…)` from `billing.mail`, and `..mail.invoiceEmail(…)` from `billing.invoices`
- a literal `${` or `<?` in the text is written `\${` or `\<?`
- JSX components go in plain `.tsp` files, as in `.tsx`. Markup that is a UI goes there; text that is generated goes in a template

#### Whitespace

By default a tag leaves no trace: it removes the indentation before it on its line and the newline right after it, so a tag on a line of its own produces nothing (Jinja's `trim_blocks` and `lstrip_blocks`, on by default). Spaces in the middle of a line of text stay, and `${ }` removes nothing. A mark inside the tag changes that, on the side it sits:

| Mark | Before the tag | After the tag |
|---|---|---|
| none | its indentation removed | its newline removed |
| `+` (`<?+ … ?>`, `<? … +?>`) | kept as written | kept as written |
| `-` (`<?- … ?>`, `<? … -?>`) | every space and newline removed, back to the text | every space and newline removed, up to the text |

```
<? for item in waiting { ?>
- ${item.name}
<? } ?>
```
prints one line per item and no blank lines. `<? } +?>` would keep the newline after the loop's end, and `<?- } ?>` joins it onto the line before.

One pair of tags for both directions: `<?lang ?>` switches language inside TSP code, and `<? ?>` switches from text to TSP in a template.

## Modules and tooling

### Names and namespaces

A folder is a namespace, as in C#: `src/billing/invoices/send.tsp` is in `billing.invoices`. One rule finds every name, whether it names a namespace, a type, a function or a value:

| Written | Means |
|---|---|
| `a`, `a.b` | looks around: `a` is found like any name, and `.b` is read from it. Locality first: walking up level by level (the block, the function, the type, this namespace, each parent up to the root), at each level a declaration comes first, then a namespace; the nearer level always wins. A child namespace sees its parents' declarations, as in C# |
| `.X`, `.X.Y` | namespace territory, relative to this namespace |
| `..X` | relative to the parent namespace |
| `...X` | relative to the namespace two up |
| `global.A.B` | absolute, from the root, as C#'s `global::` |

```tsp
/* src/billing/invoices/send.tsp: namespace billing.invoices */
let m = Money(500);                     /* billing.invoices.Money, else billing.Money, else Money at the root */
let r = .Retry.policy();                /* billing.invoices.Retry.policy */
let t = ..Ledger.post(entry);           /* billing.Ledger.post */
let a = ...Audit.log(entry);            /* Audit.log in the root namespace: two up from billing.invoices */
let o = shop.models.Order.find(id);     /* shop found by looking around: billing.invoices.shop, billing.shop, then shop */
let g = global.shop.models.Order;       /* absolute: shop.models.Order from the root, whatever is in scope */

function total(shop: Shop): Money {
    shop.orders.total()                  /* the parameter shop: a name in scope always beats a namespace */
}
```

- a name in scope (a variable, a parameter, a type) always beats a namespace of the same name: at one level the declaration comes before the namespace, and a nearer level beats a farther one whatever it holds. To reach the namespace past it, write the path: `global.shop.models`, or `.shop` / `..shop` from where it sits
- `global` always means the root: it can't name a variable, a parameter or a field (a compile error), so `global.` is never shadowed
- `.X` where an enum is expected (a typed `let`, a parameter, a field, a comparison, a `switch` on an enum, a list element, a `?E`) is that enum's member, and `.A.B` a member of a nested group. Where nothing is expected, `.X` is the namespace path. Enum shorthand applies only where an enum is expected, so there is no ambiguity to settle (Enums)
- `..` with a left operand is a range (`0..n`); at the start of a name it is the parent namespace. `...` at the start of a name is the namespace two up, and never a spread: TSP spreads with `*`, as Python does (`f(*args)`, `[*seen, *more]`)
- overloads may span the files of one namespace: a call takes them all, the best fit wins, and a tie is an ambiguity warning. Hover on the call lists the candidates (Overloads)

A file can change its namespace on its first line, and a block can nest one:

```tsp
namespace .Retry;                       /* this file: billing.invoices.Retry */
namespace global.shop.models;           /* or absolute: this file is in shop.models */

namespace .Http {                       /* a nested block: billing.invoices.Http */
    function send(req: Request): !Response { ??? }
}
```

- namespaces follow folders unless a file says otherwise. With `settings { namespaces.fileLevel = true; }`, each `.tsp` file adds a level of its own: `send.tsp` is `billing.invoices.send`. A template never does (Template names)
- `namespace .X;` is always relative to the folder's namespace, with `fileLevel` or without: `namespace .Retry;` in `send.tsp` is `billing.invoices.Retry`, not `billing.invoices.send.Retry`. `namespace global.A.B;` is absolute. A namespace line names a place rather than looking for one, so a bare `namespace A.B;` is a compile error that asks for `.A.B` or `global.A.B`
- `namespace .X;` must be the file's first declaration. `namespace .X { … }` may appear anywhere a declaration can, relative to the namespace around it

#### Aliases and imports

An alias is scoped. It isn't global, and it isn't repeated in every file. It is declared once in a folder's `scope.tsp`, and applies to the files in that folder and every folder below it:

```tsp
/* src/billing/scope.tsp: everything under billing/ sees these */
alias Order = global.shop.models.Order;        /* another domain, named once */
alias Money = global.shared.money.Money;
alias Rows<T> = list[Row<T>];                  /* aliases can be generic */
import { log } from global.shared.log;
```

- `src/billing/invoices/send.tsp` can use `Order` with no import. `src/shop/` doesn't see billing's aliases
- the root folder's `scope.tsp` is the project-wide case: C#'s `global using`
- a name is looked for level by level, nearest first: at each namespace, its own declarations, then the aliases of its folder's `scope.tsp`, then the parent. So a namespace's own declaration beats an alias from a `scope.tsp` above it: `billing.invoices.Money`, declared in `billing/invoices/`, wins over `alias Money` in `billing/scope.tsp`. And a folder's alias beats a declaration in an outer namespace, being nearer: `alias Money` in `billing/invoices/scope.tsp` wins over `billing.Money`. A declaration and an alias of one name at the same level are a compile error
- a nearer scope may define the same alias, and the nearer one wins. The editor shows which `scope.tsp` a name came from, so that is never a mystery
- aliases belong to their folder. A file sees the aliases of the `scope.tsp` files above it on disk, even when it moves itself to another namespace (`namespace .Retry;`, `namespace global.shop.models;`), and a file elsewhere that declares itself into `billing` doesn't get billing's aliases
- a file can still import or alias for itself, and that wins over every scope

#### Settings

Settings live in a `settings { … }` block in a `scope.tsp`. The root's apply to the project; a folder's own override them for that folder and the ones below:

```tsp
/* src/scope.tsp */
settings {
    namespaces.fileLevel = false;
    templates.naming = .camelCase;
}

/* src/mail/scope.tsp: mail's templates keep their file names */
settings { templates.naming = .asIs; }
```

- a setting is a dotted name and a value the compiler knows. An unknown name or a value of the wrong type is a compile error
- a `settings` block anywhere but a `scope.tsp` is a compile error
- hover on a setting shows the value in force and which `scope.tsp` set it

### Program entry

`@main` marks the function a program starts at, as `@fragment` marks a shader's stage. Its parameters are the command line and its return is the exit status, so nothing parses `argv` by hand. It is sugar over a library, `std.cli` (The command line, below): the parameters are read exactly as `std.cli.parse` reads a record of them.

```tsp
/**
 * Draws a death heatmap over a map image.
 * @param events the event log, one JSON object a line
 * @param bounds MIN_X MIN_Y MAX_X MAX_Y: the world area the image covers
 */
@main
function run(events: str, mapName: str, mapImage: str, *, bounds: (f32, f32, f32, f32), out: str = "heatmap.png"): !str {
    context let gpu = Gpu.standalone();
    deathHeatmap(
        events,
        GameMap(mapName, try Texture.load(mapImage), bounds),
        out,
    )
}
```

```
usage: heatmap EVENTS MAP_NAME MAP_IMAGE --bounds MIN_X MIN_Y MAX_X MAX_Y [--out OUT]
```

- one `@main` per program; two is a compile error. A library has none
- it is where `context let …` creates what the program's flows and functions take as `context` parameters (Context parameters). Nothing calls `@main`, so it takes none itself
- the return is the exit status. Under `!T`, an error prints its message and exits 1. A success returns its value: a `uint` is the exit code (above 255 is an error), `void` exits 0, anything else is printed (`str(x)`) and exits 0
- it may be `async`: the program waits for it
- it is a plain function too: a test calls `run("deaths.jsonl", "dust", "dust.png", bounds = (0, 0, 4096, 4096))`
- the code browser shows the command line a `@main` implies on hover (Views), and go to definition on `@main` lands in `std.cli`

`@main` is a preset in `std.cli` (`@attribute comptime function main`, Field groups and presets). Written out, the program above is:

```tsp
/* run's parameters as a record, their doc comments with them */
record RunArgs(events: str, mapName: str, mapImage: str, *, bounds: (f32, f32, f32, f32), out: str = "heatmap.png");

function start(argv: list[str]): uint {
    let args = std.cli.parse<RunArgs>(argv) catch |e| return std.cli.fail(e);    /* prints the usage and the reason: 2 */
    run(**args) |> std.cli.status                                               /* the return as the exit status */
}
```

#### The command line

`std.cli.parse<T>(argv): !T` builds a typed value from the command line, from `T`'s declaration alone, as Rust's clap derives a parser from a struct. A record's fields are its arguments and options, an enum with data is its subcommands, and the doc comments are its `--help`:

```tsp
/** Game analytics tools. */
@main
function run(cmd: Command): !uint {
    switch cmd {
        Command.Heatmap(let a) => heatmap(a),
        Command.Maps(let verbose) => listMaps(verbose),
    }
}

enum Command {
    /** Draws a death heatmap over a map image. */
    Heatmap(events: str, mapName: str, @short("o") out: str = "heatmap.png"),
    /** Lists the known maps. */
    Maps(@flag verbose: bool = false),
}
```

```
usage: analytics {heatmap,maps} ...
usage: analytics heatmap EVENTS MAP_NAME [-o OUT]
usage: analytics maps [--verbose]
```

- fields are read in order. One with no default is positional; one with a default is an option, `--kebab-case value`; one after `*` (Named arguments) is an option even with no default, and then a required one
- a value is read by its type: numbers and `str` as written, a plain enum's members as its choices, a `?T` may be left out, a `list[T]` takes any number, and a tuple one value per element (`--bounds MIN_X MIN_Y MAX_X MAX_Y`, named by the capitals that open its doc)
- a `bool` with a default is a flag: `--verbose` when it defaults to `false`, `--no-color` when it defaults to `true`
- an enum whose members carry data is a set of subcommands. Each member is one, named in kebab case (`heatmap`); its data is read the same way, and its doc comment is its help. A field of that type takes the subcommand and everything after it
- doc comments are the help: the type's or the function's for the command, each field's or `@param` for its line. `-h` and `--help` print `std.cli.help<T>()`, and exit 0
- a command line that doesn't read is a `std.cli.CliError` carrying the reason and the usage; `@main` prints both and exits 2

Attributes on a field or a parameter say what its type can't:

| Attribute | Means |
|---|---|
| `@short("o")` | a one-letter name as well: `-o` for `--out` |
| `@env("HEATMAP_OUT")` | read from the environment when the command line doesn't give it, before the default |
| `@flag` | a `bool` given by its name alone (`--verbose`), `false` until given. A `bool` with a default is one already: the attribute says it where a reader should see it |
| `@positional` | given by position though it has a default: an optional positional, after the required ones |
| `@choices("png", "webp")` | the values a `str` takes, only where an enum doesn't already say them |

### Reserved words

Only these words are reserved:

`if` `else` `for` `while` `switch` `return` `break` `continue` `goto` `yield` `defer` `errdefer` `true` `false` `None`

Every other keyword is contextual: it is a keyword where the grammar expects one, and a name where a name fits.

```tsp
record Tag(type: str, class: str, from: date);      /* fields named type, class and from */
let record = Tag("promo", "sale", 2026-12-11);
let after = record.from;
<div class="row">{record.class}</div>
```

- a word is read as a keyword only where one can start: `record Tag(…)` declares, `let record = …` names. Where both readings fit, the keyword wins
- after a dot, any word is a member's name, a reserved one included: `TaxTable.for(region)`, `step.if`. A member declared in a class, record or enum body may take a reserved word as its name too (`static for(region: Region): TaxTable`), since a body of members holds no statements
- `global` isn't reserved, and still can't name a variable, a parameter or a field: `global.` always means the root (Names and namespaces)
- the tools colour by the reading the parser took, so a field named `type` looks like a field
- in TS, a name TS reserves is renamed when emitted

### Views

Every construct can be shown in other forms: a pipe as nested calls, a `flow` as a list of steps, a `@packed struct` as its bits. The views are defined by the language, not by one editor, so every tool shows the same ones. They are display only: a view never changes the code.

| Construct | Its views |
|---|---|
| a pipe | its nested calls; a small graph of its stages |
| a call nested more than two deep | its pipe (House rules) |
| `flow` | its graph, the editor's Graph view, a branch as a card with a socket per arm; a list of steps |
| labels and `goto` | a state diagram |
| an enum-keyed object or handler map | a table, one row per member, a nested group's members dotted |
| `switch` with patterns | a decision table: one row per arm, its pattern, its guard and its value |
| `@table` records and their relations | an entity diagram |
| `@packed struct` | its byte and bit layout, the first field at the lowest bit; on its name, its uses, `T.fromBits` and `x.toBits()` |
| a per-component tuple expression | each component written out: `(hex >> (16, 8, 0)) & 0xff` as three shifts and masks, `rgb @ REC709` as its sum |
| `sequence` | a numbered list of steps |
| `@main` | the command line it implies: the usage line, then each argument and option with its type, default and help, and each subcommand the same way |
| each idiom of Two ways | its familiar form |
| a call with arguments passed by position | the parameters' names as inline labels before them (Parameter names inline) |

- the language server answers a custom request, `tsp/views`, with the views of the construct at a position. Each is text (`{kind: "nested", text}`) or data to draw: `{kind: "graph", nodes, edges}`, `{kind: "table", head, rows}`, `{kind: "bits", fields, total}`. The editor renders them on hover or in a panel
- the familiar form of a whole file is one more view: `tsp/views` on the file gives its text, with the ranges it left as written (a construct too complex to rewrite safely), so the editor can mark them in the margin
- a view is read from the code as written, as hover is: no program runs
- the code browser has some of them now: a `flow` as its graph (its inputs in one card, each node a card with sockets, a stage that is a flow drawn in place to its right, a branch or a filter as a card with a socket per arm and a hollow one for `rest`), on hover of a name a preview of its definition, a flow as its graph and a function as its code; hover on a `|>` shows its nested calls and stages, on the outer call of a deep nesting its pipe, on an enum-keyed object its table, on a `@packed struct` (or `fromBits`) its bits, on a tuple's operator its components, on `@main` its command line; parameter names inline, with a switch in the header; House, Familiar and Side by side show any file in either form. The rest are in the spec only for now
- views for your own constructs come later, through a `@view` preset (Later): built in first, converged into TSP once there is a simple way to say them

#### Parameter names inline

An argument passed by position says nothing of what it is: `clamp(x, 0.0, 1.0)`. The editor shows the parameter's name as a small muted label before it, as JetBrains' editors do, and the file keeps the plain call:

```
clamp(x, ‹min›0.0, ‹max›1.0)
send(‹to›owner, ‹subject›"Rent is late", body)
```

- a label shows before each argument passed by position. A named argument (`tax = false`) already says it
- no label where it would repeat what is written: an argument that is a variable or a field of the parameter's name (`body` for `body`, `form.body` for `body`), and a call with one argument
- the callee is found as hover finds it, the overload the call resolves to (Overloads). A call the tools can't resolve gets no labels, never guessed ones
- a context parameter filled by the compiler shows as its own faint hint, as Context parameters says; a `_` placed by a pipe is labelled like any argument
- display only, like every view: the language server sends them as LSP inlay hints, and the code browser draws them with a switch in its header to turn them off

### Compiling

Because TS has no operator overloading, the front end needs the operand's type to translate `a + b`: for `Money` it emits `a.add(b)`, for `int` it emits `bigint` addition. So the front end can't be a syntax-only translator: it reads types from the checker. The same is true of `in`, `==`, the `int`/`float` rules, enum shorthand and context parameters. This is the main cost of the design, and it rules out simply extending a syntax-only tool such as Civet.

Reflection metadata is emitted only for types that reach `reflect`, `getattr` or carry attributes, so plain code costs nothing.

## Decisions taken

- **`int` and `float` are separate types**, not one `number`, for the specificity. Mixing them follows Python: `int + float` gives a float, `/` always gives a float, and a float never becomes an int without an explicit `int(x)`.
- **Signed and unsigned are kept apart.** Every integer type is signed (`int`, `i8`…) or unsigned (`uint`, `u8`…). A conversion that can't lose anything happens by itself, as in Zig (`u8` into `i16`, `u32` into `int`). One that can (`int` into `uint`, `i32` into `u8`) is written out: `uint(x)` raises an error on a value out of range, and `u8.wrap(x)` wraps on purpose. Overflow is an error everywhere unless you ask for wrapping.
- **Semicolons mean something, as in Rust.** A statement ends with `;`. A block's last line without one is the block's value: the function's result, the `if` branch's value. The checker catches the slips: a missing `;` on a line that isn't last is an error, and so is a last value whose type isn't the declared return type. A function returning `void` never returns its last line. `return` stays, for early returns and guards.
- **`if` is an expression, so the ternary `a ? b : c` is dropped.** `if (c) { a } else { b }` does its job.
- **Comments are `/* … */` only**: `//` is Python's floor division, so it can't also start a comment. `/** … */` doc comments show on hover.
- **Loops are Python's**: `for row in rows { … }`, `for k, v in d.items() { … }`, the same as in comprehensions. TS's `for (… of …)` and `for (… in …)` are dropped.
- **Errors are values only.** `try` is Zig's (pass the error up); TS's `try { } catch { }` and `throw` are dropped, and `defer` / `errdefer` do what `finally` did.
- **An error is a named error or a plain message**: `error.NotConfigured` for one a caller tests for, `Err("…")` for one nobody branches on. A function's possible errors are inferred, as Zig infers an error set; `E!T` states them where a contract needs it.
- **Truthiness is narrow.** `if (x)` takes a `bool`, a collection (empty is false), a string (empty is false) or an optional (`None` is false). Anything else is a type error: a number has to be compared (`if (n != 0)`).
- **Logic uses TS's symbols**: `&&`, `||`, `!`. No `and` / `or` / `not`.
- **One empty value, Rust's way.** `?T` is `Option<T>`, an enum of `Some(value)` and `None`, read with the same tools as any enum. `null` and `undefined` are gone; on JS, `None` becomes `null`. TS's `??` is spelled `orelse`.
- **Enum shorthand: `.member` where an enum is expected** (a typed `let`, a parameter, a field, a comparison, a `switch` on an enum, a list element, a `?E`, any value of the enum's type: `endian = .little`, `target == .android`), as in Swift and Zig, and `.A.B` for a nested group's member. Where nothing is expected, `.X` is the namespace path. There is no ambiguity error: the shorthand applies only where an enum is expected.
- **A record has a short and a long form**, `record X(a: T)` and `record X { a: T; }`, meaning the same.
- **`comptime` is in v1.** It is how a program says what is checked when it compiles and what is checked when it runs. It is a prefix: `comptime if`, `comptime for`, `comptime import`.
- **Unmarked code counts as `@agent`.** Nothing is decided unless it says `@user`. `@agent { … }` inside `@user` code mirrors `@user { … }` inside agent code.
- **TSP is for defining things quickly, and the tools inform rather than restrict.** The programmer never fights the language, since agents write the implementation. Where a Rust-style language makes you mark something, TSP's tools show it: what a function changes, which overload a call picked, what `comptime` generated.
- **Mutable by default, as in JavaScript.** `let` declares a variable that can change; `const` opts in to "doesn't change": no reassignment, and no change through that name. A `const` made from a fresh value is safe to share between threads. `var` is removed.
- **Copyable types are copied when assigned and when passed; everything else is a reference.** Which types copy is the `copyable` trait: numbers, `bool`, `str`, tuples and structs have it; classes, lists, dicts and sets don't. `copy(x)` copies on purpose. Records stay immutable values.
- **`ref` passes by reference, written at both ends, as in C#**: `function move(ref p: Point) { p.x += 1; }` and `move(ref a);`. Classes, lists and dicts are references already, so `ref` matters only for copyable types.
- **Functions may change what they're given, with no marker.** The language server infers it and shows "changes order" on hover and at call sites, never for a copied parameter and always for a `ref` one. The threads rule is checked where a value is shared with `spawn`, not on every function.
- **One rule for names.** `a.b` looks around: `a` is found like any name, locality first: walking up level by level, at each level a declaration comes first, then a namespace, and the nearer level always wins; then `.b` is read from it. `.X` and `.X.Y` are namespace territory, relative to this namespace; `..X` is the parent, `...X` two up; `global.A.B` is absolute from the root, as C#'s `global::`, and `global` can't name a variable, parameter or field, so `global.` always means the root. It holds for namespaces, types, functions and values.
- **`...` is only the namespace two up, never a spread.** TSP spreads with `*` and `**`, as Python does: `[*xs, y]`, `f(*args, **opts)`, `{**a, x: 1}`, `let first, *rest = xs;`.
- **A namespace's own declaration beats an alias from a `scope.tsp` above it, and a folder's alias beats a declaration in an outer namespace.** Names are found level by level, nearest first. Aliases belong to their folder, even when a file moves itself to another namespace.
- **Namespaces default to folders.** `settings { namespaces.fileLevel = true; }` makes `.tsp` files add a level; a file may declare `namespace .X;` (always relative to the folder's namespace) or `namespace global.A.B;` first, and `namespace .X { … }` nests a block.
- **Templates add no namespace level of their own**, even with `namespaces.fileLevel`. A template is called like a function from its folder's namespace: `invoiceEmail(…)` there, `..mail.invoiceEmail(…)` from a sibling.
- **Settings live in a `settings { … }` block in a `scope.tsp`**: the root's for the project, a folder's own overriding below it.
- **Overloads may span the files of one namespace.** The best fit wins; a tie is an ambiguity warning, and hover lists the candidates.
- **A template is named after its file, in camelCase by default** (`invoice-email.md.tspx` is `invoiceEmail(…)`). `templates.naming = .camelCase | .snakeCase | .asIs` changes it, and `<? template name(params) ?>` on the first line overrides it. `.snakeCase` splits at case changes too: `photoGrid.md.tspx` is `photo_grid`.
- **Construction runs in three fixed stages**: `constructor { … }` with the parameters, which may `return { name = value }`; the field initializers top to bottom, each seeing only the fields above it; then `after { … }`. A field set both by the constructor and by an initializer is a compile error. `static` initializers run once at class load. The trait hook is `after`, run before the class's own, in `uses` order.
- **Constructor promotion takes `public`, `protected` and `private`.**
- **Static is explicit.** Only `static` makes a class member; an instance field through the class, or a static through an instance, is a compile error, and classes can't gain fields at runtime. A static field's type is inferred unless written.
- **`Self` is the class a call named.** A static factory returns `Self`, and `Self` works in generics and interfaces (`implements Comparable<Self>`), replacing the `T extends Model<T>` pattern and `static.create()`.
- **One `None`, with optional reasons.** Reasons are declared once, at file or namespace level beside types, or generated by `comptime` code there (functions, attributes, blocks), never in a runtime function's or method's body, since a reason needs its value when compiling and every caller must be able to name it (`none Archived;`, `none Redacted(by: UserId);`). They are returned from a `?T`. `x is None` holds for every reason and `x is None.Archived` for that one; `==` compares exactly, so `None.Archived == None` is false both ways. A `switch` matches a reason before a bare `None`.
- **`is` compares values, as in Python, everywhere**: `x is None`, `pay is Payment.Wire`, `pay is Payment.Card(let n)`, `a is (i, "a")`. A bare name compares and `let` binds. A type check is written `typeof x is T`, or as a typed binding in a pattern (`shape is let c: Circle`); type checks are never inferred, and `shape is Circle` where `Circle` is a type is a lint warning: "Circle is a type, and shape can never equal it: did you mean `typeof shape is Circle`?" `x as T` gives a `?T`.
- **Pipes follow Elixir's rule**: with no `_`, the value is the first argument; `_` places it elsewhere.
- **`comptime` can generate whole declarations**, named with `@name`, and the tools treat the generated names as real.
- **TS's object types stay**, for shapes used in one place: `{ label: str, tone?: .Info | .Warn }`. `.Info | .Warn` declares an inline enum wherever a type is written, parameters included, as a TypeScript string-literal union does.
- **Typed holes stand anywhere a value can**, with an optional note (`??? "…"`) and type (`??? : T`). A hole always type-checks, every open hole is listed by `tsp check` and the code browser's open-holes panel, and the code an agent fills one with is tagged `@agent`.
- **Readable code first; magic where it is clearest.** A feature may start as a built-in and move into TSP itself (a prelude preset, a library function) once a simple way to write it exists. Every built-in has a hover note and go to definition into its spec section.
- **Presets are `comptime` functions marked `@attribute`** that edit a declaration while it compiles. They are how you define your own features, and the direction built-ins move in.
- **Field groups and swizzles.** `group rgb = (r, g, b);` by hand, `@swizzle("rgba")` for every arrangement, `p.(r, a)` ad hoc. Hover on a generated member names its preset, and go to definition lands in it. The shader vectors are `@swizzle("xyzw") @componentwise` in the prelude.
- **Per-component math is defined, never implicit.** `@componentwise` gives a type or group its per-component operators. Built-in math takes groups through prelude overloads. `p.rgb |> map(f)` always works; `f(p.rgb)` only where `f` or the type is `@componentwise`.
- **Only fifteen words are reserved**: `if`, `else`, `for`, `while`, `switch`, `return`, `break`, `continue`, `goto`, `yield`, `defer`, `errdefer`, `true`, `false`, `None`. Every other keyword is contextual, so `class` works as a JSX attribute and `type` as a field name. After a dot even a reserved word is a member's name: `TaxTable.for(…)`.
- **`@flags` enums stay.**
- **The comma belongs to tuples.** `let a, b = f();` unpacks a tuple, `a, b = b, a;` assigns one, and `return a, b;` returns one. TS's multi-variable `let a, b = …` and JS's comma operator are dropped.
- **A value that feeds more than one stage splits inside the pipe.** A small split is a fan-out, a tuple of stages, `|> (header: count |> Header.forCount, body: bytes.concat)`: each stage gets the value, and the tuple goes on as the next stage's arguments, named branches as named arguments. A bigger one is an inline `flow { … }`, a flow's body as an expression; it is always valid in place of a fan-out, and both draw as the same graph. Chaining stays the default. Not taken: Elixir's `then`, a `|&` operator, a mid-chain `|> let name`.
- **`all(…)` and `any(…)` are ordinary built-in functions**: conditions as arguments, or a list (`checks |> all`), so they pipe and map. More than two conditions, or a mix of AND and OR, is written with them, one per line, `any` nested in `all` to show the structure; `&&` and `||` stay for a short pair. There is no `not` keyword.
- **`x is .A | .B` means "equals one of these"**: `x is .A || x is .B`, in an `if` or a `switch` arm, with the `|` of inline enums. A chain of `||` comparing one value isn't the house form.
- **A short call of plain values stays on its line under about 60 characters**, short enough to take in at a glance; past that, or with more than two arguments, the arguments rule below applies.
- **Many arguments go one per line**: a call or constructor with more than two arguments, or a line past about 80 characters, takes one argument per line, indented one level, with a trailing comma and the `)` back at the statement's level; long literals the same. A declaration stays on one line up to five fields or parameters, and takes one per line from six. Hover shows a declaration's fields and parameters one per line always.
- **Size is counted in statements, not lines.** Layout is free: a pipe one stage per line, or arguments one per line, is still one statement, and what a reader carries is the number of statements. The code browser's translation pairs compare statement counts.
- **Indentation shows depth.** A pipe that goes into a sub-object or splits indents one more level; a fan-out's join continues at the original level; literals nest one level per sub-object.
- **A flow branches inside its pipes.** `|> if (p) { a } else { b }` and `|> switch k { pattern => stage, … }` are stages whose arms are stages: an arm that names a stage is given the piped value, any other arm is the result, and the paths rejoin after the branch. With no subject, `|> switch { … }` matches the piped value. `filter(p, rest = stage)` sends what it drops to a stage that ends there; `partition(p)` stays a plain function. Not taken: named ports (`route(p)`, then `.yes` and `.no` as sources), which spread one decision over several lines, and guards on lines (`priced when p(priced)`), whose arms don't know each other.
- **A flow that takes several shapes switches on the input's type at its top**: `order = input |> switch { let form: WebForm => fromWebForm(form), … };`. The input's type is inferred from the arms by default (`flow intake(input)`), and hover shows the union. Writing the union out is allowed (`input: WebForm | CsvRow | PhoneCall`), and then the switch must cover it. Not taken: overloaded flows, a parent entry flow, `@source` annotations.
- **An `if` condition in a flow takes both forms**: a bare predicate name is applied to the value (`if (needsReview)`), and `_` stands for the value otherwise (`if (_.total > 1000)`), as point-free style (Haskell's `filter isOpen`, F#'s `List.filter isOpen`, Python's `filter(is_open, xs)`) and Scala's `_` placeholder (`orders.filter(_.total > 1000)`) do.
- **An `if` with no `else` in a flow passes the value through unchanged**, as a `map` would. Dropping is `filter`'s job.
- **A dismissed source hint is remembered in `scope.tsp`**: `settings { hints.notSources = [AuditRow]; }`, so the answer travels with the code, not with one editor.
- **Routing is drawn; computing is written.** A stage is a `flow` while its body says where data goes, and a `function` once it says what a value is. Flows first, down to typed holes; a hole gets code only when its graph would have no fork or join and the flows above it are `@user`. L0 is drawn even as a straight line (see Drawn or written).
- **A branch is drawn as a card with a socket per arm**, labelled in the card, its paths rejoining at the node that reads them; a filter's `rest` is a second, hollow socket. Not taken: the arms as a table inside one card, lanes in a frame, a flowchart diamond with labels on its edges.
- **`flow`, `sequence` and plain pipes are three tools**: a dataflow graph, ordered effects, one expression (see Flows). `map` is the one name for a stage run on every item; there is no `each`.
- **Code is written in levels by folder depth**, L0 to L3 (see Levels).
- **Context parameters are explicit in the signature** (`context ctx: JobContext`) and implicit at the call, filled by type.
- **Reflection keeps only what is used**, so plain code costs nothing.
- **Operators are overloaded with C#'s `operator` spelling**, not Python's dunder names.
- **Metaprogramming is `comptime`, not text macros.** It is the typed form of what C's `#define` does: the compiler expands it into code, but the result is checked.
- **`panic(msg)` is a crash for a broken invariant**, as in Zig and Rust: never caught, never in an error set. A failure an input can cause is an error value.
- **JSX works in templates wherever TSP does**: `${ }` prints a JSX value or a list of them, escaped for the output; inside `<? ?>` a JSX element used as a statement is printed; an attribute whose value is `None` is left out. Markup inside a loop or condition is written as JSX, as a pipe in `${ }` or a loop in `<? ?>`, by taste; dropping back to text inside a loop stays valid. No line break right after `${` or `<?`, and the markup is indented one level per nested element.
- **Templates are named `<name>.<ext>.tspx`** (`reminder.md.tspx`): the inner extension is the output's language, as ERB and Blade name theirs.
- **A value that stages build up in place is a class, not a record**: a record never changes, so every stage would copy it.
- **Wrapping is `@wrap` on the function wrapped**, as Python's decorators: a wrapper is a plain function that takes the original and returns a function of its type, and wrappers apply in the order written, the first written the outermost, as in Python. A wrapper's type parameter is callable: `function timed<F extends callable>(original: F): F`, with `callable` the constraint for any function type. `@around(T.m)` stays, for code you don't own only, with the original passed in as `original` (see Wrapping). Both are woven when compiling.
- **A method's type is `typeof Checkout.submit`**, as in TS: the instance method's type. A static and an instance member can't share a name in one class (a compile error), so it is never ambiguous. `methodof T` is method names only: `methodof Checks`, `methodof Checks matching "check*"`.
- **Overloads have their own bodies and are picked by the arguments' types**, as in C#. `merge` is one name: records or dicts merge deep, streams or lists with `by =` merge sorted, and two lists with no `by =` fit no overload. On any overloaded call, hover shows the overload the call resolves to and go to definition opens its body (see Overloads).
- **An enum-keyed object over a nested enum nests as the enum does**, with `_` as the default at any level, and the checker requires every member of a group unless that group has `_` (see Nested enums). A group can take one value for all its members: `Billing: logOnly` means `Billing: {_: logOnly}`.
- **These are in the design**: function types as values, registries that keep their types, enums stored as JSON, `@sample`, payload types and folds, interception, nested enums, plugin discovery, exports, prefix families, `comptime` types, reflection queries, field defaults and deep merge, trait hooks, enum aliases, `lazy` fields, versioned records and the ordered merge of streams.
- **A number literal takes the type it is expected to be**: `0.1` where a `decimal` is expected is the exact decimal 0.1, with no suffix.
- **Code is indented 4 spaces.**
- **House rules are style, not syntax.** A call nested more than two deep is written as a pipe, one stage per line when it runs long; the nested form stays valid TSP. A loop whose body only filters and does one thing per item is a pipe used as a statement; a loop stays for real branching, early exits or several steps. A pipe is one stage per line, each `|>` one level under the source, when a stage processes (takes arguments or a lambda) and there are three or more stages, or when it runs past about 80 characters; a pipe of plain transforms (`|> len |> u8`) stays on one line while it fits. A loop or lambda variable over a collection takes the singular of the collection's name (`for lease in leases`); single letters stay for indices, coordinates and math, shader built-ins and `_`. A stage that holds more than one idea is named as a function one level down.
- **Pipes over comprehensions.** `xs |> filter(x => x.open) |> map(price)` is the house form; Python's comprehension stays valid TSP and isn't house style. A pipe collects into a list where one is expected, and `|> list` / `|> dict` collect it elsewhere. A stage that returns `!T` stops the pipe at the first error.
- **`list.repeat(value, n)` makes `n` copies of a value**: a copyable value is copied, a reference shared, as Python's `[x] * n`. **`bytes.concat(parts)` joins a list of `bytes`**, as a pipe stage too; `bytes().join(…)` is gone.
- **A pipe used as a statement runs its stream to the end**, so a `map` run for its effects needs no sink: `c.socket |> filter(message => message.op is .Subscribe) |> map(message => subscribe(c, message.symbols));` is complete.
- **Positional arguments are labelled by the editor, not by the writer.** The editor shows each one's parameter name inline, muted, as JetBrains' editors do, skipping a variable or field of the same name and a one-argument call. Named arguments stay for what a reader needs in the file itself.
- **Every idiom has a familiar form** beside it in the spec (Two ways), and **views are part of the language**: any construct can be shown in its other forms (`tsp/views`), display only.

## Later

Add-ons kept in mind, not designed in full yet. Nothing here is part of the language until it gets a section of its own.

### API schemas as types

This extends the "External schemas as types" row (Features, Metaprogramming) from a schema's types to a whole API. An OpenAPI 3 or Swagger 2 file, a GraphQL schema or a JSON Schema is imported when compiling. Its schemas become typed records, each with its own `parse` and `jsonSchema`. An OpenAPI or GraphQL file also gives a typed client with one function per operation, so a call gets completions and is checked like any other call.

```tsp
comptime import Billing from openapi("./billing.yaml");

let api = Billing.client(baseUrl = cfg.billingUrl);
let invoice = try api.getInvoice(id = invoiceId);        /* invoice: Billing.Invoice */
let sent = try api.sendInvoice(
    id = invoiceId,
    body = Billing.SendRequest(channel = .Email),
);
```

### Network and byte streams in pipes

WebSocket and WebRTC data channels (media tracks later) and byte buffers would be `stream<T>` sources and sinks, with the back pressure every pipe has (Pipes and streams). A socket is typed by its messages: `WebSocket<In, Out>`, with `In` and `Out` records parsed by their schemas. A `bytes` stream splits with `|> lines`, or with `|> frames(Header)` into structs read by `unpack` (Structs and bit packing).

```tsp
let socket = try WebSocket.open(cfg.feedUrl);                         /* WebSocket<str, bytes>: messages as they come */

socket
    |> map(Quote.parse)
    |> filter(quote => quote.symbol == "ACME")
    |> batch(50)
    |> map(store.insert);
prices |> map(Tick.pack) |> socket;                                   /* a socket is a sink too */

let quotes = try WebSocket<Quote, Tick>.open(cfg.feedUrl);           /* typed: each message parsed by its schema */

let packets = try serial.read() |> frames(Header);                    /* stream<Header>, one struct per frame */
```

### `@main` as a reflection call

`@main` is sugar, and is meant to converge, as every built-in is (What it's for: magic first where it is clearest, then re-expressed in TSP). Once reflection can read a function's parameters, their doc comments and defaults, the program entry is an ordinary call a library makes, and `@main` becomes a one-line preset over it:

```tsp
/* what `@main function run(…)` would mean, written out */
std.cli.run(reflect(run));
```

- `std.cli.run(f)` reads `f`'s parameters as `std.cli.parse` reads a record's fields, calls `f`, and exits with its return, as Program entry describes
- the built-in stays until then; hover and go to definition already land in `std.cli`

### Other entry points

A sketch only. `@main` would mark the other ways a program starts, each with its own reading of the signature: a server's start function (`@main(.server)`, its parameters from the environment, running until stopped) or a scheduled job (`@main(.schedule("0 3 * * *"))`, each run's return its status).

### Views of your own

A sketch only. A view would be a `comptime` function marked `@view`, as a preset is marked `@attribute`: it receives the construct as a value and returns view data, which every tool draws the same way (Views).

```tsp
@view
comptime function limits(T: type): ViewTable {
    ViewTable(
        head = ["zone", "km/h"],
        rows = reflect<T>().cases |> map(zone => (zone.name, str(zone.value))),
    )
}

@limits enum Zone: u16 { School = 20, Town = 50, Motorway = 110 }     /* hover shows the table */
```

- the built-in views would move into the prelude this way, once it can say them, as `@swizzle` did

### Developer-defined primitives

A sketch only. A project could define a primitive of its own, with the traits that say how it behaves and a literal form, and use it at once as a language feature:

```tsp
primitive Money: copyable, comparable {
    cents: i64;
    literal /\$(\d+)\.(\d\d)/ => Money(cents = int($1) * 100 + int($2));
}

let price = $12.50;                  /* a Money literal */
let total = price * 3;               /* copied, compared and printed as a primitive is */
```

- the traits (`copyable`, `comparable`, `hashable`, `printable`) would say which built-in behaviour it gets
- `literal` would add a token to the lexer for this project, checked when compiling, so the tools colour and navigate it

## Open questions

- PHP: beyond traits and constructor promotion, which other features? Named arguments are in the table as a proposal, not yet confirmed.
- Name: TSP for now.
- Branches in a flow, still open: an arm that is a bare name is read as a stage, so an arm meant to return a function as its value needs a lambda; `if` is being redesigned, and is drawn as a two-arm `switch` until then.
- Drawing branches: a switch with many arms (past six?) falling back to rows of a table; thick edges for many items; two arms that end in the same stage, one shared card or one each.

## Example

```tsp
/* Money and Month come from the root scope.tsp */

type Channel = "online" | "store";
record Sale(id: str, month: Month, amount: Money, channel: Channel);

/** Totals online sales by month, with the count of sales behind each total. */
function monthly(rows: list[Sale]): dict[Month, (Money, int)] {
    let out: dict[Month, (Money, int)] = {};
    for row in rows {
        if (row.channel != "online") continue;
        let total, count = out.get(row.month) orelse (Money.zero, 0);
        out[row.month] = (total + row.amount, count + 1);
    }
    out
}

function load(path: str): !list[Sale] {
    let f = try open(path);
    defer f.close();
    f.lines()[1:] |> map(parse)                    /* skip the header; the first error stops the pipe */
}

function summary(path: str): !str {
    `${len(totals)} months, ${busiest} busiest` where {
        totals = monthly(try load(path));
        busiest = totals.keys().MaxBy(month => totals[month][0]);
    }
}

function size(s: Sale): str {
    if (s.amount > Money(500_00, .USD)) { "large" } else { "small" }
}
```
