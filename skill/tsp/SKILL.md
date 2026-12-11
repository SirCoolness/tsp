---
name: tsp
description: Use when the user asks for a design, a prototype or contracts in TSP (Type-Safe Prototyping), or asks for a system design in a project that keeps its designs in TSP (`.tsp` or `.tspx` files with `flow`, `|>`, `???` or `@user` in them). Use too when you check such a design, show it as a site, or build the real code from it. Not for TypeSpec, whose `.tsp` files hold `model`, `op` and `import "@typespec/..."`, and not for a design the user wants in TypeScript or another notation.
---

# TSP

TSP (Type-Safe Prototyping) is a language for designing a system before it is built. People and agents read the same design: a person reads it top down and corrects it, and agents write it and then re-implement it in the language that ships. It is not the code that runs. One language covers the system's code, schemas, stores, pipelines and templates, so the person reads one design whatever ships it, and the design marks which parts are their decisions.

What you do with it:

1. write a design, from the contracts and the flow down as far as the user asked (Writing a design)
2. read one: a `.tsp` file is typed code, and [language.md](language.md) is how it works
3. check it and show it to the user as a site they can click through ([start-visually.md](start-visually.md))
4. build the real code from it, in the project's own language (Building from it)

## The files here

| File | Read it |
|---|---|
| [language.md](language.md) | before your first line of TSP: the core of the language, each part with an example |
| [house-rules.md](house-rules.md) | before you write more than a snippet: the form TSP is written in wherever it allows two |
| [start-visually.md](start-visually.md) | when a design is ready to check and to show, and for what the user sees there |
| [editors.md](editors.md) | when the user wants TSP in their editor, or asks what the language server does |
| [install.md](install.md) | when `tsp` is missing, a harness or machine lacks the skill, or the user asks to update |
| [spec.md](spec.md) | for a feature's full rules. It is long: open it at the heading you need. Where another file here and the spec differ, the spec wins |

A name in quotes below ("Decisions taken") is a heading of spec.md.

## When

| The work | Written as |
|---|---|
| a system or code design the user wants in TSP: the contracts at the seams, a pipeline's stages, a variant union, schemas and stores | TSP |
| a prototype of the logic, for the user to read and correct | TSP, as deep as they asked |
| what a person sees and does on a screen | the project's own format for that, when it has one (Gherkin feature files, a UX spec). TSP holds the system under the screen |
| the code that ships | the project's own language, built from the TSP |

1. a design stops at the contracts and the flow unless the user asked for more: every body below that is a typed hole (`???`)
2. a one-line fix or a change inside one function needs no TSP. It is for a design someone has to read and agree to
3. a `.tsp` file with `model`, `op` or `@route` in it is TypeSpec, another language. Leave it to its own tools

## Writing a design

1. TSP is not TypeScript with extras. It drops parts of TypeScript you write by habit: language.md ends with the list
2. high level first: the system's L0 `flow` and its contracts before any stage's insides, one folder depth per level, and a typed hole wherever the level below isn't designed. `??? "note"` keeps what you know with the hole
3. tag by who decided, never by how sure you are. `@user` goes only on what the user wrote, said or picked, with a comment citing where. Everything you fill in is `@agent("<your model id>", <today>)`, your reading of what they meant included
4. the house rules are part of the design, not polish: a pipe instead of a nested call, the singular for a loop variable, a dense stage named one level down. They are what makes it readable at a glance
5. name things by the domain's words, the ones the shipped code will use. A `/** doc comment */` above each declaration is what the reader's hover shows
6. a feature the spec lacks: write it with what is there, and tell the user which feature you missed. Never invent syntax: the language changes in the spec
7. where it goes: a few contracts are a `tsp` code block in the design doc or the message. More than that is a folder of files in levels, where the user names, else `design/<system>/` in the project, apart from the code that runs

```tsp
/** Level 0: an order comes in at the counter and ends as a ticket at the bar. Each stage opens one level down. */
flow takeOrder(request: OrderRequest, context ctx: Shift): !Ticket {
    order  = request |> parseOrder;
    priced = order |> priceOrder;
    paid   = (priced, request.payment) |> charge;
    paid |> printTicket
}

@user /* chat, 2026-03-02: "no order goes over twelve drinks, the bar can't keep up" */
const MAX_DRINKS: u8 = 12;

@user
function parseOrder(request: OrderRequest): !Order {
    @agent("<your model id>", 2026-03-04) {
        let drinks = request.lines |> map(line => line.qty) |> sum;
        if (drinks > MAX_DRINKS) return error.TooManyDrinks;
        Order(request.name, request.lines, request.pickup)
    }
}

function priceOrder(order: Order, context ctx: Shift): Priced {
    ??? "each line at the menu's price plus its extras. the happy-hour rule isn't decided yet"
}
```

## Checking and showing it

1. `tsp check <dir>` before you show anything: fix what it reports and run it again. It lists every open hole with its note and every error, by file and line. Its last line counts what it checked for: what that line doesn't count, it didn't check, so read yours once for the rest as a type checker would (a `switch` that covers every variant, a value of the type its spot needs)
2. the holes it lists are the design decisions still open. Leave the ones you mean to leave, and give the user that list with the design
3. a design of more than one file goes to the user as a site, not as files to open: `tsp site serve <dir>`. start-visually.md has the steps and what they will see
4. other programs are called `tsp` (TypeSpec's compiler, a task spooler). Run the one the install put in place: install.md says where. No `tsp` of ours on this machine: the skill still holds. Do the whole check by reading, and tell the user what the binary adds

## Building from it

You are the compiler: the TSP says what the code does, and the project says how it is written.

1. kept exactly:
   - every `@user` declaration and block: its signature, its rule, its numbers, its order. One that looks wrong, or that the target can't say: ask the user, with what you would do instead. Never change it in the code alone
   - the contracts: each signature and interface at a seam, a `flow`'s stages and what feeds what, each stated error set
   - what the types say: every variant, what is optional, what never changes, which numbers are exact, which ids don't mix
   - the names
2. yours to change: the idiom. Each construct takes the form the project already uses (an exception or a result type for `!T`, a frozen dataclass or a struct for a `record`, plain calls for a pipe), and the files follow the project's layout, not the levels
3. `@agent` code is a suggestion: rewrite it where the project has a better way. A typed hole is yours to design, to the type its spot needs
4. a guarantee TSP gives and the target doesn't (a `switch` that covers every member, a number that can't overflow, a `newtype`): keep it by the target's nearest means, else by a test. Tell the user any you couldn't keep
5. the tags don't ship. The reason behind a `@user` rule does, as the comment over its code
