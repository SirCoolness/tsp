# TSP
TSP is the Type-Safe Prototyping language. Understand your agent's code.
An agent writes a design in TSP for you to read, then re-implements it in the language that ships.

> **WARNING:** TSP is at version `0.0.1`. It is _super_ unstable and it changes constantly.
>
> Nothing runs TSP code yet. Use it at your own risk.

![Python code beside the same design in TSP and its flow graph](./docs/hero.svg)

The [`media-transcoder`](https://github.dev/SirCoolness/tsp/blob/main/examples/translations/media-transcoder/original/transcoder/tasks.py) example from [examples/translations](https://github.dev/SirCoolness/tsp/tree/main/examples/translations). Its 132 statements of Python are 68 statements of TSP.

## Why TSP
- The First Agentic Focused Programming Language
- To be read by people first, and interpreted by agents
- Define logic quickly at a high level
- Read less code
- See built-in, non-sloppy diagrams of your code
- One language to define everything
- Explain your data-structures and algorithms to your boss
- Skills to make the most use of this language
- Unslop your codebase data structures
- Compile your code in any language

The ten translations have 1.2 to 3.9 times fewer statements than their originals.

## Features
- flows, drawn as graphs
- levels, to zoom in and out of a system
- `@user` and `@agent`, for who decided what
- typed holes: `???`
- size counted in statements, not lines
- records, enums, error unions, pipes, traits, registries, `comptime`, structs, threads, shaders, tables and templates
- other languages inside TSP: `<?python ?>`, `<?sql ?>`

The features are chosen to keep code simple to think about, and to let you reason about it visually.
TSP isn't always written by hand. It is meant to be easy to write, and just as easy to have an agent write.

## Example
This is a fictional coffee shop.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/readme/example-dark.png">
  <img src="./docs/readme/example-light.png" width="830" alt="TSP code: a flow that serves a coffee order, a typed hole, and a function an agent filled in">
</picture>

<details><summary>code</summary>

```tsp
/** An order in, a receipt out. The code browser draws this flow as a graph. */
@user
flow serve(order: Order): !Receipt {
    bags  = order |> pickBeans;
    shots = bags |> grind |> map(pull);
    cup   = (order, shots) |> pour;
    (order, cup) |> charge
}

/* A typed hole. This part isn't designed yet. */
@user
function pickBeans(order: Order): !list[Bag] {
    ??? "the oldest open bag of this roast first"
}

/* The signature is decided. An agent filled in the body. */
@user
function grind(bags: list[Bag]): list[Dose] {
    @agent {
        bags |> filter(bag => bag.open) |> map(bag => Dose(bag.roast, grams = 18))
    }
}
```

</details>

For the whole language, see [the spec](./docs/spec.md).

## Inspirations
TypeScript and TSX are the base. Features are borrowed where another language does them better.
- TypeScript: types, interfaces, unions, generics, `async` and JSX
- C# and .NET: records and `with`, pattern `switch`, attributes, reflection, namespaces and overloads
- Python: `int`, lists, dicts and tuples, slices, named arguments and `for … in`
- Zig: error unions, `try`, `orelse`, `defer` and `comptime`
- Rust: enums that carry data, optionals, and a block's last line as its value
- PHP: traits, constructor promotion, and `<?lang ?>` blocks for other languages
- Elixir and F#: the pipe, `|>`
- Java: static members and methods on enums
- Haskell: `where` blocks and typed holes

The [feature table](./docs/spec.md#features) in the spec says where each feature is from.

## Installation
TSP is installed by your agent. Paste this to it:
```
Download https://github.com/SirCoolness/tsp/releases/latest/download/INSTALL.md to a file with curl, read the whole file, and follow it to install TSP. Ask me wherever it says to ask.
```
The agent finds your harnesses, machines and editors, asks what to install where, and reports what it did and how to undo it.
It writes nothing before you answer.

If the download fails, or to install by hand, see [the install prompt](./docs/install-prompt.md).

## What Is Built
Version `0.0.1` has:
- the `tsp` binary
    - `tsp lsp`: the language server
    - `tsp check <dir>`: lists the syntax errors, unresolved names and open holes in a folder of TSP
    - `tsp site build <src> <out>`: builds the code browser for a folder of TSP, as a static site
    - `tsp site serve <src>`: builds the code browser and serves it on your machine
    - `tsp site eject <dir>`: copies the code browser's own files into an empty folder, for you to change
- `INSTALL.md` and the agent skill, which teaches an agent to write, check and show TSP
- editor support: VS Code, JetBrains, Sublime Text, Zed, Neovim, Helix and Emacs
- TextMate and tree-sitter grammars

| part | state |
| --- | --- |
| spec | draft |
| language server | ✅ ** |
| code browser | ✅ |
| type checker | ❌ |
| running TSP code | ❌ |

** Hover, go to definition, references, rename, symbols, parameter-name hints, syntax errors, unresolved names and open holes. It does not check types yet.

## Related
- [The spec](./docs/spec.md)
- [The examples](./examples)
- [Development](./docs/Development.md)
- [The grammars](./grammar/README.md)
- [The VS Code extension](./editors/vscode/README.md)
- [The corpus](./corpus/README.md)
- [tree-sitter Website](https://tree-sitter.github.io/tree-sitter/)
- [Shiki Website](https://shiki.style/)

TSP is released under the [MIT license](./LICENSE).
