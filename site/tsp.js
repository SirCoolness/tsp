// TSP language service for the site viewer: a tokenizer, a symbol index and name resolution.
// Static and heuristic: enough to highlight and navigate a project, not a compiler.
// Four kinds of file (fileKind): TSP code (`*.tsp`, JSX allowed), templates (`*.tspx`, as `<name>.<ext>.tspx`: text,
// with `${expr}` and `<? … ?>` holding TSP), Gherkin features (`*.feature`), highlighted plainly, and source in another
// language (`*.cs`, `*.py`, `*.php`…: the code a TSP translation was made from), highlighted by a small per-language
// lexer and indexed by its declarations (indexSource), so go to definition, references and hover work there too.
(function (root) {
  "use strict";

  const KEYWORDS = new Set(("function record struct class enum trait interface type alias newtype import from " +
    "let const shared return if else for in not is while switch when break continue goto defer errdefer try " +
    "orelse catch await async spawn parallel sequence comptime where with uses extends implements abstract " +
    "static public protected private operator new this yield panic module uniform texture sampler storage " +
    "workgroup mut write template declare flow do context labelof methodof fieldof keyof typeof insteadof as using " +
    "true false None Self _").split(/\s+/));
  const DECL = new Set(["function", "record", "struct", "class", "enum", "trait", "interface", "type", "alias",
    "newtype", "sequence", "module", "let", "const", "template", "flow"]);
  // the only reserved words: every other keyword is contextual, a name where a name fits (`record Tag(type: str)`,
  // `let record = …`, `record.from`). this, Self, super, error, static and _ keep their own readings
  const RESERVED = new Set(("if else for while switch return break continue goto yield defer errdefer true false None " +
    "this Self super error static _").split(/\s+/));
  // kinds whose body declares members, one per line
  const TYPE_BODIES = ["record", "struct", "class", "module", "enum", "trait", "interface"];
  const BUILTIN_TYPES = new Set(("int uint float bool str bytes decimal instant date time datetime duration " +
    "uuid json list dict set tuple stream many vector vec2 vec3 vec4 mat2 mat3 mat4 u8 u16 u32 u64 u128 " +
    "i8 i16 i32 i64 i128 f16 f32 f64 void Promise Mutex RwLock Atomic Channel Task Iterator Option Ref " +
    "texture2d sampler range registry Result patch callable").split(/\s+/));
  const BUILTIN_FNS = new Set(("len sorted sum max min open now log reflect nameof getattr hasattr setattr " +
    "skip map filter batch each count parallel barrier atomicAdd mix clamp normalize dot distance smoothstep " +
    "ceil_div pad embed uuid orthographic history similar_to set print Some Err Ok raw partial pack unpack " +
    "sizeof labels cosine norm format enumerate zip any all take list fold merge copy avg abs").split(/\s+/));
  const PY_KW = new Set(("import from as def return if else elif for in not and or is None True False " +
    "lambda with while class pass raise try except finally yield async await global nonlocal assert del break " +
    "continue match case").split(/\s+/));
  const RUST_KW = new Set(("fn let mut pub use mod impl struct enum match if else for in while loop return as " +
    "const static trait where type self Self crate super move ref unsafe dyn true false").split(" "));
  const C_KW = new Set(("if else for while do return switch case break continue struct union enum typedef " +
    "const static void int char float double long short unsigned signed sizeof function let var class new " +
    "import export from true false null func package type interface go defer").split(" "));
  const SQL_KW = new Set(("select from where and or not in is null as join left right inner outer full on " +
    "group by order having limit offset insert into values update set delete create table index view with " +
    "union all distinct case when then else end over partition window rows between asc desc exists like " +
    "returning primary key references default").split(" "));
  const HS_KW = new Set("let in where case of if then else do data type newtype class instance module import deriving".split(" "));
  // comment syntax per language inside `<?lang … ?>`: line comment, block open, block close
  const FOREIGN = {
    python: { kws: PY_KW, line: "#" }, py: { kws: PY_KW, line: "#" },
    rust: { kws: RUST_KW, line: "//", block: ["/*", "*/"] },
    sql: { kws: SQL_KW, line: "--", block: ["/*", "*/"], nocase: true },
    haskell: { kws: HS_KW, line: "--", block: ["{-", "-}"] },
    sh: { kws: new Set("if then else elif fi for in do done case esac while function return export local".split(" ")), line: "#" },
  };
  const FOREIGN_DEFAULT = { kws: C_KW, line: "//", block: ["/*", "*/"] };
  // whole files in another language: keywords, the declaring keywords indexSource reads, and lexer switches
  const words = s => new Set(s.split(/\s+/));
  const CS_KW = words("using namespace class struct interface enum record public private protected internal static readonly " +
    "const void var new return if else for foreach in while do switch case default break continue try catch finally throw " +
    "override virtual abstract sealed async await this base null true false bool int float double string object event " +
    "delegate get set is as out ref params where yield partial typeof nameof operator implicit explicit lock");
  const CPP_KW = words("auto bool break case char class const constexpr continue default delete do double else enum explicit " +
    "extern false float for friend if inline int long namespace new nullptr operator private protected public return short " +
    "signed sizeof static static_cast reinterpret_cast struct switch template this throw true try catch typedef typename " +
    "union unsigned using virtual void volatile while uint8_t uint16_t uint32_t uint64_t size_t DWORD HANDLE BOOL");
  const PHP_KW = words("namespace use class trait interface enum extends implements function fn public private protected static " +
    "abstract final readonly return if else elseif foreach as for while switch case default break continue new throw try " +
    "catch finally match null true false self parent array string int bool float void mixed instanceof echo const");
  const TS_KW = words("import export from as default const let var function class interface type enum extends implements " +
    "return if else for of in while do switch case break continue new this super async await try catch finally throw " +
    "null undefined true false typeof keyof readonly public private protected static abstract declare namespace void " +
    "string number boolean any unknown never");
  // TypeScript and JavaScript inside TSP: `<?ts … ?>`, `<?js … ?>`, the familiar forms beside the house forms
  FOREIGN.ts = FOREIGN.typescript = FOREIGN.js = FOREIGN.javascript = { kws: TS_KW, line: "//", block: ["/*", "*/"], backtick: true };
  const GO_KW = words("package import func type struct interface map chan go defer select case default switch if else for " +
    "range return break continue var const nil true false make len append error string int int64 uint32 uint16 byte bool");
  const SOURCE = {
    csharp: { kws: CS_KW, line: "//", block: ["/*", "*/"], decl: ["class", "struct", "interface", "enum", "record", "delegate"], methods: true, fields: true },
    cpp: { kws: CPP_KW, line: "//", block: ["/*", "*/"], decl: ["class", "struct", "enum", "union"], methods: true, pre: true },
    php: { kws: PHP_KW, line: "//", block: ["/*", "*/"], hash: true, dollar: true, decl: ["class", "trait", "interface", "enum", "function"] },
    ts: { kws: TS_KW, line: "//", block: ["/*", "*/"], backtick: true, decl: ["class", "interface", "type", "enum", "function"], methods: true, consts: true },
    go: { kws: GO_KW, line: "//", block: ["/*", "*/"], backtick: true, decl: ["type", "func"] },
    python: { kws: PY_KW, line: "#", decl: ["class", "def"], indent: true, consts: true },
    rust: { kws: RUST_KW, line: "//", block: ["/*", "*/"], decl: ["struct", "enum", "trait", "fn", "type", "mod"] },
    sql: FOREIGN.sql, sh: FOREIGN.sh,
    c: { kws: CPP_KW, line: "//", block: ["/*", "*/"], decl: ["struct", "enum", "union"], methods: true, pre: true },
  };
  const SOURCE_EXT = { cs: "csharp", cpp: "cpp", cc: "cpp", hpp: "cpp", h: "cpp", c: "c", hlsl: "c", glsl: "c", vert: "c", frag: "c", wgsl: "rust",
    php: "php", ts: "ts", tsx: "ts", js: "ts", jsx: "ts", mjs: "ts", go: "go", py: "python", rs: "rust", sql: "sql", sh: "sh" };
  // the language of a source file, from its extension; "" when the lexer has none (plain text)
  function languageOf(path) {
    const m = /\.([A-Za-z0-9]+)$/.exec(path.split("/").pop());
    return (m && SOURCE_EXT[m[1].toLowerCase()]) || "";
  }
  const GHERKIN_KW = ["Scenario Outline:", "Scenario Template:", "Feature:", "Background:", "Scenario:", "Example:",
    "Examples:", "Scenarios:", "Rule:", "Given ", "When ", "Then ", "And ", "But ", "* "];

  // How a file is read, from its name alone.
  function fileKind(path) {
    const name = path.split("/").pop();
    if (/\.feature$/.test(name)) return "feature";
    if (/\.tspx$/.test(name)) return "template";
    if (/\.tsp$/.test(name)) return "code";
    return "source";
  }

  // A template's function name: its file name before the extensions, by the `templates.naming` setting in force
  // (Template names): camelCase by default (`late-notice.md.tspx` is lateNotice), `.snakeCase` split at dashes,
  // underscores and case changes (`photoGrid.md.tspx` is photo_grid), `.asIs` the name as written.
  // `<? template name(…) ?>` on the first line names it otherwise.
  function templateName(path, naming) {
    const base = path.split("/").pop().replace(/(\.[^./]+)?\.tspx$/, "");
    if (naming === "asIs") return base;
    if (naming === "snakeCase") return base.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").split(/[-_]+/).filter(Boolean).join("_").toLowerCase();
    return base.replace(/[-_]+([A-Za-z0-9])/g, (_, c) => c.toUpperCase());
  }
  // `settings { templates.naming = .snakeCase; }` in each folder's scope.tsp: the nearest one above a file is in force
  function namingSettings(files) {
    const set = new Map();
    for (const f of files) {
      const m = /(^|\/)scope\.tsp$/.test(f.path) && /templates\.naming\s*=\s*\.(camelCase|snakeCase|asIs)\b/.exec(f.src);
      if (m) set.set(f.path.replace(/scope\.tsp$/, ""), m[1]);
    }
    return path => {
      for (let dir = path.replace(/[^/]*$/, ""); ; dir = dir.replace(/[^/]*\/$/, "")) {
        if (set.has(dir)) return set.get(dir);
        if (!dir) return "camelCase";
      }
    };
  }

  // Feature notes shown on hover for keywords, attributes and operators.
  const FEATURES = {
    "defer": ["Zig", "Runs when the scope ends, however it ends. Cleanup sits next to setup."],
    "errdefer": ["Zig", "Runs only when the scope ends with an error: undo half-done work."],
    "try": ["Zig", "On an error, returns it to the caller. Otherwise unwraps the value."],
    "orelse": ["Zig", "The fallback when the left side is None or an error: a value, or a way out (return, continue). TS's ?? is dropped for it."],
    "catch": ["Zig", "Handles the error of the expression on its left, naming it |e|."],
    "comptime": ["Zig", "Runs in the compiler: `comptime if` picks code at build time, replacing #ifdef."],
    "context": ["Kotlin, Scala 3 using", "A context parameter: in the signature, not in the call. The compiler passes the caller's value of that type; `context let` provides one."],
    "error": ["Zig error sets", "A named error: error.NotConfigured. `E!T` states a function's error set; `!T` infers it."],
    "spawn": ["C++ std::async", "Runs the call on another thread now. Await its Task for the result."],
    "shared": ["Rust's rule, one keyword", "A value threads may touch together. Only Mutex, Atomic, RwLock or Channel."],
    "parallel": ["OpenMP", "Splits the work across threads, keeping order unless asked not to."],
    "sequence": ["step tables", "Labelled steps run in order, logged, stop at the first error, listed for a UI."],
    "goto": ["C, Zig", "Jumps to a labelled block of this function. Leaving a block runs its defers."],
    "where": ["Haskell", "The result first, the helper definitions under it."],
    "with": ["C#", "A copy of the record with some fields changed."],
    "record": ["C#", "An immutable value type: == and hashing by value, usable as a dict key."],
    "enum": ["C#, PHP 8.1, Rust", "Its own type with backed values, methods and members that carry data."],
    "trait": ["PHP", "Fields and methods copied into each class that `uses` it."],
    "uses": ["PHP", "Copies a trait's fields and methods into this class."],
    "newtype": ["Rust, Haskell", "A new type over another: two kinds of id never mix."],
    "alias": ["C# global using, scoped", "A name for a type, seen by this folder's namespace and every one below."],
    "operator": ["C#, Python dunders", "Defines what an operator means for this type."],
    "switch": ["C#", "A switch expression on patterns. It must cover every case."],
    "when": ["C#", "A guard on a switch arm."],
    "static": ["C#", "A member of the class, not of each instance. Reached through the class only."],
    "Self": ["Rust, PHP late static binding", "The class a call named: a static factory returning Self builds the subclass the caller named. Comparable<Self> in generics."],
    "flow": ["own: a graph of pipes", "Each line is a node fed by a pipe. A name used twice fans out; a tuple joins pipes. Open the Graph view to see it drawn."],
    "let": ["JavaScript", "A variable that can change. `const` opts in to \"doesn't change\"."],
    "const": ["JavaScript, made deep", "No reassignment, and nothing changes through this name. A const made from a fresh value is safe to share between threads."],
    "copy": ["Python copy", "An explicit copy. Numbers, bool, str, tuples and structs are copied when assigned and when passed (copyable); classes, lists and dicts are references."],
    "none": ["own", "Declares a reason for None, at file or namespace level beside types: `none Archived;`. Never in a function or class. `x is None` holds for every reason, `x is None.Archived` for that one."],
    "namespace": ["C#", "This file's namespace (`namespace .X;` relative to the folder's namespace, `namespace global.A.B;` absolute), or a nested block: `namespace .X { … }`."],
    "settings": ["own", "Settings for this folder and the ones below it, in a scope.tsp: templates.naming, namespaces.fileLevel."],
    "after": ["construction, stage 3", "Runs once every field is set. A trait's after blocks run first, in `uses` order, then the class's own."],
    "constructor": ["construction, stage 1", "Runs first, with the parameters. `return { name = value }` sets fields or gives names the field initializers read."],
    "protected": ["C#, PHP", "Seen by the class and its subclasses."],
    "group": ["HLSL swizzles, made general", "Names several fields as one: read and written together, as a tuple. `x.(a, b)` makes one where it is used."],
    "@swizzle": ["HLSL, GLSL", "A preset: adds a group for every arrangement of one to four of its letters (p.rgb, p.bgr, p.rgba). Built in for now; the prelude shows it as a comptime function."],
    "@componentwise": ["HLSL, NumPy broadcasting, made explicit", "A preset: per-component operators for a type, a group or a function. A scalar applies to each component; two groups of one size pair up."],
    "@name": ["comptime", "Names a declaration a comptime for generates. The name is real to the tools: hover shows the expansion."],
    "@user": ["who decided what", "The decided design. Agents may propose a change, never make one. Shown as a teal margin."],
    "@agent": ["who decided what", "Filled in by an agent, open for agents to rewrite. Shown as an orange margin. Retag @user to accept it."],
    "template": ["PHP", "A template file (<name>.<ext>.tspx: reminder.md.tspx): text by default, ${expr} prints, <? … ?> holds TSP code. It compiles to a typed function returning str."],
    "params": ["template files", "On a template's first line: its typed inputs. The file compiles to a function taking them."],
    "workgroup": ["HLSL groupshared", "Memory shared by one GPU workgroup's threads."],
    "storage": ["WGSL", "A GPU buffer binding. `mut` makes it writable."],
    "uniform": ["WGSL", "A small read-only GPU binding, the same for every thread."],
    "module": ["", "With @shader: code checked against what a GPU can run, compiled to WGSL."],
    "await": ["TS", "Waits for a Promise, a Task, or a Mutex lock."],
    "many": ["T | T[] arguments", "Takes one value or a list; the body always sees a list."],
    "registry": ["plugin lists, factories", "Every class registered with @register for this base, built at compile time."],
    "reflect": ["C#", "The type's description at runtime: fields, attributes, name."],
    "nameof": ["C#", "The name as a string, checked: a rename can't leave it stale."],
    "getattr": ["Python", "A member by name. With a plain string the result is optional."],
    "???": ["Haskell, Idris typed holes", "Code still to write. The checker says what type goes here."],
    "|>": ["F#, Elixir", "Passes the left value to the function on the right. `_` marks where."],
    "//": ["Python", "Floor division: an int result. Comments are /* */ only, so // is free for it."],
    "**": ["Python", "Power."],
    "<?": ["PHP", "Enters another language (<?python, <?rust, <?sql…); `?>` comes back. The TSP side states the types."],
    "<? ?>": ["PHP", "In a template: TSP code inside text. A tag on a line of its own leaves no trace; + keeps the whitespace on its side, - removes it up to the text."],
    "${": ["JS template literals", "Prints a value, escaped for the file's language. ${raw(x)} doesn't escape."],
    "for": ["Python", "for x in xs { … }, for k, v in d.items() { … }: the same as in comprehensions."],
    "struct": ["C, Zig", "A value with a fixed layout: every field has a fixed size, so its size and bytes are known when compiling."],
    "None": ["Rust Option", "The one empty value: ?T is Some(value) or None. JS's null and undefined are gone."],
    "Some": ["Rust Option", "An optional with a value in it. Read it with orelse, ?., `is Some(x)` or a switch."],
    "not": ["Python", "In `x not in xs` only. Logic uses &&, || and !."],
    "is": ["Python, C# patterns", "Compares values, everywhere: `x is None`, `pay is Payment.Wire`, `a is (i, \"a\")`, one of several with `pay is .Card | .Ach`; `let` binds: `pay is Payment.Card(let n)`. A nested enum group tests membership: `e is Event.Group`. A type check is `typeof x is T`, or a typed binding: `shape is let c: Circle`."],
    "labelof": ["GCC computed goto", "The type of a function's labels: `goto (next)` jumps to one picked at runtime."],
    "methodof": ["own", "The names of a type's methods: getattr with one is checked like a normal call. Names only: a method's type is typeof T.m."],
    "typeof": ["TS", "The type of a value, a function or a method: typeof price, typeof Checkout.submit. `typeof x is T` is the type check: true when x's type is T or extends, implements or uses it."],
    "ref": ["C#", "Passed by reference, written at both ends: `function move(ref p: Point)`, `move(ref a)`. The function changes the caller's value. Only copyable types (numbers, bool, str, tuples, structs) need it: they are copied when passed otherwise."],
    "global": ["C# global::", "global.A.B: a name absolute from the root namespace, whatever is in scope."],
    "fieldof": ["own", "The names of a type's fields: setattr with one is checked against that field's type."],
    "date": ["Temporal, SQL", "A date literal: one value of type date, not a subtraction."],
    "do": ["Rust blocks", "`do { …; v }` makes a block a value: its last line without ; is the value."],
    "@register": ["factories", "Adds the class to its base's registry under a key. Duplicate keys don't compile."],
    "@table": ["C# attributes", "Maps the record to a SQL table. Reflection reads it: the schema is the type."],
    "@search": ["search engines", "A search index for the record (Meilisearch, Elasticsearch…): @searchable, @filterable, @sortable, @vector fields."],
    "@document": ["document stores", "A collection of documents for the record (MongoDB, DynamoDB…): @key, @embedded, @index."],
    "@wide": ["wide-column stores", "A wide-column table for the record (Cassandra, Bigtable…): @partition, @cluster(order)."],
    "@cache": ["key-value stores", "A keyed value in Redis or Valkey, with @ttl(duration)."],
    "@unique": ["SQL", "A second key: unique, with its own typed lookup (by)."],
    "@index": ["SQL", "An index with no uniqueness."],
    "@partition": ["Cassandra", "Which node holds the row."],
    "@cluster": ["Cassandra", "The order of rows within a partition."],
    "@packed": ["Zig packed structs", "Lays the struct out bit by bit with no padding: u3 takes 3 bits. The first field takes the lowest bits. T.fromBits(n) and x.toBits() convert to and from the unsigned integer of its exact size."],
    "@": ["Python's matrix operator", "The matrix product on matrices and vectors; the dot product on two vectors, or two tuples of one length: (r, g, b) @ (54, 183, 19) is r * 54 + g * 183 + b * 19."],
    "fromBits": ["Zig @bitCast", "Reads a @packed struct from the unsigned integer of its exact size (a u32 for 32 bits): shifts and masks, nothing stored. Another integer type is a compile error."],
    "toBits": ["Zig @bitCast", "A @packed struct as the unsigned integer of its exact size: the first field in the lowest bits."],
    "@flags": ["C# [Flags]", "An enum whose members combine as bits."],
    "@key": ["C# attributes", "The primary key column."],
    "@trace": ["sequence", "Logs each label or stage as it is entered."],
    "@shader": ["HLSL, WGSL", "A shader module in TSP."],
    "@vertex": ["WGSL", "A vertex stage entry point."],
    "@fragment": ["WGSL", "A fragment stage entry point."],
    "@main": ["C's main", "Where the program starts: sugar over std.cli. Its parameters are read as std.cli.parse reads a record of them (required ones positional, the rest --name value, an enum with data subcommands, the doc comments --help), and the return is the exit status."],
    "@short": ["std.cli", "A one-letter name for an option as well: @short(\"o\") out is -o and --out."],
    "@env": ["std.cli", "Read from this environment variable when the command line doesn't give it, before the default."],
    "@flag": ["std.cli", "A bool given by its name alone: --verbose. False until given."],
    "@positional": ["std.cli", "Given by position though it has a default: an optional positional, after the required ones."],
    "@choices": ["std.cli", "The values a str option takes, where an enum doesn't already say them."],
    "@compute": ["WGSL, Unity #pragma kernel", "A compute entry point."],
    "@workgroup": ["Unity [numthreads]", "Threads per workgroup."],
    "@binding": ["WGSL", "The binding slot."],
    "@group": ["WGSL", "The bind group."],
    "@location": ["WGSL", "A stage input or output slot."],
    "@builtin": ["WGSL", "A value the GPU provides: position, ids, instance."],
    "panic": ["Zig, Rust", "Stops the program for a broken invariant: a bug, never an ordinary error. catch doesn't catch it."],
    "matching": ["own", "methodof T matching \"check*\": the union of what * stands for in T's method names."],

    "lazy": ["C# Lazy<T>, Python cached_property", "A field worked out on first read, then kept. Not stored, parsed or compared."],
    "abstract": ["C#, PHP", "A member with no body: every class that uses the trait, or extends the class, writes it."],
    "fold": ["F#, Python reduce", "Reduces a list or stream. With an enum-keyed object of reducers, picks one per item's member."],
    "merge": ["layered configs, sorted-stream merges", "One name, overloaded: merge(base, *layers) merges records or dicts field by field, all the way down; merge(a, b, by = key) joins sorted streams or lists into one. Two lists with no by = fit neither."],
    "patch": ["layered configs", "patch<T>: T with every field optional, all the way down. What one layer of settings is."],
    "@around": ["AOP around advice", "For code you don't own: wraps a named method or function for every call; `original` still runs it. Woven when compiling. Your own code takes @wrap instead."],
    "@wrap": ["Python decorators", "Wraps this function in a wrapper: a plain function that takes the original and returns one of its type. Several apply in the order written, the first outermost."],
    "@sample": ["example implementations", "An example implementation: docs, tests and the editor see it; production builds leave it out."],
    "@discover": ["plugin folders", "Fills a registry from the files a glob matches, each registered under its file's name."],
    "@order": ["plugin load order", "Where an entry loads: lowest first. after = [...] on @register puts it after named entries."],
    "@export": ["schema codegen, the other way", "Writes the record or enum into another layer's schema: GraphQL, JSON Schema, OpenAPI, protobuf, TS."],
    "@json": ["serde's tagged enums", "How a data-carrying enum is stored: one JSON object under its tag (\"kind\" unless named)."],
    "@version": ["versioned stored settings", "The record's version. parse migrates older stored versions up with migrate."],
    "@attribute": ["C# attributes", "Declares an attribute: a record, whose arguments are typed and reflect returns, or a comptime function, a preset that edits the declaration it sits on."],
  };

  // attributes whose arguments are names to follow (a wrapper, a target), not data
  const WRAPPING = new Set(["@wrap", "@around"]);

  // The built-ins with overloads, declared as any overloads are, so hover and go to definition reach the one a call
  // resolves to. Analysed as one more file, after the project's.
  const PRELUDE_PATH = "builtin/prelude.tsp";
  const PRELUDE = [
    "/* The built-in functions that have overloads: a call picks one by its arguments. */",
    "",
    "/** The deep merge of layered settings: later layers win, field by field, all the way down. A list, a set or a plain value is replaced whole. */",
    "function merge<T extends record>(base: T, *layers: patch<T>): T { ??? }",
    "",
    "/** The deep merge of dicts: a key a layer leaves out keeps the value below it, and nested records and dicts merge in turn. */",
    "function merge<K, V>(base: dict[K, V], *layers: dict[K, V]): dict[K, V] { ??? }",
    "",
    "/** The sorted merge: sources each sorted by `by`, joined into one sorted stream. On a tie the earlier source goes first. */",
    "function merge<T, K>(*sources: stream<T> | list[T], by: (item: T) => K): stream<T> { ??? }",
    "",
  ].join("\n");

  // The standard library the browser knows: std.cli, which @main is sugar over (the spec's Program entry). A file of its
  // own and a scope of its own, so its parse and help never join a project's overloads or answer a bare name; @main
  // and `std.cli.X` reach it by name.
  const STD_CLI_PATH = "builtin/std/cli.tsp";
  const STD_CLI = [
    "/* std.cli: the command line, read into a typed value. @main is sugar over it (the spec's Program entry). */",
    "namespace std.cli;",
    "",
    "/**",
    " * Reads the command line into a T, from T's declaration alone: a record's fields are its arguments and options,",
    " * an enum with data its subcommands, the doc comments its --help. One that doesn't read is a CliError with the usage.",
    " */",
    "function parse<T>(argv: list[str]): !T { ??? }",
    "",
    "/** The --help text for T: the usage line, its doc comment, then each argument, option and subcommand. */",
    "function help<T>(): str { ??? }",
    "",
    "/** A return as the exit status: an error's message printed and 1; a uint as the code; void 0; anything else printed and 0. */",
    "function status<T>(result: !T): uint { ??? }",
    "",
    "/** A command line that didn't read: the reason and the usage printed, and 2. */",
    "function fail(e: CliError): uint { ??? }",
    "",
    "/** What was wrong with a command line, and the usage to show with it. */",
    "record CliError(reason: str, usage: str);",
    "",
    "/**",
    " * Where the program starts. A preset: it reads the command line as parse reads a record of the function's",
    " * parameters, calls the function with them, and exits with what it returns.",
    " */",
    "@attribute",
    "comptime function main(f: function) {",
    "    ??? \"record Args of f's parameters; start(argv) = parse<Args>(argv) catch |e| return fail(e), then f(**args) |> status\"",
    "}",
    "",
    "/** A one-letter name as well: -o for --out. */",
    "@attribute record short(letter: str);",
    "",
    "/** Read from this environment variable when the command line doesn't give it, before the default. */",
    "@attribute record env(name: str);",
    "",
    "/** A bool given by its name alone: --verbose. False until given. */",
    "@attribute record flag();",
    "",
    "/** Given by position though it has a default: an optional positional, after the required ones. */",
    "@attribute record positional();",
    "",
    "/** The values a str takes, where an enum doesn't already say them. */",
    "@attribute record choices(*values: str);",
    "",
  ].join("\n");

  // a type's text from its tokens: `dict[K, V]`, `stream<T> | list[T]`, `(item: T) => K`
  function typeText(vals) {
    let out = "";
    for (const v of vals) {
      if (out && (/^[\w$?(]/.test(v) && /[\w$>\])]$/.test(out) || ["|", "=>", "&"].includes(v) || /[,:|&]$|=>$/.test(out))) out += " ";
      out += v;
    }
    return out;
  }

  function isIdStart(c) { return /[A-Za-z_$]/.test(c); }
  function isId(c) { return /[\w$]/.test(c); }
  const OPS = ["???", "//=", "//", "|>", "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "**", "~/", "+=", "-=", "*=",
    "/=", "<<", ">>", "...", "..=", "..", "->", "::"];

  // A tag that opens another language or a TSP island: `<?`, `<??` (holds a shorter `?>`), an optional
  // whitespace mark (`+`, `-`), then a language name (`python`), `tsp`, `=` (print, the older form) or nothing.
  // `list<?int>` is no tag: a name must be followed by a space, and a bare `<?` by a space or a mark.
  const TAG_OPEN = /^<(\?+)([+-]?)(?:(=)|([a-z][a-z0-9]*)(?=\s)|(?=[\s+-]))/;
  function tagAt(src, i) {
    if (!src.startsWith("<?", i)) return null;
    const m = TAG_OPEN.exec(src.slice(i, i + 40));
    if (!m) return null;
    const lang = m[3] || (m[4] && m[4] !== "tsp" ? m[4] : "tsp");
    return { text: m[0], lang: m[3] ? "=" : lang, close: m[1] + ">" };
  }
  // the close of a tag at i: `?>`, or with a whitespace mark, `+?>` / `-?>`
  function closeAt(src, i, close) {
    if (src.startsWith(close, i)) return close;
    if ((src[i] === "+" || src[i] === "-") && src.startsWith(close, i + 1)) return src[i] + close;
    return null;
  }

  const NOT_JSX = new Error("not JSX");

  // Tokenize TSP code. Stops at the end, or where `stop` says (an unmatched `}`, a tag's close).
  function tokenize(src, mode, lang) {
    if (mode === "template") return tokenizeTemplate(src);
    if (mode === "feature") return tokenizeFeature(src);
    if (mode === "source") return tokenizeSource(src, lang || "");
    return tokenizeFrom(src, 0, {}).toks;
  }

  function tokenizeFrom(src, start, stop) {
    const toks = [];
    let i = start;
    const push = (t, v, extra) => { const tok = Object.assign({ t, v, s: i }, extra || {}); toks.push(tok); i += v.length; return tok; };

    function foreignBody(lang, close) {
      let end = src.indexOf(close, i);
      let stopAt = end < 0 ? src.length : end;
      if (end > 0 && (src[end - 1] === "+" || src[end - 1] === "-") && end - 1 >= i) stopAt = end - 1;
      const body = src.slice(i, stopAt);
      const base = i;
      for (const ft of tokenizeForeign(body, lang)) { ft.s += base; ft.lang = lang; toks.push(ft); }
      i = stopAt;
      if (end >= 0) push("tag", src.slice(stopAt, end + close.length), { lang });
    }

    function island(tag) { // a `<? … ?>` inside code: TSP or another language
      push("tag", tag.text, { lang: tag.lang, tmpl: !!stop.template });
      if (tag.lang === "tsp" || tag.lang === "=") {
        code(false, tag.close);
        const c = closeAt(src, i, tag.close);
        if (c) push("tag", c, { lang: tag.lang, tmpl: !!stop.template });
      } else foreignBody(tag.lang, tag.close);
    }

    // returns when it meets an unmatched `}` (if stopBrace), the tag close `stopTag`, or the end
    function code(stopBrace, stopTag) {
      let depth = 0;
      while (i < src.length) {
        const c = src[i];
        if (stopTag && closeAt(src, i, stopTag)) return;
        if (c === "\n") { push("nl", "\n"); continue; }
        if (/\s/.test(c)) { push("ws", /^[ \t\r\f\v]+/.exec(src.slice(i, i + 400))[0]); continue; }
        if (src.startsWith("/**", i) && !src.startsWith("/**/", i)) { const e = src.indexOf("*/", i + 3); push("doc", src.slice(i, e < 0 ? src.length : e + 2)); continue; }
        if (src.startsWith("/*", i)) { const e = src.indexOf("*/", i + 2); push("com", src.slice(i, e < 0 ? src.length : e + 2)); continue; }
        if (c === "<") {
          const tag = tagAt(src, i); if (tag) { island(tag); continue; }
          if (jsxPosition() && jsx()) continue;
        }
        if (c === '"' || c === "'") { push("str", /^(["'])(?:\\.|(?!\1)[^\\\n])*\1?/.exec(src.slice(i, i + 4000))[0]); continue; }
        if (c === "`") { backtick(); continue; }
        if (/[0-9]/.test(c)) {
          const date = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?(?![\w.])/.exec(src.slice(i, i + 40));
          if (date && !/[\w.]/.test(src[i - 1] || "")) { push("num", date[0], { date: true }); continue; }
        }
        if (/[0-9]/.test(c)) { push("num", /^(0x[0-9a-fA-F_]+|0b[01_]+|[0-9][0-9_]*(\.[0-9][0-9_]*)?([eE][+-]?[0-9]+)?)/.exec(src.slice(i, i + 80))[0]); continue; }
        if (c === "@" && isIdStart(src[i + 1] || "")) { push("attr", /^@[A-Za-z_]\w*/.exec(src.slice(i, i + 80))[0]); continue; }
        if (isIdStart(c)) {
          const w = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 200))[0];
          const rest = src.slice(i + w.length, i + w.length + 200);
          const afterDot = src[i - 1] === "." && src[i - 2] !== ".";       // a member's name is never a keyword
          const lineStart = /(^|\n)[ \t]*$/.test(src.slice(Math.max(0, i - 200), i));
          const prevSig = toks.filter(x => x.t !== "ws" && x.t !== "nl" && x.t !== "com" && x.t !== "doc").pop();
          const contextual = (["after", "constructor", "settings"].includes(w) && lineStart && /^\s*\{/.test(rest))
            || (w === "global" && !afterDot && /^\.[A-Za-z_$]/.test(rest))                                    // global.A.B: from the root
            || (w === "ref" && !afterDot && /^\s+[A-Za-z_$][\w$.]*\s*[:,)[]/.test(rest) && prevSig && prevSig.t === "punc" && ["(", ","].includes(prevSig.v))   // ref p: T, f(ref a)
            || (w === "lazy" && /^\s+[A-Za-z_$]/.test(rest)) || (w === "matching" && /^\s+["'`]/.test(rest))
            || (w === "none" && lineStart && /^\s+[A-Z]/.test(rest)) || (w === "group" && /^\s+[A-Za-z_$][\w$]*\s*=\s*\(/.test(rest)) || (w === "namespace" && lineStart && /^\s+\.{0,2}[A-Za-z_$]/.test(rest));
          // a keyword where a name fits: before `:` or `?:` (a field, a parameter, a key), `=` (an assignment), `.` (a
          // member), or right after `let` / `const`
          const prev = prevSig;
          const asName = KEYWORDS.has(w) && !RESERVED.has(w) && (/^\??\s*:(?!:)(?!\s*\{)/.test(rest) || /^\s*=(?![=>])/.test(rest)
            || /^\.(?![.\d])/.test(rest) || (prev && prev.t === "kw" && (prev.v === "let" || prev.v === "const")));
          push(!afterDot && (w === "global" ? contextual : !asName && (KEYWORDS.has(w) || contextual || (w === "error" && rest[0] === "."))) ? "kw" : "id", w);
          continue;
        }
        if (c === "{" || c === "(" || c === "[") { depth++; push("punc", c); continue; }
        if (c === "}" || c === ")" || c === "]") {
          if (c === "}" && depth === 0 && stopBrace) return;
          depth--; push("punc", c); continue;
        }
        if (src.startsWith("...", i) && isIdStart(src[i + 3] || "") && !endsOperand()) { push("punc", "..."); continue; }   // ...Name: two up (TSP spreads with *)
        if (src.startsWith("..", i) && !src.startsWith("...", i) && isIdStart(src[i + 2] || "") && !endsOperand()) { push("punc", ".."); continue; }   // ..Name: the parent namespace
        const op = OPS.find(o => src.startsWith(o, i));
        if (op) { push(op === "???" ? "hole" : "op", op); continue; }
        push(/[;,.:]/.test(c) ? "punc" : "op", c);
      }
    }

    // whether the last token ends an operand, so `..` after it is a range (`0..n`) rather than the parent namespace
    function endsOperand() {
      for (let k = toks.length - 1; k >= 0; k--) {
        const t = toks[k];
        if (["ws", "nl", "com", "doc"].includes(t.t)) continue;
        return t.t === "id" || t.t === "num" || t.t === "str" || (t.t === "punc" && ")]}".includes(t.v));
      }
      return false;
    }

    // JSX, as TSX parses it: `<Name …>` where an expression can start. Anything that doesn't parse as an
    // element (a generic arrow `<T,>(x) => …`, a comparison) is rewound and read as code.
    function jsxPosition() {
      for (let k = toks.length - 1; k >= 0; k--) {
        const t = toks[k];
        if (["ws", "nl", "com", "doc"].includes(t.t)) continue;
        if (t.t === "punc") return "([{,;:".includes(t.v);
        if (t.t === "op") return ["=", "=>", "&&", "||", "??", "|>", "!", "?"].includes(t.v);
        if (t.t === "kw") return ["return", "yield", "else", "do", "orelse"].includes(t.v);
        if (t.t === "jsx") return false;
        return t.t === "tag" || t.t === "interp";
      }
      return true;
    }
    function jsx() {
      const keep = toks.length, from = i;
      try { element(); return true; } catch (e) {
        if (e !== NOT_JSX) throw e;
        toks.length = keep; i = from; return false;
      }
    }
    const NAME = /^[A-Za-z_$][\w$.:-]*/;
    function jname() { const m = NAME.exec(src.slice(i, i + 200)); if (!m) return false; push(/^[A-Z]/.test(m[0]) || m[0].includes(".") ? "id" : "jtag", m[0]); return true; }
    function space() { while (i < src.length && /\s/.test(src[i])) { if (src[i] === "\n") push("nl", "\n"); else push("ws", /^[ \t\r]+/.exec(src.slice(i, i + 400))[0]); } }
    function container() { push("punc", "{"); code(true, null); if (src[i] !== "}") throw NOT_JSX; push("punc", "}"); }
    function element() {
      push("jsx", "<");
      const named = jname();
      for (;;) {
        space();
        if (src.startsWith("/>", i)) { push("jsx", "/>"); return; }
        if (src[i] === ">") { push("jsx", ">"); break; }
        if (!named) throw NOT_JSX;
        if (src[i] === "{") { container(); continue; }
        const m = /^[A-Za-z_$][\w$:-]*/.exec(src.slice(i, i + 200));
        if (!m) throw NOT_JSX;
        push("jattr", m[0]);
        space();
        if (src[i] !== "=") continue;
        push("op", "="); space();
        if (src[i] === '"' || src[i] === "'") { const q = src[i]; const e = src.indexOf(q, i + 1); if (e < 0) throw NOT_JSX; push("str", src.slice(i, e + 1)); }
        else if (src[i] === "{") container();
        else throw NOT_JSX;
      }
      for (;;) { // children
        if (i >= src.length) throw NOT_JSX;
        if (src.startsWith("</", i)) {
          push("jsx", "</"); jname(); space();
          if (src[i] !== ">") throw NOT_JSX;
          push("jsx", ">"); return;
        }
        if (src[i] === "<") { element(); continue; }
        if (src[i] === "{") { container(); continue; }
        const m = /^[^<{\n]+|^\n/.exec(src.slice(i, i + 4000));
        push(m[0] === "\n" ? "nl" : "text", m[0]);
      }
    }

    function backtick() { // `text ${expr} text`
      let begin = i; i++;
      const flush = to => { if (to > begin) { const save = i; i = begin; push("str", src.slice(begin, to)); i = save; } };
      while (i < src.length) {
        if (src[i] === "\\") { i += 2; continue; }
        if (src[i] === "`") { i++; break; }
        if (src.startsWith("${", i)) {
          flush(i);
          push("interp", "${");
          code(true, null);
          if (src[i] === "}") push("interp", "}");
          begin = i; continue;
        }
        i++;
      }
      flush(Math.min(i, src.length));
    }

    if (stop.island) island(stop.island);
    else if (stop.interp) { push("interp", "${"); code(true, null); if (src[i] === "}") push("interp", "}"); }
    else code(false, null);
    return { toks, end: i };
  }

  // A template file (`<name>.<ext>.tspx`): text, with `${expr}` and `<? … ?>` holding TSP.
  // `\${` and `\<?` are literal text.
  function tokenizeTemplate(src) {
    const out = [];
    let i = 0, textFrom = 0;
    const flushText = to => {
      for (const part of src.slice(textFrom, to).split(/(\n)/)) {
        if (!part) continue;
        out.push({ t: part === "\n" ? "nl" : "text", v: part, s: textFrom }); textFrom += part.length;
      }
    };
    while (i < src.length) {
      const c = src[i];
      if (c === "\\" && (src.startsWith("${", i + 1) || src.startsWith("<?", i + 1))) { i += 3; continue; }
      let r = null;
      if (c === "$" && src[i + 1] === "{") r = tokenizeFrom(src, i, { interp: true, template: true });
      else if (c === "<") { const tag = tagAt(src, i); if (tag) r = tokenizeFrom(src, i, { island: tag, template: true }); }
      if (!r) { i++; continue; }
      flushText(i);
      for (const tk of r.toks) { tk.tmpl = true; out.push(tk); }
      i = textFrom = r.end;
    }
    flushText(src.length);
    return out;
  }

  // A Gherkin feature file: keywords, tags, comments, strings, tables and <placeholders>, the rest plain.
  function tokenizeFeature(src) {
    const out = []; let s = 0;
    for (const line of src.split(/(\n)/)) {
      if (line === "\n") { out.push({ t: "nl", v: line, s }); s++; continue; }
      let i = 0;
      const push = (t, v) => { if (v) out.push({ t, v, s: s + i }); i += v.length; };
      push("ws", /^[ \t\r]*/.exec(line)[0]);
      const rest = line.slice(i);
      if (rest.startsWith("#")) { push("com", rest); s += line.length; continue; }
      const kw = GHERKIN_KW.find(k => rest.startsWith(k));
      if (kw) {
        push("kw", kw.trimEnd());
        if (kw.endsWith(":")) { push("ws", /^[ \t]*/.exec(line.slice(i))[0]); push("title", line.slice(i)); s += line.length; continue; }
      }
      while (i < line.length) {
        const r = line.slice(i); let m;
        if ((m = /^@[\w-]+/.exec(r)) && (i === 0 || /\s/.test(line[i - 1]))) push("gtag", m[0]);
        else if ((m = /^"(?:\\.|[^"\\])*"?/.exec(r))) push("str", m[0]);
        else if ((m = /^<[^<>\s][^<>]*>/.exec(r))) push("hole", m[0]);
        else if ((m = /^-?\d[\d.,]*/.exec(r)) && (i === 0 || !/\w/.test(line[i - 1]))) push("num", m[0]);
        else if (r[0] === "|") push("punc", "|");
        else push("text", /^[^@"<|\d]+|^./.exec(r)[0]);
      }
      s += line.length;
    }
    return out;
  }

  // A whole file in another language: the same lexer as a `<?lang ?>` body, with the file's own language table.
  // Its tokens carry `src` (the language), never `foreign`: the file isn't an island inside TSP.
  function tokenizeSource(src, lang) {
    if (!lang) return src.split(/(\n)/).filter(Boolean).map(v => ({ t: v === "\n" ? "nl" : "text", v }))
      .map((t, k, a) => Object.assign(t, { s: a.slice(0, k).reduce((n, x) => n + x.v.length, 0), src: "text" }));
    return tokenizeForeign(src, lang, SOURCE[lang]).map(t => { delete t.foreign; t.src = lang; return t; });
  }

  function tokenizeForeign(body, lang, table) {
    const L = table || FOREIGN[lang] || FOREIGN_DEFAULT;
    const out = []; let i = 0;
    while (i < body.length) {
      const r = body.slice(i, i + 4000); let m, t;
      if (r[0] === "\n") { m = "\n"; t = "nl"; }
      else if ((m = /^[ \t\r]+/.exec(r))) { m = m[0]; t = "ws"; }
      else if (L.block && r.startsWith(L.block[0])) { const e = body.indexOf(L.block[1], i + L.block[0].length); m = body.slice(i, e < 0 ? body.length : e + L.block[1].length); t = "com"; }
      else if (r.startsWith(L.line) || (L.hash && r[0] === "#" && r[1] !== "[")) { m = r.split("\n")[0]; t = "com"; }
      else if (L.pre && (m = /^#[ \t]*[a-z]+/.exec(r)) && /(^|\n)[ \t]*$/.test(body.slice(Math.max(0, i - 200), i))) { m = m[0]; t = "kw"; }
      else if (L.backtick && r[0] === "`") { const e = body.indexOf("`", i + 1); m = body.slice(i, e < 0 ? body.length : e + 1); t = "str"; }
      else if ((m = /^@[A-Za-z_][\w.]*/.exec(r)) && table) { m = m[0]; t = "attr"; }
      else if (L.dollar && (m = /^\$[A-Za-z_]\w*/.exec(r))) { m = m[0]; t = m === "$this" ? "kw" : "id"; }
      else if (L === FOREIGN.python && (r.startsWith('"""') || r.startsWith("'''"))) { const q = r.slice(0, 3); const e = body.indexOf(q, i + 3); m = body.slice(i, e < 0 ? body.length : e + 3); t = "str"; }
      else if ((m = /^[rbfu$@]{0,2}(["'])(?:\\.|(?!\1)[^\\\n])*\1?/i.exec(r)) && /^[rbfu$@]{0,2}["']/i.test(r)) { m = m[0]; t = "str"; }
      else if ((m = /^[0-9][0-9_.]*/.exec(r))) { m = m[0]; t = "num"; }
      else if ((m = /^[A-Za-z_]\w*/.exec(r))) { m = m[0]; t = L.kws.has(L.nocase ? m.toLowerCase() : m) ? "kw" : "id"; }
      else if ((m = /^(::|->|=>|==|!=|<=|>=|\*\*|\/\/)/.exec(r))) { m = m[0]; t = "op"; }
      else { m = r[0]; t = /[()[\]{},.:;]/.test(m) ? "punc" : "op"; }
      out.push({ t, v: m, s: i, foreign: true }); i += m.length;
    }
    return out;
  }

  // ---------- the index ----------

  function analyse(files, opts) {
    // files: [{path, src}]. opts.prelude false leaves out the built-ins' declarations (PRELUDE).
    if (!(opts && opts.prelude === false) && !files.some(f => f.path === PRELUDE_PATH)) files = files.concat([{ path: PRELUDE_PATH, src: PRELUDE }]);
    if (!(opts && opts.prelude === false) && !files.some(f => f.path === STD_CLI_PATH)) files = files.concat([{ path: STD_CLI_PATH, src: STD_CLI }]);
    const defs = [];
    const project = { files: [], defs, byName: new Map(), FEATURES, BUILTIN_TYPES, BUILTIN_FNS };
    // opts.roots: folders that are projects of their own (a workspace of several, or the two sides of a translation).
    // A name resolves only to declarations in its own root, and the built-ins; with no roots, the files are one project.
    const roots = ((opts && opts.roots) || []).map(r => r.replace(/\/?$/, "/")).sort((a, b) => b.length - a.length);
    const scopeOf = path => (path === STD_CLI_PATH ? path : roots.find(r => path.startsWith(r)) || "");
    project.scopeOf = scopeOf;
    project.sameScope = (a, b) => a === PRELUDE_PATH || scopeOf(a) === scopeOf(b);
    project.namingOf = namingSettings(files);
    for (const f of files) {
      const kind = fileKind(f.path);
      const lang = kind === "source" ? languageOf(f.path) : "";
      const toks = tokenize(f.src, kind, lang);
      // line numbers
      let line = 1;
      for (const t of toks) { t.line = line; if (t.t === "nl") line++; else if (t.v.includes("\n")) line += t.v.split("\n").length - 1; }
      const file = { path: f.path, src: f.src, toks, kind, lang, lines: f.src.split("\n").length };
      project.files.push(file);
      if (kind === "source") { indexSource(project, file); continue; }
      indexFile(project, file);
      if (kind === "feature") indexFeature(project, file);
      indexFlows(project, file);
      indexOwners(file);
    }
    for (const d of defs) {
      if (!project.byName.has(d.name)) project.byName.set(d.name, []);
      project.byName.get(d.name).push(d);
    }
    PROJECT_FILES = new Map(project.files.map(f => [f.path, f]));
    TYPE_KINDS = new Map(defs.filter(d => !d.scope && ["record", "struct", "class", "enum", "interface", "trait", "type", "alias", "newtype"].includes(d.kind)).map(d => [d.name, d.kind]));
    indexOverloads(project);
    indexArounds(project);
    for (const file of project.files) if (file.kind === "source") resolveSource(project, file); else resolveFile(project, file);
    for (const file of project.files) if (file.kind !== "source") resolveOverloads(project, file);
    for (const file of project.files) if (file.kind !== "source") indexLayouts(project, file);
    for (const file of project.files) if (file.kind !== "source") indexViews(project, file);
    return project;
  }

  function sigIndexes(toks) {
    const sig = [];
    toks.forEach((t, k) => { if (!["ws", "nl", "com", "doc", "text"].includes(t.t)) sig.push(k); });
    return sig;
  }

  function indexFile(project, file) {
    const toks = file.toks;
    const sig = sigIndexes(toks);
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    file.sig = sig;

    // group matching over sig positions
    const match = new Map(); const stack = [];
    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if ((t.t === "punc" || t.t === "interp") && "([{".includes(t.v[t.v.length - 1]) && t.v !== "${" ) stack.push(n);
      else if (t.t === "interp" && t.v === "${") stack.push(n);
      else if ((t.t === "punc" && ")]}".includes(t.v)) || (t.t === "interp" && t.v === "}")) { const o = stack.pop(); if (o !== undefined) { match.set(o, n); match.set(n, o); } }
    }
    file.match = match;
    const enclosing = n => { // innermost open group containing n
      let best = -1;
      for (const [o, c] of match) if (o < c && o < n && c > n && o > best) best = o;
      return best;
    };
    const groupEnd = o => (o < 0 ? sig.length : match.get(o));
    const lineStart = n => { // is sig n the first significant token on its line?
      const k = sig[n]; for (let j = k - 1; j >= 0; j--) { const t = toks[j]; if (t.t === "nl") return true; if (t.t !== "ws") return false; } return true;
    };
    const memberStart = n => { // first on its line, or only attributes (and their arguments) before it
      let m = n - 1;
      while (m >= 0) {
        const x = S(m);
        if (x.t === "punc" && x.v === ")" && match.has(m) && S(match.get(m) - 1).t === "attr") { m = match.get(m) - 2; continue; }
        if (x.t === "attr") { m--; continue; }
        break;
      }
      return lineStart(m + 1);
    };
    const sigAt = new Map(sig.map((k, n) => [k, n]));
    const docFor = n => { // doc comment just above the statement starting at sig n (skipping attrs)
      let k = sig[n];
      for (let j = k - 1; j >= 0; j--) {
        const t = toks[j];
        const at = t.t === "punc" && t.v === ")" && sigAt.has(j) && match.has(sigAt.get(j)) ? match.get(sigAt.get(j)) - 1 : -1;
        if (at >= 0 && S(at).t === "attr") { j = sig[at]; continue; }   // a whole @wrap(retry(times = 3))
        if (t.t === "ws" || t.t === "nl") continue;
        if (t.t === "doc") return t.v.replace(/^\/\*\*\s?|\s*\*\/$/g, "").replace(/^\s*\* ?/gm, "").trim();
        if (t.t === "attr" || (t.t === "punc" && ")" === t.v) || t.t === "num" || t.t === "str" || (t.t === "punc" && t.v === "(")) continue;
        if (t.t === "com") { // a run of line comments directly above
          const lines = [t.v.replace(/^\/\/\s?/, "")];
          return lines.join(" ");
        }
        return "";
      }
      return "";
    };
    const containers = []; // {name, kind, open, close, def}
    const addDef = (n, kind, extra) => {
      const t = S(n);
      const d = Object.assign({ id: project.defs.length, name: t.v, kind, file: file.path, tok: sig[n], line: t.line, refs: [] }, extra || {});
      t.def = d.id; t.isDecl = true;
      project.defs.push(d);
      return d;
    };
    const stmtStart = n => { let m = n; while (m > 0 && !lineStart(m)) m--; while (m > 0 && S(m - 1).t === "attr") m--; return m; };
    // a parameter's name: after `(` or `,`, or after a `*` / `**` that follows one (`*layers`, `**opts`)
    const afterSep = q => ["(", ","].includes(S(q - 1).v) || (["*", "**"].includes(S(q - 1).v) && ["(", ","].includes(S(q - 2).v));
    // the parameters between a ( at sig `open` and its close, as a resolver needs them
    const paramList = open => {
      const close = match.get(open), out = [];
      let kwOnly = false, a = open + 1, angle = 0;
      for (let q = open + 1; q <= close; q++) {
        const x = S(q);
        if (q < close && x.t === "punc" && "([{".includes(x.v)) { q = match.get(q) || q; continue; }
        if (x.t === "op" && (x.v === "<" || x.v === ">" || x.v === ">>")) { angle = Math.max(0, angle + (x.v === "<" ? 1 : -x.v.length)); continue; }
        if (q < close && !(x.t === "punc" && x.v === "," && angle === 0)) continue;
        if (q > a) {
          let b = a, star = "", context = false;
          const attrs = [];                                      // @short("o") out: str: [{name: "@short", args: "\"o\""}]
          while (S(b).t === "attr") {
            const at = { name: S(b).v, args: null }; b++;
            if (S(b).v === "(" && match.has(b)) { const e = match.get(b); at.args = [b + 1, e]; b = e + 1; }
            attrs.push(at);
          }
          let byRef = false;
          while (S(b).t === "kw" && ["public", "private", "comptime", "mut", "context", "ref"].includes(S(b).v)) { context = context || S(b).v === "context"; byRef = byRef || S(b).v === "ref"; b++; }
          if (S(b).t === "op" && (S(b).v === "*" || S(b).v === "**")) { star = S(b).v; b++; }
          if (star === "*" && b === q) kwOnly = true;           // a bare `*`: the rest are named only
          else if (S(b).t === "id") {
            let e = b + 2, depth = 0; const ty = [];
            if (S(b + 1).v === ":") for (; e < q; e++) { const y = S(e); if (y.v === "<") depth++; if (y.v === ">") depth--; if (y.v === ">>") depth -= 2; if (depth <= 0 && y.v === "=" && y.t === "op") break; ty.push(y.v); }
            out.push({ name: S(b).v, type: typeText(ty), star, kwOnly: kwOnly && !star, optional: e < q, context, byRef, dflt: e < q ? [e + 1, q] : null, attrs });
            if (star === "*") kwOnly = true;
          }
        }
        a = q + 1;
      }
      return out;
    };
    // `<T extends record, K>` after a name at sig n: [{name, constraint}]
    const typeParamList = n => {
      if (S(n).v !== "<") return [];
      const out = []; let depth = 0, cur = null;
      for (let q = n; q < sig.length; q++) {
        const x = S(q);
        if (x.v === "<") { depth++; if (depth === 1) continue; }
        if (x.v === ">" || x.v === ">>") { depth -= x.v.length; if (depth <= 0) break; }
        if (depth === 1 && x.v === ",") { cur = null; continue; }
        if (depth === 1 && !cur && x.t === "id") { cur = { name: x.v, constraint: "" }; out.push(cur); continue; }
        if (cur && !(depth === 1 && x.t === "kw" && x.v === "extends")) cur.constraint += (cur.constraint && /\w/.test(x.v[0]) ? " " : "") + x.v;
      }
      return out;
    };
    // the @wrap(…) lines above a declaration starting at sig n, as written
    const wrapsAbove = n => {
      const out = [];
      let m = n - 1;
      while (m >= 0) {
        const x = S(m);
        if (x.t === "punc" && x.v === ")" && match.has(m) && S(match.get(m) - 1).t === "attr") {
          const at = match.get(m) - 1;
          if (S(at).v === "@wrap") out.unshift(file.src.slice(S(at).s, x.s + 1));
          m = at - 1; continue;
        }
        if (x.t === "attr") { m--; continue; }
        break;
      }
      return out;
    };

    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if (t.foreign) continue;                    // another language's code declares nothing in TSP
      const inner = enclosing(n);
      const container = containers.filter(c => c.open < n && c.close > n).sort((a, b) => b.open - a.open)[0];

      // a template's inputs: `<? params a: A, b: B ?>`; the file compiles to a function named after it
      if (file.kind === "template" && t.t === "id" && t.v === "params" && S(n - 1).t === "tag") {
        const name = templateName(file.path, project.namingOf(file.path));
        addDef(n, "template", { doc: docFor(n - 1) }).name = name;
        for (let q = n + 1; q < sig.length && S(q).t !== "tag"; q++) {
          const x = S(q);
          if ("([{".includes(x.v) && x.t === "punc") { q = match.get(q) || q; continue; }
          if (x.t === "id" && S(q + 1).v === ":" && [",", "params"].includes(S(q - 1).v)) addDef(q, "param", { scope: [n, sig.length], doc: "" });
        }
        continue;
      }
      // declarations by keyword
      if (t.t === "kw" && DECL.has(t.v)) {
        const nm = S(n + 1);
        if (t.v === "let" || t.v === "var") {
          // let a, b, *c = ...   /  let x: T = ...
          let m = n + 1; const names = [];
          while (m < sig.length) {
            const x = S(m);
            if (x.t === "id" || x.t === "kw" && x.v === "_") { names.push(m); m++; }
            else if (x.t === "op" && x.v === "*") { m++; continue; }
            else break;
            if (S(m).v === ",") { m++; continue; } break;
          }
          const scope = inner < 0 ? null : [n, groupEnd(inner)];
          for (const m2 of names) {
            if (S(m2).v === "_") continue;
            addDef(m2, scope ? "local" : t.v, { scope, doc: docFor(stmtStart(n)), owner: container && container.kind !== "function" ? container.name : undefined });
          }
          continue;
        }
        if (nm.t !== "id" && !(nm.t === "kw" && nm.v === "Self")) continue;
        const doc = docFor(stmtStart(n));
        const kind = t.v === "alias" && container && container.kind === "enum" ? "member" : t.v;   // alias Submitted = Placed
        const d = addDef(n + 1, kind, { doc, owner: container && TYPE_BODIES.includes(container.kind) ? container.name : undefined });
        d.sigLine = n;
        // generic parameters
        let m = n + 2;
        if (S(m).v === "<") {
          let depth = 0;
          for (; m < sig.length; m++) {
            const x = S(m);
            if (x.v === "<") depth++; else if (x.v === ">" || x.v === ">>") { depth -= x.v.length; if (depth <= 0) { m++; break; } }
            else if (x.t === "id" && depth === 1 && (S(m - 1).v === "<" || S(m - 1).v === "," || S(m - 1).v === "comptime")) d.typeParams = (d.typeParams || []).concat(m);
            else if (x.t === "kw" && x.v === "comptime") continue;
          }
        }
        // parameters / primary constructor fields
        let paramsOpen = S(m).v === "(" ? m : -1;
        const bodyOpenSearch = (from) => { // the { that opens the body, or -1 for `=> expr;` / `;`
          let depth = 0;
          for (let q = from; q < sig.length; q++) {
            const x = S(q);
            if (x.t === "punc" && "([".includes(x.v)) { q = match.get(q) || q; continue; }
            if (x.v === "{" && depth === 0) return { open: q, close: match.get(q) };
            if (x.v === "=>" || x.v === "=" ) { // expression body: until ; or end of enclosing group
              let r = q + 1;
              for (; r < sig.length; r++) { const y = S(r); if ("([{".includes(y.v) && y.t === "punc") { r = match.get(r) || r; continue; } if (y.v === ";" || ")]}".includes(y.v) && y.t === "punc") break; if (lineStart(r) && r > q + 1 && S(r - 1).v !== "," && !["|>", ".", "+", "orelse"].includes(y.v) && !["|>", "orelse", "=>"].includes(S(r - 1).v)) break; }
              return { open: q, close: r };
            }
            if (x.v === ";" || (lineStart(q) && q > from + 1 && x.t === "kw" && DECL.has(x.v))) return null;
            if (x.t === "tag" && x.v.startsWith("<?")) { // foreign body
              let r = q + 1; while (r < sig.length && !(S(r).t === "tag" && S(r).v.endsWith("?>"))) r++;
              return { open: q, close: r };
            }
          }
          return null;
        };
        const body = bodyOpenSearch(paramsOpen >= 0 ? match.get(paramsOpen) + 1 : m);
        if (["function", "flow"].includes(t.v)) {
          d.params = paramsOpen >= 0 ? paramList(paramsOpen) : [];
          d.generics = typeParamList(n + 2);
          const wraps = wrapsAbove(stmtStart(n));
          if (wraps.length) d.wraps = wraps;
        }
        const scopeEnd = t.v === "template" ? sig.length : body ? body.close : (paramsOpen >= 0 ? match.get(paramsOpen) : n + 1);
        if (paramsOpen >= 0) {
          const close = match.get(paramsOpen);
          for (let q = paramsOpen + 1; q < close; q++) {
            const x = S(q);
            if ("([{<".includes(x.v) && x.t === "punc") { q = match.get(q) || q; continue; }
            const prev = S(q - 1);
            // a flow's input may have no type: a type switch on it says what it takes
            const untyped = t.v === "flow" && afterSep(q) && (S(q + 1).v === "," || q + 1 === close);
            if (x.t === "id" && (untyped || (S(q + 1).v === ":" && (afterSep(q) || prev.t === "attr" || prev.v === ")" || (prev.t === "kw" && ["public", "private", "comptime", "mut", "context", "ref"].includes(prev.v)))))) {
              const isField = ["record", "struct", "class"].includes(t.v);
              addDef(q, isField ? "field" : "param", { owner: isField ? nm.v : undefined, scope: isField ? undefined : [paramsOpen, scopeEnd], doc: "",
                context: prev.v === "context" || undefined, byRef: (prev.t === "kw" && prev.v === "ref") || undefined });
            }
          }
        }
        for (const tp of d.typeParams || []) addDef(tp, "typeparam", { scope: [n, scopeEnd] });
        if (body && S(body.open).v === "{" && [...TYPE_BODIES, "sequence", "function", "template", "flow"].includes(t.v)) {
          containers.push({ name: nm.v, kind: t.v, open: body.open, close: body.close, def: d });
        } else if (body) containers.push({ name: nm.v, kind: "function", open: body.open, close: body.close, def: d });
        continue;
      }

      // members inside a type body, at the body's own depth
      if (container && [...TYPE_BODIES, "sequence"].includes(container.kind) && inner === container.open && (memberStart(n) || n === container.open + 1 || S(n - 1).v === ";" || (container.kind === "enum" && S(n - 1).v === ","))) {
        let m = n;
        while (S(m).t === "kw" && ["abstract", "static", "async", "public", "private"].includes(S(m).v)) m++;
        const x = S(m);
        if (container.kind === "enum" && x.t === "id" && ["=", "(", "", ",", "}"].includes(S(m + 1).v) || (container.kind === "enum" && x.t === "id" && lineStart(m + 1))) {
          if (S(m + 1).v === "(" && S(match.get(m + 1) + 1).v === ":") { /* method */ addDef(m, "method", { owner: container.name, doc: docFor(n) }); n = m; continue; }
          const member = addDef(m, "member", { owner: container.name, doc: docFor(n) });
          if (S(m + 1).v === "(") member.params = paramList(m + 1);
          if (S(m + 1).v === "(") { const close = match.get(m + 1); for (let q = m + 2; q < close; q++) if (S(q).t === "id" && S(q + 1).v === ":") addDef(q, "field", { owner: x.v }); }
          n = m; continue;
        }
        if (container.kind === "sequence" && x.t === "str" && S(m + 1).v === "=>") {
          const d = addDef(m, "step", { owner: container.name, doc: "" }); d.name = x.v.slice(1, -1); n = m; continue;
        }
        let gEnd = m + 1; const gParams = [];
        if (x.t === "id" && S(m + 1).v === "<") { let depth = 0; for (let q = m + 1; q < sig.length; q++) { const y = S(q); if (y.v === "<") depth++; else if (y.v === ">" || y.v === ">>") { depth -= y.v.length; if (depth <= 0) { gEnd = q + 1; break; } } else if (y.t === "id" && depth === 1 && [",", "<"].includes(S(q - 1).v)) gParams.push(q); } }
        if (x.t === "id" && gEnd > m + 1 && S(gEnd).v === "(") {
          const md = addDef(m, "method", { owner: container.name, doc: docFor(n), params: paramList(gEnd), generics: typeParamList(m + 1) });
          const wraps = wrapsAbove(n); if (wraps.length) md.wraps = wraps;
          const close = match.get(gEnd);
          for (let q = gEnd + 1; q < close; q++) if (S(q).t === "id" && S(q + 1).v === ":") addDef(q, "param", { scope: [m, close + 6] });
          for (const q of gParams) addDef(q, "typeparam", { scope: [m, close + 6] });
          n = close; continue;
        }
        if (x.t === "id" && (S(m + 1).v === "(" || S(m + 1).v === ":")) {
          const md = addDef(m, S(m + 1).v === "(" ? "method" : "field", { owner: container.name, doc: docFor(n) });
          if (S(m + 1).v === "(") {
            md.params = paramList(m + 1); md.generics = [];
            const wraps = wrapsAbove(n); if (wraps.length) md.wraps = wraps;
            const close = match.get(m + 1);
            const body = (() => { for (let q = close + 1; q < sig.length; q++) { const y = S(q); if (y.v === "{") return [q, match.get(q)]; if (y.v === "=>") { let r = q; while (r < sig.length && !lineStart(r + 1)) r++; return [q, r]; } if (lineStart(q)) return null; } return null; })();
            for (let q = m + 2; q < close; q++) if (S(q).t === "id" && S(q + 1).v === ":") addDef(q, "param", { scope: [m, body ? body[1] : close] });
          }
          n = m; continue;
        }
        if (x.t === "kw" && ["uniform", "texture", "sampler", "storage"].includes(x.v)) {
          let q = m + 1; if (S(q).v === "mut") q++;
          if (S(q).t === "id") { addDef(q, "binding", { owner: container.name, doc: docFor(n) }); n = q; continue; }
        }
        if (x.t === "kw" && x.v === "operator") {
          let q = m + 1; while (q < sig.length && S(q).v !== "(") q++;
          const close = match.get(q);
          let end = close; for (let r = close + 1; r < sig.length; r++) { const y = S(r); if (y.v === "{") { end = match.get(r); break; } if (lineStart(r)) { end = r - 1; break; } }
          for (let r = q + 1; r < close; r++) if (S(r).t === "id" && S(r + 1).v === ":") addDef(r, "param", { scope: [q, end] });
          n = close; continue;
        }
      }

      // labels: `name: {` at the start of a line
      if (t.t === "id" && lineStart(n) && S(n + 1).v === ":" && S(n + 2).v === "{") {
        addDef(n, "label", { owner: container ? container.name : undefined, scope: container ? [container.open, container.close] : null });
        continue;
      }
      // for-loop and comprehension variables: `for x in xs { … }`, `[f(x) for x in xs]`, the older `for (let x of xs)`
      if (t.t === "kw" && t.v === "for") {
        let m = n + 1; let paren = false;
        if (S(m).v === "(") { paren = ["let", "var", "const"].includes(S(m + 1).v); m += paren ? 2 : 1; }
        const vars = [];
        let guard = 0;
        while (m < sig.length && guard++ < 12 && !(S(m).v === "in" || S(m).v === "of")) { if (S(m).t === "id") vars.push(m); m++; }
        let scope;
        if (paren) { const close = match.get(n + 1); const after = close + 1; scope = [n, S(after).v === "{" ? match.get(after) : stmtEndFrom(after)]; }
        else {
          let body = -1;
          for (let q = m + 1; q < sig.length; q++) {
            const y = S(q);
            if (y.t === "punc" && "([".includes(y.v)) { q = match.get(q) || q; continue; }
            if (y.t === "punc" && y.v === "{") { body = q; break; }
            if ((y.t === "punc" && ")]};".includes(y.v)) || (y.t === "kw" && y.v === "if") || y.t === "tag") break;
          }
          scope = body >= 0 && match.has(body) ? [n, match.get(body)] : [inner, groupEnd(inner)];
        }
        for (const v of vars) addDef(v, "local", { scope });
        continue;
      }
      // lambda parameters: x => ... or (a, b) => ...
      if (t.v === "=>" && t.t === "op") {
        const isArm = container && false;
        void isArm;
        const end = lambdaEnd(n);
        if (S(n - 1).t === "id" && ["(", ",", "=", "|>", "??", "return", "=>", "[", "{"].includes(S(n - 2).v)) {
          // single param, unless this is a switch arm `pattern =>`
          if (!(lineStart(n - 1) && inner >= 0 && S(inner).v === "{")) addDef(n - 1, "param", { scope: [n - 1, end] });
        } else if (S(n - 1).v === ")" && [":", "|", "&", "<"].includes(S(match.get(n - 1) - 1).v)) {
          /* a function type, not a lambda: (str) => void */
        } else if (S(n - 1).v === ")" && S(match.get(n - 1) - 1).t !== "id" && S(match.get(n - 1) - 1).t !== "kw") {
          const o = match.get(n - 1);
          for (let q = o + 1; q < n - 1; q++) if (S(q).t === "id" && afterSep(q)) addDef(q, "param", { scope: [o, end] });
        } else if (S(n - 1).v === ")") {
          // switch arm with a pattern: Payment.Ach(routing, account) =>
          const o = match.get(n - 1);
          for (let q = o + 1; q < n - 1; q++) if (S(q).t === "id" && (S(q - 1).v === "(" || S(q - 1).v === ",")) addDef(q, "local", { scope: [o, end] });
        }
        continue;
      }
      // mapped type key: {[k in Step]: ...}
      if (t.t === "id" && S(n - 1).v === "[" && S(n + 1).v === "in" && S(n - 2).v === "{") { addDef(n, "typeparam", { scope: [n - 1, match.get(n - 1)] }); continue; }
      // switch arm guard binding: `m when ...`
      if (t.t === "id" && S(n + 1).v === "when") { addDef(n, "local", { scope: [n, lambdaEnd(n + 1)] }); continue; }
      // catch |e|
      if (t.t === "kw" && t.v === "catch" && S(n + 1).v === "|" && S(n + 2).t === "id") {
        const open = S(n + 4).v === "{" ? n + 4 : -1;
        addDef(n + 2, "local", { scope: [n, open >= 0 ? match.get(open) : n + 6] });
        continue;
      }
      // where { a = ...; } bindings
      if (t.t === "kw" && t.v === "where" && S(n + 1).v === "{") {
        const close = match.get(n + 1);
        const scope = [stmtStart(n), close];
        for (let q = n + 2; q < close; q++) {
          if ("([{".includes(S(q).v) && S(q).t === "punc") { q = match.get(q) || q; continue; }
          if (S(q).t === "id" && S(q + 1).v === "=" && (S(q - 1).v === "{" || S(q - 1).v === ";")) addDef(q, "local", { scope, doc: "" });
        }
        continue;
      }
    }
    file.containers = containers;

    function stmtEndFrom(q) { for (let r = q; r < sig.length; r++) { const y = S(r); if ("([{".includes(y.v) && y.t === "punc") { r = match.get(r) || r; continue; } if (y.v === ";") return r; } return sig.length; }
    function lambdaEnd(q) {
      for (let r = q + 1; r < sig.length; r++) {
        const y = S(r);
        if ("([{".includes(y.v) && (y.t === "punc")) { r = match.get(r) || r; continue; }
        if (y.t === "interp" && y.v === "${") { r = match.get(r) || r; continue; }
        if ((y.t === "punc" && (")]}".includes(y.v) || y.v === "," || y.v === ";")) || (y.t === "interp" && y.v === "}")) return r;
      }
      return sig.length;
    }
  }

  // ---------- flows: graphs of pipes ----------
  // The nodes of a flow's body, sig (open, close): each line `name = source |> stage |> …;`, the last with no name the
  // output. `names` are what a line may read (the flow's inputs, then each node above it). declare(n, name) is told of
  // each node's name, at sig n. [{name, output, line, tok, sources, head: [{text, reads}], stages: [{name, tok, via,
  // map, text, reads}]}]: head is the source, a tuple's parts apart; a stage's tok is where its name goes to
  function flowNodes(file, open, close, names, declare) {
    const toks = file.toks, sig = file.sig, match = file.match;
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    const c = { open, close };
    const nodes = [];
    let n = c.open + 1;
    while (n < c.close) {
      // one statement: up to `;` at this depth, or the body's end
      let e = n;
      while (e < c.close && S(e).v !== ";") { if ("([{".includes(S(e).v) && S(e).t === "punc") e = match.get(e) || e; e++; }
      if (e > n) {
        let name = null, rhs = n;
        if (S(n).t === "id" && S(n + 1).v === "=" && S(n + 2).v !== "=") {
          name = S(n).v; rhs = n + 2;
          if (declare) declare(n, name);
        }
        // split the right side on |> at depth 0
        const segs = []; let st = rhs;
        for (let q = rhs; q <= e; q++) {
          if (q === e || (S(q).v === "|>" && S(q).t === "op")) { segs.push([st, q]); st = q + 1; continue; }
          if ("([{".includes(S(q).v) && S(q).t === "punc") q = match.get(q) || q;
        }
        const idsIn = (a, b) => { const out = []; for (let q = a; q < b; q++) { const x = S(q); if (x.t === "id" && S(q - 1).v !== "." && names.has(x.v) && !out.includes(x.v)) out.push(x.v); } return out; };
        // the source as written, comments dropped and whitespace folded: what a node's card shows
        const text = (a, b) => (b <= a ? "" : file.src.slice(S(a).s, S(b - 1).s + S(b - 1).v.length).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim());
        const sources = idsIn(segs[0][0], segs[0][1]);
        // the head: one part, or a tuple's parts, each with the flow names it reads
        const head = [];
        {
          const [a, b] = segs[0];
          if (S(a).v === "(" && S(a).t === "punc" && match.get(a) === b - 1) {
            let st2 = a + 1;
            for (let q = a + 1; q <= b - 1; q++) {
              if (q === b - 1 || (S(q).v === "," && S(q).t === "punc")) { if (q > st2) head.push({ text: text(st2, q), reads: idsIn(st2, q) }); st2 = q + 1; continue; }
              if ("([{".includes(S(q).v) && S(q).t === "punc") q = match.get(q) || q;
            }
          } else if (b > a) head.push({ text: text(a, b), reads: idsIn(a, b) });
        }
        // a stage's name: a dotted one (`Header.forCount`) is named whole and goes where its last name goes
        const nameAt = q => {
          if (S(q).t !== "id") return null;
          let name0 = S(q).v, last = q;
          while (S(last + 1).v === "." && S(last + 1).t === "punc" && S(last + 2).t === "id") { last += 2; name0 += "." + S(last).v; }
          return { name: name0, last };
        };
        // an arm of a branch, sig [a, b): the stage it names, or `pass` when it is the value the pattern bound
        const arm = (label, a, b, bind) => {
          const pass = b === a + 1 && S(a).t === "id" && S(a).v === bind;
          const nm = pass ? null : nameAt(a);
          return { label, text: text(a, b), name: nm ? nm.name : null, tok: nm ? sig[nm.last] : null, reads: idsIn(a, b), pass };
        };
        // a branch stage: `if (c) { a } else { b }`, or `switch k { pattern => a, … }` (no subject: the value's own)
        const branchAt = (a, b) => {
          const x = S(a);
          if (x.t === "kw" && x.v === "if" && S(a + 1).v === "(" && match.has(a + 1)) {
            const c1 = match.get(a + 1), arms = [];
            let q = c1 + 1;
            if (!(S(q).v === "{" && match.has(q))) return null;
            arms.push(arm("then", q + 1, match.get(q))); q = match.get(q) + 1;
            if (S(q).v === "else" && S(q + 1).v === "{" && match.has(q + 1)) arms.push(arm("else", q + 2, match.get(q + 1)));
            else arms.push({ label: "else", text: "", name: null, tok: null, reads: [], pass: true });   // no else: the value passes
            const bare = c1 === a + 3 && S(a + 2).t === "id";   // a bare predicate, applied to the value
            return { kind: "if", head: text(a, c1 + 1), cond: text(a + 2, c1), condName: bare ? S(a + 2).v : null, condTok: bare ? sig[a + 2] : null, arms };
          }
          if (x.t === "kw" && x.v === "switch") {
            let o = a + 1;
            while (o < b && !(S(o).v === "{" && S(o).t === "punc")) { if ("([".includes(S(o).v) && S(o).t === "punc") o = match.get(o) || o; o++; }
            if (o >= b || !match.has(o)) return null;
            const close = match.get(o), arms = [];
            let st = o + 1;
            for (let q = o + 1; q <= close; q++) {
              if (q < close && "([{".includes(S(q).v) && S(q).t === "punc") { q = match.get(q) || q; continue; }
              if (q < close && !(S(q).v === "," && S(q).t === "punc")) continue;
              let arrow = -1;
              for (let r = st; r < q; r++) { if ("([{".includes(S(r).v) && S(r).t === "punc") { r = match.get(r) || r; continue; } if (S(r).v === "=>") { arrow = r; break; } }
              if (arrow > st) {
                // the arm's label: a typed binding (`let row: CsvRow`) by its type, any other pattern as written
                let label = text(st, arrow), bind = null;
                if (S(st).v === "let" && S(st + 1).t === "id") { bind = S(st + 1).v; if (S(st + 2).v === ":") label = text(st + 3, arrow); }
                arms.push(arm(label, arrow + 1, q, bind));
              }
              st = q + 1;
            }
            return { kind: "switch", head: text(a, o), subject: text(a + 1, o), arms };
          }
          return null;
        };
        const stages = [];
        for (const [a, b] of segs.slice(1)) {
          const branch = branchAt(a, b);
          if (branch) {
            stages.push({ name: branch.condName || null, tok: branch.condTok === undefined ? null : branch.condTok, via: null, map: false, text: branch.head, reads: idsIn(a, b), branch });
            for (const extra of idsIn(a, b)) if (!sources.includes(extra)) sources.push(extra);
            continue;
          }
          let q = a, via = null;   /* a stage function around the stage: map(f), filter(p) */
          if (S(q).t === "id" && (S(q).v === "map" || S(q).v === "filter") && S(q + 1).v === "(") { via = S(q).v; q += 2; }
          // a filter's `rest = stage`: where the items it drops go. The stage's text is the filter without it
          let rest = null, shown = null;
          if (via === "filter" && match.has(a + 1)) {
            const close = match.get(a + 1);
            for (let r = a + 2; r < close; r++) {
              if ("([{".includes(S(r).v) && S(r).t === "punc") { r = match.get(r) || r; continue; }
              if (S(r).v === "," && S(r + 1).t === "id" && S(r + 1).v === "rest" && S(r + 2).v === "=" && S(r + 2).t === "op") {
                const e = (() => { let z = r + 3; while (z < close && !(S(z).v === "," && S(z).t === "punc")) { if ("([{".includes(S(z).v) && S(z).t === "punc") z = match.get(z) || z; z++; } return z; })();
                const nm = nameAt(r + 3);
                rest = { text: text(r + 3, e), name: nm ? nm.name : null, tok: nm ? sig[nm.last] : null, reads: idsIn(r + 3, e) };
                shown = `filter(${text(a + 2, r)})`;
                break;
              }
            }
          }
          // a stage that is no name (a fan-out's group) keeps its text and has nothing to go to
          if (S(q).t !== "id") { if (b > a) stages.push({ name: null, tok: null, via: null, map: false, text: text(a, b), reads: idsIn(a, b) }); continue; }
          const { name: name0, last } = nameAt(q);
          const reads = idsIn(last + 1, b);
          const stage = { name: name0, tok: sig[last], via, map: via === "map", text: shown || text(a, b), reads };
          if (via === "filter") stage.rest = rest;   // null: the dropped items end in a stub
          stages.push(stage);
          for (const extra of idsIn(q + 1, b)) if (!sources.includes(extra)) sources.push(extra);
        }
        nodes.push({ name: name || "result", output: !name, line: S(name ? n : rhs).line, tok: sig[name ? n : rhs], sources, head, stages });
        if (name) names.add(name);
      }
      n = e + 1;
    }
    return nodes;
  }
  function indexFlows(project, file) {
    const toks = file.toks, sig = file.sig, match = file.match;
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    file.flows = [];
    for (const c of file.containers || []) {
      if (c.def.kind !== "flow") continue;
      const flowDef = c.def;
      const params = project.defs.filter(d => d.file === file.path && d.kind === "param" && d.scope && d.scope[1] === c.close)
        .map(d => ({ name: d.name, def: d, type: typeName(d) }));
      const nodes = flowNodes(file, c.open, c.close, new Set(params.map(p => p.name)), (n, name) => {
        const d = { id: project.defs.length, name, kind: "node", file: file.path, tok: sig[n], line: S(n).line, refs: [], owner: flowDef.name, scope: [c.open, c.close], doc: "" };
        S(n).def = d.id; S(n).isDecl = true; project.defs.push(d);
      });
      // an input with no type: the union of what a type switch on it accepts (docs/spec.md, Branches, filters and sources)
      for (const p of params) {
        if (p.type) continue;
        const nd = nodes.find(x => x.head.length === 1 && x.head[0].text === p.name && x.stages.length && x.stages[0].branch &&
          x.stages[0].branch.kind === "switch" && !x.stages[0].branch.subject);
        if (nd) { p.type = nd.stages[0].branch.arms.map(a => a.label).join(" | "); p.inferred = true; p.def.inferredType = p.type; }
      }
      file.flows.push({ name: flowDef.name, def: flowDef, doc: flowDef.doc, line: flowDef.line, params: params.filter(p => !p.def.context), nodes });
    }
    function typeName(d) {
      const k = sig.indexOf(d.tok);
      // the type as written, up to the parameter's end: `list[Lease]`, `date`, `!Report`
      if (S(k + 1).v !== ":") return "";
      let q = k + 2;
      for (; q < sig.length; q++) {
        const x = S(q);
        if (x.t === "punc" && "([{".includes(x.v)) { q = match.get(q) || q; continue; }
        if (x.v === "," || x.v === ")" || x.v === "=" || x.v === ";") break;
      }
      return q > k + 2 ? file.src.slice(S(k + 2).s, S(q - 1).s + S(q - 1).v.length).replace(/\s+/g, " ").trim() : "";
    }
  }

  // ---------- overloads: one name, several bodies ----------
  // Functions of one name at the top level, or methods of one name in one type, are overloads of each other.
  function indexOverloads(project) {
    // Top-level functions overload within their file: two files' functions of one name are two functions. The
    // built-ins' overloads join every set of their name.
    const sets = new Map(), builtins = new Map();
    for (const d of project.defs) {
      if (!((d.kind === "function" && !d.scope) || d.kind === "method") || !d.params) continue;
      if (d.file === PRELUDE_PATH) { if (!builtins.has(d.name)) builtins.set(d.name, []); builtins.get(d.name).push(d.id); continue; }
      const key = `${d.kind} ${d.owner || ""} ${d.name} ${d.owner ? project.scopeOf(d.file) : d.file}`;
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(d.id);
    }
    const all = [...sets.entries()].map(([key, ids]) => (key.startsWith("function ") ? ids.concat(builtins.get(project.defs[ids[0]].name) || []) : ids));
    for (const [name, ids] of builtins) if (![...sets.keys()].some(k => k.startsWith("function ") && project.defs[sets.get(k)[0]].name === name)) all.push(ids);
    for (const ids of all) if (ids.length > 1) for (const id of ids) if (!project.defs[id].overloads || project.defs[id].file !== PRELUDE_PATH) project.defs[id].overloads = ids;
  }

  // `@around(T.m)` / `@around(f)`: the wrapper's name on its target, for hover's "wrapped by"
  function indexArounds(project) {
    for (const file of project.files) {
      const toks = file.toks, sig = file.sig, match = file.match;
      const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
      for (let n = 0; n < sig.length; n++) {
        if (S(n).t !== "attr" || S(n).v !== "@around" || S(n + 1).v !== "(") continue;
        const close = match.get(n + 1);
        const path = [];
        for (let q = n + 2; q < close; q++) if (S(q).t === "id") path.push(S(q).v); else if (S(q).v !== ".") break;
        let q = close + 1;   // the declaration it sits on: past other attributes to its keyword's name
        while (q < sig.length && !(S(q).t === "kw" && DECL.has(S(q).v))) {
          if (S(q).t !== "attr" && S(q).v !== "(" && !(S(q).t === "kw" && ["async", "static", "public", "private", "comptime"].includes(S(q).v)) && S(q).v !== "export") break;
          if (S(q).v === "(") q = match.get(q) || q;
          q++;
        }
        const wrapper = S(q + 1).def !== undefined ? project.defs[S(q + 1).def] : null;
        if (!wrapper || !path.length) continue;
        const name = path[path.length - 1], owner = path.length > 1 ? path[path.length - 2] : null;
        const targets = (project.byName.get(name) || []).filter(d => project.sameScope(d.file, file.path)).filter(d => owner ? d.owner === owner && ["method", "field"].includes(d.kind)
          : !d.owner && !d.scope && d.kind === "function");
        for (const d of targets) (d.wrappedBy = d.wrappedBy || []).push({ name: wrapper.name, file: wrapper.file, line: wrapper.line, def: wrapper.id });
      }
    }
  }

  const PRIMITIVE = new Set(["int", "uint", "float", "bool", "str", "bytes", "decimal", "date", "time", "datetime", "instant",
    "duration", "uuid", "json", "list", "dict", "set", "tuple", "stream", "None", "fn"]);
  const head = ty => ty.replace(/^\?/, "").split(/[[<(]/)[0].trim();

  // An overloaded name at a call picks the overload the arguments fit, as far as a scanner can see them: their count,
  // the named ones, and the types of literals and of names declared with one. The token keeps every overload, likeliest
  // first (t.overloads), and whether only one fits (t.overloadSure).
  function resolveOverloads(project, file) {
    const toks = file.toks, sig = file.sig, match = file.match;
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if (t.isDecl || t.ref === undefined) continue;
      const first = project.defs[t.ref];
      if (!first.overloads) continue;
      const cands = first.overloads.map(id => project.defs[id]);
      let ranked, sure = false;
      if (S(n + 1).v === "(" && match.has(n + 1)) {
        const args = callArgs(n + 1);
        const scored = cands.map((d, i) => ({ d, i, score: fit(d, args) }));
        const fits = scored.filter(x => x.score !== null).sort((a, b) => b.score - a.score || (b.d === first) - (a.d === first) || a.i - b.i);
        const known = args.every(a => !a.spread && a.type);
        sure = fits.length === 1 || (fits.length > 1 && known && fits[0].score > fits[1].score);
        ranked = fits.map(x => x.d).concat(scored.filter(x => x.score === null).map(x => x.d));
        t.overloadFits = fits.length;
      } else { ranked = cands; t.overloadFits = cands.length; }
      t.overloads = ranked.map(d => d.id);
      t.overloadSure = sure;
      const pick = ranked[0];
      if (pick.id !== first.id) {
        const r = first.refs.findIndex(x => x.file === file.path && x.tok === sig[n]);
        if (r >= 0) pick.refs.push(first.refs.splice(r, 1)[0]);
        t.ref = pick.id;
      }
    }

    // the arguments of the call whose ( is at sig `open`: [{name?, spread?, type}]
    function callArgs(open) {
      const close = match.get(open), out = [];
      let a = open + 1;
      for (let q = open + 1; q <= close; q++) {
        const x = S(q);
        if (q < close && x.t === "punc" && "([{".includes(x.v)) { q = match.get(q) || q; continue; }
        if (q < close && !(x.t === "punc" && x.v === ",")) continue;
        if (q > a) {
          if (S(a).t === "op" && (S(a).v === "*" || S(a).v === "**")) out.push({ spread: S(a).v });
          else if (S(a).t === "id" && S(a + 1).v === "=" && S(a + 1).t === "op" && q > a + 2) out.push({ name: S(a).v, type: exprType(a + 2, q) });
          else out.push({ type: exprType(a, q) });
        }
        a = q + 1;
      }
      return out;
    }
    // what a scanner can tell of an expression's type, or ""
    function exprType(a, b) {
      for (let q = a; q < b; q++) { const x = S(q); if (x.t === "op" && x.v === "=>") return "fn"; if (x.t === "punc" && "([{".includes(x.v)) q = match.get(q) || q; }
      const x = S(a);
      if (b === a + 1) {
        if (x.t === "num") return x.date ? "date" : /^0[xb]|^[0-9_]+$/.test(x.v) ? "int" : "float";
        if (x.t === "str") return "str";
        if (x.t === "kw") return x.v === "true" || x.v === "false" ? "bool" : x.v === "None" ? "None" : "";
        if (x.t === "id" && x.ref !== undefined) return declaredType(project.defs[x.ref]);
        return "";
      }
      if (x.t === "str" && x.v[0] === "`" && S(b - 1).t === "str") return "str";
      if (x.t === "punc" && x.v === "[" && match.get(a) === b - 1) return "list";
      if (x.t === "id" && x.ref !== undefined && S(a + 1).v === "(" && match.get(a + 1) === b - 1) {
        const d = project.defs[x.ref];
        if (["record", "class", "struct"].includes(d.kind)) return d.name;
      }
      return "";
    }
  }

  // the type a def was declared with (`x: T`, `let x = Money(…)`, `let x = 3`), as text, or ""
  function declaredType(d) {
    if (["record", "class", "struct", "enum", "interface", "trait", "type", "alias", "newtype"].includes(d.kind)) return "";
    const file = PROJECT_FILES.get(d.file);
    if (!file) return "";
    const k = file.sig.indexOf(d.tok);
    const S = n => (n >= 0 && n < file.sig.length ? file.toks[file.sig[n]] : { t: "eof", v: "" });
    if (S(k + 1).v === ":") {
      const vals = []; let depth = 0;
      for (let n = k + 2; n < file.sig.length; n++) {
        const x = S(n);
        if (x.v === "<" || (x.t === "punc" && "([{".includes(x.v))) depth++;
        else if (x.v === ">" || (x.t === "punc" && ")]}".includes(x.v))) { if (depth === 0) break; depth--; }
        else if (depth === 0 && (x.v === "," || x.v === ";" || (x.t === "op" && x.v === "="))) break;
        vals.push(x.v);
      }
      return typeText(vals);
    }
    if (S(k + 1).v === "=" && S(k + 1).t === "op") {
      const x = S(k + 2);
      if (x.t === "num" && S(k + 3).v === ";") return x.date ? "date" : /^0[xb]|^[0-9_]+$/.test(x.v) ? "int" : "float";
      if (x.t === "str" && S(k + 3).v === ";") return "str";
      if (x.t === "id" && /^[A-Z]/.test(x.v) && S(k + 3).v === "(") return x.v;
    }
    return "";
  }
  let PROJECT_FILES = new Map();

  // How well `args` fit overload `d`: null when they can't, else a score (higher fits better).
  function fit(d, args) {
    const params = d.params.filter(p => !p.context);
    const generics = new Map((d.generics || []).map(g => [g.name, g.constraint]));
    const positional = params.filter(p => !p.kwOnly && !p.star);
    const rest = params.find(p => p.star === "*"), kwargs = params.find(p => p.star === "**");
    const spread = args.some(a => a.spread);
    const bound = new Set();
    let score = 0, pos = 0;
    for (const a of args) {
      if (a.spread) continue;
      let p;
      if (a.name) {
        p = params.find(x => x.name === a.name && !x.star);
        if (!p) { if (!kwargs) return null; continue; }
      } else {
        p = positional[pos++] || rest;
        if (!p) { if (spread) continue; return null; }
      }
      if (p !== rest) { if (bound.has(p.name)) return null; bound.add(p.name); }
      const s = typeFit(a.type, p.type, generics);
      if (s === null) return null;
      score += s;
    }
    if (!spread && params.some(p => !p.star && !p.optional && !bound.has(p.name))) return null;
    return score;
  }

  // 3 the same type, 2 the same kind or a constraint met, 1 generic or wider, 0 can't tell, -1 unlikely, null never
  function typeFit(arg, param, generics) {
    if (!arg || !param) return 0;
    const parts = param.split(/\s*\|\s*/);
    if (parts.length > 1) { const s = parts.map(p => typeFit(arg, p, generics)).filter(x => x !== null); return s.length ? Math.max(...s) : null; }
    if (param.startsWith("?")) return arg === "None" ? 2 : typeFit(arg, param.slice(1), generics);
    if (arg === "None") return null;
    if (param.startsWith("(")) return arg === "fn" ? 2 : arg && PRIMITIVE.has(head(arg)) ? null : -1;
    const sealed = k => PRIMITIVE.has(k) || ["record", "struct", "enum", "newtype"].includes(TYPE_KINDS.get(k));
    if (arg === "fn") return generics.has(head(param)) ? 1 : sealed(head(param)) ? null : -1;
    const ph = head(param), ah = head(arg);
    if (generics.has(ph)) {
      const c = generics.get(ph);
      if (!c) return 1;
      if (c === "record") { const k = TYPE_KINDS.get(ah); return k === "record" ? 2 : PRIMITIVE.has(ah) || (k && k !== "record") ? null : 0; }
      return typeFit(arg, c, new Map()) === null ? null : 1;
    }
    if (arg === param) return 3;
    if (ah === ph) return 2;
    if (ph === "many") return 1;
    if (ah === "int" && ["float", "decimal", "uint"].includes(ph)) return 1;
    if (sealed(ah) && sealed(ph)) return null;
    return -1;
  }
  let TYPE_KINDS = new Map();
  const UNKNOWN = "?enum";   // an expected type: an enum is expected, of a type a scanner can't see

  // ---------- who decided what: @user / @agent regions ----------
  function indexOwners(file) {
    const toks = file.toks, sig = file.sig, match = file.match;
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    const regions = [];
    file.tagLines = new Set(); file.dedent = new Set(); file.tagToks = new Set();
    const lineOf = n => S(n).line;
    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if (t.t !== "attr" || (t.v !== "@user" && t.v !== "@agent")) continue;
      const who = t.v.slice(1);
      let docLine = t.line;
      for (let j = sig[n] - 1; j >= 0; j--) { const x = toks[j]; if (x.t === "ws" || x.t === "nl") continue; if (x.t === "doc") docLine = x.line; break; }
      let k = n + 1, label = who === "user" ? "Decided by a person" : "Filled in by an agent";
      if (S(k).v === "(" && match.has(k)) {
        const args = []; for (let q = k + 1; q < match.get(k); q++) if (S(q).t !== "punc") args.push(S(q).v.replace(/^"|"$/g, ""));
        if (args.length) label = (who === "user" ? "Decided by a person" : "Filled in by " + args[0]) + (args.length > 1 ? " on " + args.slice(1).join("") : "");
        k = match.get(k) + 1;
      }
      // hide the tag: the whole line when the tag stands alone on it, else just its tokens
      const tagLine = t.line;
      const restOnLine = S(k).line === tagLine && k < sig.length;
      if (S(k).v === "{" && S(k).t === "punc") {
        const close = match.get(k);
        const closeLine = lineOf(close);
        regions.push({ who, label, from: tagLine, to: closeLine });
        const onlyOpen = (() => { for (let q = n - 1; q >= 0 && S(q).line === tagLine; q--) return false; return S(k + 1).line !== tagLine; })();
        const onlyClose = (S(close - 1).line !== closeLine) && (S(close + 1).line !== closeLine || close + 1 >= sig.length);
        if (onlyOpen && onlyClose) {
          file.tagLines.add(tagLine); file.tagLines.add(closeLine);
          for (let l = tagLine + 1; l < closeLine; l++) file.dedent.add(l);
        } else {
          for (let q = sig[n]; q <= sig[k]; q++) file.tagToks.add(q);
          file.tagToks.add(sig[close]);
        }
        continue;
      }
      if (restOnLine) { for (let q = sig[n]; q < sig[k]; q++) file.tagToks.add(q); }
      else {
        const alone = (() => { for (let q = n - 1; q >= 0; q--) { if (S(q).line !== tagLine) return true; return false; } return true; })();
        if (alone) file.tagLines.add(tagLine); else for (let q = sig[n]; q < sig[k]; q++) file.tagToks.add(q);
      }
      // the declaration it tags: to its body's close, or its `;`
      let q = k;
      while (S(q).t === "attr") { q++; if (S(q).v === "(" && match.has(q)) q = match.get(q) + 1; }
      let end = q;
      for (; end < sig.length; end++) {
        const x = S(end);
        if ((x.v === "(" || x.v === "[") && x.t === "punc") { end = match.get(end) || end; continue; }
        if (x.v === "{" && x.t === "punc") { end = match.get(end) || end; break; }
        if (x.v === ";") break;
        if (end > q && S(end + 1).line !== x.line && S(end + 1).t === "attr") break;
      }
      regions.push({ who, label, from: docLine, to: lineOf(Math.min(end, sig.length - 1)) });
    }
    // the bigger region first, so a block inside it wins
    regions.sort((a, b) => (b.to - b.from) - (a.to - a.from));
    file.owners = new Array(file.lines + 1).fill(null);
    for (const r of regions) for (let l = r.from; l <= r.to; l++) file.owners[l] = { who: r.who, label: r.label };
  }

  // a feature file's outline: its Feature, Rule and Scenario titles
  function indexFeature(project, file) {
    file.toks.forEach((t, k) => {
      if (t.t !== "title" || !t.v.trim()) return;
      const kw = file.toks.slice(0, k).reverse().find(x => x.t === "kw");
      const d = { id: project.defs.length, name: t.v.trim(), kind: kw && /^Feature/.test(kw.v) ? "feature" : "scenario",
        file: file.path, tok: k, line: t.line, refs: [], doc: "" };
      t.def = d.id; t.isDecl = true;
      project.defs.push(d);
    });
  }

  // a token after which `.name` is a member of what came before, not the enum shorthand
  function endsExpression(x, dot) {
    if (x.t === "id" || x.t === "num" || x.t === "str" || x.t === "hole") return true;
    // right against the dot: a name, even one spelled as a keyword (shared.log), or a generic's close (Box<T>.parse)
    if (x.s + x.v.length === dot.s && (x.t === "kw" || (x.t === "op" && (x.v === ">" || x.v === ">>")))) return true;
    if (x.t === "kw") return ["this", "Self", "None", "true", "false", "static"].includes(x.v);
    return (x.t === "punc" || x.t === "interp") && [")", "]", "}"].includes(x.v);
  }

  function resolveFile(project, file) {
    const toks = file.toks, sig = file.sig, match = file.match;
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    const fileIndexOfTok = new Map(sig.map((k, n) => [k, n]));
    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if (t.t !== "id" && !(t.t === "kw" && t.v === "this")) continue;
      if (t.isDecl) { project.defs[t.def].refs.push({ file: file.path, tok: sig[n], line: t.line, decl: true }); continue; }
      if (t.t === "kw") continue;
      const cands = (project.byName.get(t.v) || []).filter(d => project.sameScope(d.file, file.path));
      // a statement on one line that an `alias` or `import` opens: its dotted names are a path
      const inPath = (kws) => { for (let m = n - 1; m >= 0 && m > n - 60; m--) { const x = S(m); if (x.v === ";" || x.line !== t.line) return false; if (x.t === "kw" && kws.includes(x.v)) return true; } return false; };
      if (S(n + 1).v === "." && inPath(["alias", "import"])) { t.builtin = "ns"; continue; }
      if (S(n - 1).v === "." && inPath(["import"])) { t.builtin = "ns"; continue; }
      if (S(n - 1).v === "(" && S(n - 2).t === "attr" && !WRAPPING.has(S(n - 2).v)) { t.builtin = "attrarg"; continue; }
      if (S(n - 1).v === "." && S(n - 2).t === "kw" && S(n - 2).v === "error") { t.builtin = "err"; continue; }
      const raw = toks[sig[n] + 1];
      if (raw && raw.t === "str" && raw.v[0] === "`") { t.builtin = "fn"; continue; }   // sql`…`: a tagged template
      if (!t.foreign && S(n - 1).v === "." && !endsExpression(S(n - 2), S(n - 1))) {
        // `.X` is an enum's member only where an enum is expected; anywhere else it is a namespace path (Enums)
        const want = expectedEnum(n);
        if (!want) { t.builtin = "ns"; continue; }
        t.shorthand = true;
        const pick = want.inline ? null : cands.find(d => ["member", "enum"].includes(d.kind) && d.owner === want.name)
          || cands.find(d => d.kind === "member" && want.owners.includes(d.owner)) || null;
        if (pick) { t.ref = pick.id; pick.refs.push({ file: file.path, tok: sig[n], line: t.line }); }
        continue;
      }
      if (!cands.length) {
        if (!t.foreign && (S(n - 1).v === "." || S(n - 1).v === "?.")) t.member = true;   // a member nothing declares
        else if (BUILTIN_TYPES.has(t.v)) t.builtin = "type"; else if (BUILTIN_FNS.has(t.v)) t.builtin = "fn";
        continue;
      }
      const prev = S(n - 1);
      let pick = null;
      const enclosingTypes = (file.containers || []).filter(c => c.open < n && c.close > n && TYPE_BODIES.includes(c.kind)).sort((a, b) => b.open - a.open);
      const stmtIsAlias = inPath(["alias"]);
      const inEnum = enclosingTypes[0] && enclosingTypes[0].kind === "enum" ? enclosingTypes[0].name : null;
      if (stmtIsAlias && inEnum) {
        // alias Submitted = Placed: another name for a member of this enum
        pick = cands.find(d => d.owner === inEnum && d.kind === "member") || null;
      } else if (stmtIsAlias) {
        // alias X = a.b.X: the namespaces are plain, the last name is the target type
        if (S(n + 1).v === ".") { t.builtin = "ns"; continue; }
        pick = cands.find(d => !d.owner && d.kind !== "alias" && !d.scope) || null;
      } else if (prev.t === "kw" && prev.v === "goto") {
        pick = cands.find(d => d.kind === "label" && d.file === file.path && d.scope && d.scope[0] <= n && n <= d.scope[1]) || null;
      } else if (prev.t === "punc" && prev.v === "(" && S(n - 2).t === "attr" && !WRAPPING.has(S(n - 2).v)) {
        t.builtin = "attrarg"; continue;
      } else if (prev.v === "." && S(n - 2).t === "kw" && S(n - 2).v === "error") {
        t.builtin = "err"; continue;
      } else if (prev.v === "." || prev.v === "?.") {
        const ownerTok = S(n - 2);
        let ownerName = null;
        if (ownerTok.t === "kw" && ownerTok.v === "this") ownerName = enclosingTypes[0] && enclosingTypes[0].name;
        else if (ownerTok.ref !== undefined || ownerTok.def !== undefined) {
          const od = project.defs[ownerTok.ref !== undefined ? ownerTok.ref : ownerTok.def];
          ownerName = [...TYPE_BODIES, "newtype", "type"].includes(od.kind) ? od.name : od.kind === "alias" ? aliasTarget(project, od) : typeOfDef(project, od);
        }
        const members = cands.filter(d => d.owner && d.kind !== "label");
        pick = members.find(d => d.owner === ownerName) || (ownerName ? null : members.find(d => ["field", "method", "member", "binding"].includes(d.kind))) || null;
        if (!pick) { t.member = true; continue; }
      } else {
        const visible = cands.filter(d => d.kind !== "label" && d.kind !== "step");
        const local = visible.filter(d => d.file === file.path && d.scope && d.scope[0] <= n && n <= d.scope[1] && fileIndexOfTok.get(d.tok) <= n)
          .sort((a, b) => b.tok - a.tok)[0];
        const scoped = visible.filter(d => d.file === file.path && d.scope && d.scope[0] <= n && n <= d.scope[1])[0];
        const ownMember = visible.find(d => d.owner && enclosingTypes.some(c => c.name === d.owner) && ["binding", "record", "function", "const", "field", "method", "var"].includes(d.kind));
        pick = local || scoped || ownMember
          || visible.find(d => !d.scope && !d.owner && d.file === file.path && d.kind !== "alias")
          || visible.find(d => !d.scope && !d.owner && d.kind !== "alias")
          || visible.find(d => d.kind === "alias") || null;
        // a name before `:` or `=` inside a call or literal: a named argument or a key, so a field or member
        if (!pick && [":", "="].includes(S(n + 1).v) && ["(", ",", "{"].includes(prev.v)) {
          pick = cands.find(d => ["field", "member"].includes(d.kind)) || null;
        }
        if (!pick && enclosingTypes.length) pick = visible.find(d => d.owner && enclosingTypes.some(c => c.name === d.owner)) || null;
      }
      if (!pick) { if (BUILTIN_TYPES.has(t.v)) t.builtin = "type"; else if (BUILTIN_FNS.has(t.v)) t.builtin = "fn"; continue; }
      t.ref = pick.id;
      pick.refs.push({ file: file.path, tok: sig[n], line: t.line });
    }

    // ---- what a `.X` expects, as far as a scanner can see: the names before it are resolved by now ----
    // The enum the shorthand at sig `n` (the name after the dot) stands in: {name} for a declared enum, {inline} for a
    // `.A | .B` type being written or an enum the scanner can't name, null where no enum is expected and `.X` is a
    // namespace path. Expected: a typed let, a parameter or field (its default, a named argument, an object literal's
    // key, a `with` block), an argument to an enum parameter, a list element, an optional, a comparison, a switch on an
    // enum, and a value returned where the return type is an enum.
    function expectedEnum(n) {
      let b = n - 2, alts = false;                     // the token before the dot; `.A | .B`: back to the first
      while (S(b).v === "|") {
        let q = b - 1;
        if (S(q).v === ")" && match.has(q)) q = match.get(q) - 1;
        if (S(q).t !== "id" || S(q - 1).v !== "." || endsExpression(S(q - 2), S(q - 1))) break;
        b = q - 2; alts = true;
      }
      const open = opener(b + 1);
      if (S(b).v === ":" && (alts || S(b - 1).v === "?" || !objectLiteral(open))) return { inline: true };   // `tone: .Info | .Warn`: declared here
      return enumOf(expectedType(b), S(n).v);
    }

    // The types a value starting after sig `b` is expected to have, likeliest first, as type text ("?Step",
    // "list[Shade]"). UNKNOWN among them: an enum is expected there, of a type the scanner can't see.
    function expectedType(b) {
      const x = S(b), open = opener(b + 1), o = open >= 0 ? S(open).v : "";
      if (x.t === "op" && x.v === "=") return assignedType(b);
      if ((x.t === "op" && ["==", "!="].includes(x.v)) || (x.t === "kw" && ["is", "orelse"].includes(x.v))) return [...valueTypes(b - 1), UNKNOWN];
      if (x.v === ":" && objectLiteral(open)) return fieldTypes(expectedType(open - 1), S(b - 1).v);
      if (x.t === "kw" && x.v === "return") return returnTypes(b);
      if (x.v === "=>") return arrowTypes(b);
      if (b === open || x.v === ",") {
        if (o === "(") return argumentTypes(open, b);
        if (o === "[") {
          const y = S(open - 1);                      // `x in [.A, .B]`, `x not in [...]`: x's type
          if (y.t === "kw" && y.v === "in") return [...valueTypes(open - (S(open - 2).v === "not" ? 3 : 2)), UNKNOWN];
          return expectedType(open - 1).map(elementType).filter(Boolean);
        }
      }
      if (o === "{" && (b === open || [",", ";", "}"].includes(x.v))) return blockTypes(open);
      return [];
    }

    // `name: T = .X` (a let, a parameter, a field): T; `name = .X`: a named argument, a `with` block or an assignment
    function assignedType(eq) {
      let s = eq - 1, angle = 0, colon = -1;
      for (; s >= 0; s--) {
        const y = S(s);
        if (y.t === "punc" && ")]}".includes(y.v) && match.has(s)) { s = match.get(s); continue; }
        if (y.v === ">" || y.v === ">>") { angle += y.v.length; continue; }
        if (y.v === "<") { angle--; continue; }
        if (angle > 0) continue;
        if ([";", ",", "=>"].includes(y.v) || (y.t === "punc" && "([{".includes(y.v)) || (y.t === "kw" && ["let", "const", "shared"].includes(y.v))) break;
        if (y.v === ":" && colon < 0) colon = s;
      }
      if (colon >= 0) {
        const vals = []; for (let q = colon + 1; q < eq; q++) vals.push(S(q).v);
        return [typeText(vals)];
      }
      const name = S(eq - 1), open = opener(eq);
      if (name.t !== "id") return [];
      if (open >= 0 && S(open).v === "(" && (s === open || S(s).v === ",")) return calleeTypes(open, name.v);   // f(name = .X)
      if (open >= 0 && S(open).v === "{" && S(open - 1).v === "with") return fieldTypes(valueTypes(open - 2), name.v);
      const types = valueTypes(eq - 1);
      // `templates.naming = .camelCase`: a member nothing declares (a setting, a library's field) may take an enum
      return types.length || S(eq - 2).v !== "." || name.ref !== undefined ? types : [UNKNOWN];
    }

    // the types of the value ending at sig `q`: a name's declared type, then those of the fields of that name, since
    // a scanner can't always tell whose field `x.kind` is; a call's return type; `this` in a type's body
    function valueTypes(q) {
      const y = S(q);
      if (y.t === "kw" && y.v === "this") {
        const own = (file.containers || []).filter(c => c.open < q && c.close > q && TYPE_BODIES.includes(c.kind)).sort((a, b) => b.open - a.open)[0];
        return own ? [own.name] : [];
      }
      if (y.v === ")" && match.has(q)) {               // E.from(…), E.tryFrom(…): the enum; f(…): its return type
        const callee = match.get(q) - 1, c = S(callee);
        if (S(callee - 1).v === "." && TYPE_KINDS.get(S(callee - 2).v) === "enum") return [S(callee - 2).v];
        const d = c.ref !== undefined ? project.defs[c.ref] : null;
        return d ? [returnTypeOf(d)].filter(Boolean) : [];
      }
      if (y.t !== "id") return [];
      const d = y.ref !== undefined ? project.defs[y.ref] : null;
      const own = d ? declaredType(d) || (d.kind === "member" ? d.owner : "") : "";
      return [...new Set([own, ...(S(q - 1).v === "." || !own ? fieldTypes([], y.v) : [])].filter(Boolean))];
    }

    // the type of field `name` on the first of `types` that has one; with none known, every field of that name
    function fieldTypes(types, name) {
      for (const ty of types) {
        const f = (project.byName.get(name) || []).find(d => d.owner === head(ty) && ["field", "param"].includes(d.kind));
        if (f) return [declaredType(f)].filter(Boolean);
      }
      return [...new Set((project.byName.get(name) || []).filter(d => d.owner && d.kind === "field").map(declaredType).filter(Boolean))];
    }

    // the callee of the call whose ( is at `open`, likeliest first: the one it resolved to, then any other of its name
    // when it was reached through a value the scanner couldn't type (`this.hub.emit`); an attribute's declaration
    function callees(open) {
      const c = S(open - 1);
      const name = c.t === "attr" ? c.v.slice(1) : c.v;
      const own = c.ref !== undefined ? [project.defs[c.ref]] : [];
      const more = (c.t === "attr" || S(open - 2).v === "." || !own.length) ? (project.byName.get(name) || []).filter(d => !own.includes(d)) : [];
      return [...own, ...more].filter(d => (d.params || ["record", "struct", "class"].includes(d.kind)) && (c.t !== "attr" || attributeDecl(d)));
    }

    // a declaration written under `@attribute`
    function attributeDecl(d) {
      const f = PROJECT_FILES.get(d.file);
      if (!f) return false;
      for (let q = f.sig.indexOf(d.tok) - 1; q >= 0; q--) {
        const y = f.toks[f.sig[q]];
        if (y.t === "attr") { if (y.v === "@attribute") return true; continue; }
        if (y.t !== "kw") return false;
      }
      return false;
    }

    // the type of parameter `name` (by position: `index`) of each callee, or of the field for a record or class built.
    // A call the scanner can't see the declaration of may take an enum: UNKNOWN
    function calleeTypes(open, name, index) {
      const ds = callees(open), out = [];
      for (const d of ds) {
        let p;
        if (d.params) {
          const params = d.params.filter(x => !x.context && !x.star);
          p = name !== undefined ? params.find(x => x.name === name) : params.filter(x => !x.kwOnly)[index];
          if (p && p.type) out.push(p.type);
        } else {
          const fields = project.defs.filter(f => f.owner === d.name && f.kind === "field" && f.file === d.file).sort((a, b) => a.tok - b.tok);
          const f = name !== undefined ? fields.find(x => x.name === name) : fields[index];
          if (f && declaredType(f)) out.push(declaredType(f));
        }
      }
      return ds.length ? out : [UNKNOWN];
    }

    // a positional argument: the one after sig `b` in the call whose ( is at `open`
    function argumentTypes(open, b) {
      let index = 0;
      for (let q = open + 1; q <= b; q++) {
        const y = S(q);
        if (y.t === "punc" && "([{".includes(y.v) && match.has(q)) { q = match.get(q); continue; }
        if (y.v === ",") index++;
      }
      return calleeTypes(open, undefined, index);
    }

    // a value at the start of a `{ }`: a switch arm's pattern (the subject's type), a branch of an `if` used as a value
    // (what the `if` is expected to be), or a function body's last expression (its return type)
    function blockTypes(open) {
      const sw = switchAt(open);
      if (sw >= 0) return [...valueTypes(open - 1), UNKNOWN];
      const at = ifAt(open);
      if (at >= 0) return expectedType(at - 1);
      const ret = signatureReturn(open);
      return ret === null ? [] : [ret].filter(Boolean);
    }

    // `=> .X`: a switch arm's value (what the switch is expected to be), or a function's expression body
    function arrowTypes(arrow) {
      const open = opener(arrow);
      if (open >= 0 && S(open).v === "{" && switchAt(open) >= 0) {
        let s = switchAt(open); if (S(s - 1).v === "comptime") s--;
        return expectedType(s - 1);
      }
      const ret = signatureReturn(arrow);
      return ret === null ? [] : [ret].filter(Boolean);
    }

    // `return .X`: the return type of the function around it
    function returnTypes(q) {
      for (let k = opener(q); k >= 0; k = opener(k)) {
        if (S(k).v !== "{") continue;
        if (S(k - 1).v === "=>") return [];           // a lambda's block: its type isn't written
        const ret = signatureReturn(k);
        if (ret !== null) return [ret].filter(Boolean);
      }
      return [];
    }

    // the sig of `switch` when the `{` at `open` is a switch's body, else -1
    function switchAt(open) {
      for (let q = open - 1; q >= 0 && S(q).line === S(open).line; q--) {
        const y = S(q);
        if (y.t === "kw" && y.v === "switch") return q;
        if (y.v === ";" || (y.t === "punc" && "{}".includes(y.v))) break;
      }
      return -1;
    }

    // the sig of the `if` (with its `comptime`) whose branch the `{` at `open` is, through `else if` chains, else -1
    function ifAt(open) {
      let q = open - 1;
      for (;;) {
        if (S(q).t === "kw" && S(q).v === "else") { if (S(q - 1).v !== "}" || !match.has(q - 1)) return -1; q = match.get(q - 1) - 1; continue; }
        if (S(q).v !== ")" || !match.has(q)) return -1;
        let at = match.get(q) - 1;
        if (!(S(at).t === "kw" && S(at).v === "if")) return -1;
        if (S(at - 1).v === "comptime") at--;
        if (S(at - 1).t === "kw" && S(at - 1).v === "else") { q = at - 2; if (S(q).v !== "}" || !match.has(q)) return at; q = match.get(q) - 1; continue; }
        return at;
      }
    }

    // the return type written before sig `at` (a body's `{` or an expression body's `=>`): `f(…): T {` gives T,
    // `f(…) {` gives ""; null when what is before it isn't a function's signature (`if (…) {`, `else {`, a lambda)
    function signatureReturn(at) {
      const named = close => match.has(close) && S(match.get(close) - 1).t === "id";
      if (S(at - 1).v === ")") return named(at - 1) ? "" : null;
      let q = at - 1, angle = 0;
      for (; q >= 0; q--) {
        const y = S(q);
        if (y.t === "punc" && ")]".includes(y.v) && match.has(q)) {
          if (y.v === ")" && S(q + 1).v === ":") break;   // the parameters' close
          q = match.get(q); continue;
        }
        if (y.v === ">" || y.v === ">>") { angle += y.v.length; continue; }
        if (y.v === "<") { angle--; continue; }
        if (angle <= 0 && ([";", "{", "}", "(", "[", "=", ",", "=>"].includes(y.v) || (y.t === "kw" && y.v !== "None"))) return null;
      }
      if (q < 0 || !named(q)) return null;
      const vals = []; for (let k = q + 2; k < at; k++) vals.push(S(k).v);
      return typeText(vals);
    }

    // a function or method's declared return type, as text
    function returnTypeOf(d) {
      const f = PROJECT_FILES.get(d.file);
      if (!f || !d.params) return "";
      const k = f.sig.indexOf(d.tok), m = f.match.get(k + 1);
      if (m === undefined || f.toks[f.sig[m + 1]].v !== ":") return "";
      const vals = [];
      for (let q = m + 2; q < f.sig.length; q++) { const y = f.toks[f.sig[q]]; if (["{", "=>", ";"].includes(y.v)) break; vals.push(y.v); }
      return typeText(vals);
    }

    // the element type of a list type: list[T], list<T>, many<T>
    function elementType(ty) {
      if (ty === UNKNOWN) return UNKNOWN;
      const m = /^\??\s*(?:list|many)\s*[[<](.*)[\]>]$/.exec(ty);
      return m ? m[1].trim() : null;
    }

    // of the expected types, the enum that has `member`, else the only enum; {inline} for `.A | .B` or an enum the
    // scanner can't name; null when none of them is an enum
    function enumOf(types, member) {
      const enums = [];
      let inline = false;
      for (let ty of types) {
        if (ty === UNKNOWN) { inline = true; continue; }
        ty = ty.replace(/^[?!]\s*/, "").replace(/\s*\|\s*None$/, "").replace(/^\w+\s*!\s*/, "").trim();
        if (ty.startsWith(".")) { inline = true; continue; }
        const name = head(ty).split(".").pop();
        if (!project.byName.has(name) && !BUILTIN_TYPES.has(name)) { inline = true; continue; }   // a type it can't see
        for (let d of project.byName.get(name) || []) {
          if (d.kind === "alias") d = (project.byName.get(aliasTarget(project, d)) || []).find(e => e.kind === "enum") || d;
          if (d.kind === "enum" && !enums.includes(d)) enums.push(d);
        }
      }
      const owners = e => [e.name, ...project.defs.filter(g => g.kind === "enum" && g.owner === e.name).flatMap(owners)];   // its nested groups too
      const has = enums.find(e => (project.byName.get(member) || []).some(d => owners(e).includes(d.owner)));
      if (has) return { name: has.name, owners: owners(has) };
      if (enums.length === 1) return { name: enums[0].name, owners: owners(enums[0]) };
      return enums.length || inline ? { inline: true } : null;
    }

    // the bracket that holds sig `q`: the nearest ( [ { before it that is still open, or -1
    function opener(q) {
      for (let k = q - 1; k >= 0; k--) {
        const y = S(k);
        if (y.t !== "punc") continue;
        if (")]}".includes(y.v) && match.has(k)) { k = match.get(k); continue; }
        if ("([{".includes(y.v)) return k;
      }
      return -1;
    }

    // a `{` that opens an object literal: not a type's body, an object type (`props: { tone: … }`) or a block
    function objectLiteral(open) {
      if (open < 0 || S(open).v !== "{") return false;
      if ((file.containers || []).some(c => c.open === open)) return false;
      const y = S(open - 1);
      if (y.v === ":") return S(open - 2).v !== "?" && objectLiteral(opener(open - 1));   // a key's value, in a literal
      if (y.v === "=" && S(open - 3).t === "kw" && S(open - 3).v === "type") return false;
      return ["(", ",", "=", "["].includes(y.v) || (y.t === "kw" && y.v === "return");
    }
  }

  // ---------- source in another language ----------
  // Declarations by what a scanner can see: a declaring keyword (`class X`, `def x`, `func (r *T) X`), a C-style
  // method head (`public void OnKill(Unit u) {`), a C# field (`private int kills;`) and a top-level constant
  // (`const x =`, `NAME = …` in Python). A def's owner is the class whose braces (or, in Python, indentation) hold it.
  function indexSource(project, file) {
    const L = SOURCE[file.lang] || {};
    const toks = file.toks;
    const sig = sigIndexes(toks);
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    file.sig = sig; file.flows = []; file.containers = [];
    const match = new Map(); const stack = [];
    for (let n = 0; n < sig.length; n++) {
      const v = S(n).t === "punc" ? S(n).v : "";
      if ("([{".includes(v) && v) stack.push(n);
      else if (")]}".includes(v) && v) { const o = stack.pop(); if (o !== undefined) { match.set(o, n); match.set(n, o); } }
    }
    file.match = match;
    const first = n => { let m = n; while (m > 0 && S(m - 1).line === S(n).line) m--; return m; };   // first sig on n's line
    const indentOf = line => { const l = file.src.split("\n")[line - 1] || ""; return /^[ \t]*/.exec(l)[0].length; };
    const docAbove = k => { // the comments directly above the token at k, markers stripped
      const out = []; let j = k - 1;
      while (j >= 0 && toks[j].t === "ws") j--;
      while (j >= 0 && (toks[j].t === "nl" || toks[j].t === "ws")) {
        let c = j - 1; while (c >= 0 && toks[c].t === "ws") c--;
        if (c < 0 || toks[c].t !== "com") break;
        let lineStart = c - 1; while (lineStart >= 0 && toks[lineStart].t === "ws") lineStart--;
        if (lineStart >= 0 && toks[lineStart].t !== "nl") break;
        out.unshift(toks[c].v); j = lineStart;
        if (toks[c].v.includes("\n")) break;
      }
      return out.join("\n").replace(/^\/\*\*?|\*\/$/g, "").replace(/^[ \t]*(\/\/\/?|#|\*)[ \t]?/gm, "")
        .replace(/<\/?summary>/g, "").trim();
    };
    const types = []; // {def, from, to}: a class's body as sig positions, or its indented block
    const add = (n, kind) => {
      const t = S(n);
      if (t.def !== undefined) return null;
      const d = { id: project.defs.length, name: t.v.replace(/^\$/, ""), kind, file: file.path, tok: sig[n], line: t.line, refs: [], doc: docAbove(sig[first(n)]) };
      t.def = d.id; t.isDecl = true; project.defs.push(d);
      return d;
    };
    const TYPE_WORDS = { class: "class", struct: "struct", interface: "interface", enum: "enum", record: "record", trait: "trait",
      union: "struct", type: "type", mod: "module", delegate: "type" };
    const CONTROL = new Set(["return", "new", "if", "while", "for", "foreach", "switch", "catch", "using", "throw", "await", "else",
      "case", "var", "let", "const", "delete", "sizeof", "lock", "yield", "elif", "and", "or", "not", "in", "echo", "go", "defer"]);
    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if (t.t === "kw" && (L.decl || []).includes(t.v)) {
        let m = n + 1;
        if (t.v === "func" && S(m).v === "(") m = (match.get(m) || m) + 1;           // Go: func (r *Recorder) Name(
        if (t.v === "enum" && ["class", "struct"].includes(S(m).v)) m++;              // C++: enum class Step
        if (t.v === "delegate") { while (S(m + 1).t === "id" || S(m + 1).v === "<" || S(m + 1).v === ">") { if (S(m + 1).v === "(") break; m++; } }
        if (S(m).t !== "id" || S(m).isDecl) continue;
        const word = TYPE_WORDS[t.v];
        if (t.v === "type" && file.lang === "go") { const d = add(m, ["struct", "interface"].includes(S(m + 1).v) ? S(m + 1).v : "type"); if (d) types.push(bodyOf(d, m + 1)); continue; }
        const d = add(m, word || "function");
        if (d && word && word !== "type") types.push(bodyOf(d, m + 1));
        continue;
      }
      if (t.t !== "id" || t.isDecl) continue;
      const startN = first(n), start = S(startN);
      // a method head: Type Name(…) followed by `{`, `=>`, `:` or a line end, never a call
      if (L.methods && S(n + 1).v === "(" && match.has(n + 1) && !(start.t === "kw" && CONTROL.has(start.v))) {
        const close = match.get(n + 1), after = S(close + 1);
        const before = S(n - 1);
        const headed = startN === n ? file.lang === "ts" : (before.t === "id" || before.t === "kw" || [">", "]", "*", "&", "~", "::"].includes(before.v));
        const noAssign = !sig.slice(sig.indexOf(sig[startN]), n).some(k => ["=", ".", "(", "return", "->", ","].includes(toks[k].v) || (toks[k].t === "op" && toks[k].v !== "*" && toks[k].v !== "&" && toks[k].v !== "<" && toks[k].v !== ">" && toks[k].v !== "::" && toks[k].v !== "~"));
        const bodyNext = ["{", "=>", ":", "const", "override", "noexcept"].includes(after.v) || (after.line !== S(close).line && after.v === "{");
        if (headed && noAssign && bodyNext && before.v !== "::" || (before.v === "::" && bodyNext && S(n - 2).t === "id" && startN <= n - 2)) {
          add(n, "method"); continue;
        }
      }
      // a C# field or property: modifiers, a type, the name, then `;`, `=` or `{ get`
      if (L.fields && start.t === "kw" && ["public", "private", "protected", "internal"].includes(start.v)
        && [";", "=", "{"].includes(S(n + 1).v) && S(n - 1).v !== "." && n > startN + 1) { add(n, "field"); continue; }
      // a top-level constant
      if (L.consts && indentOf(t.line) === 0) {
        const prev = S(n - 1);
        if (prev.t === "kw" && ["const", "let", "var"].includes(prev.v) && (S(n + 1).v === "=" || S(n + 1).v === ":")) { add(n, "const"); continue; }
        if (file.lang === "python" && startN === n && S(n + 1).v === "=" ) { add(n, "const"); continue; }
      }
    }
    // owners: the innermost type whose body holds the def
    for (const d of project.defs) {
      if (d.file !== file.path || d.owner) continue;
      const k = sig.indexOf(d.tok);
      const holder = types.filter(b => b && b.def !== d && b.from < k && k <= b.to).sort((a, b) => b.from - a.from)[0];
      if (holder) { d.owner = holder.def.name; if (d.kind === "function") d.kind = "method"; }
    }
    file.containers = types.filter(Boolean).map(b => ({ name: b.def.name, kind: b.def.kind, open: b.from, close: Math.min(b.to, sig.length - 1), def: b.def }));

    function bodyOf(d, from) { // the sig range of the type's body: its braces, or in Python its indented block
      if (L.indent) {
        const ind = indentOf(d.line);
        let to = sig.length - 1;
        for (let q = from; q < sig.length; q++) if (S(q).line > d.line && indentOf(S(q).line) <= ind && first(q) === q) { to = q - 1; break; }
        return { def: d, from, to };
      }
      for (let q = from; q < sig.length && q < from + 400; q++) {
        if (S(q).v === ";" ) return null;
        if (S(q).v === "{" && match.has(q)) return { def: d, from: q, to: match.get(q) };
      }
      return null;
    }
  }

  // A name in a source file goes to the declaration of that name: after `.`, `->` or `::` one with an owner,
  // else a top-level one, this file's first. A name nothing declares is drawn as a call, a member or a type.
  function resolveSource(project, file) {
    const toks = file.toks, sig = file.sig;
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if (t.t !== "id") continue;
      if (t.isDecl) { project.defs[t.def].refs.push({ file: file.path, tok: sig[n], line: t.line, decl: true }); continue; }
      const name = t.v.replace(/^\$/, "");
      const cands = (project.byName.get(name) || []).filter(d => PROJECT_FILES.get(d.file) && PROJECT_FILES.get(d.file).kind === "source" && project.sameScope(d.file, file.path));
      const member = [".", "->", "?.", "::"].includes(S(n - 1).v);
      const pick = member
        ? (cands.find(d => d.owner && d.file === file.path) || cands.find(d => d.owner) || cands.find(d => !d.owner && S(n - 1).v === "::"))
        : (cands.find(d => !d.owner && d.file === file.path) || cands.find(d => !d.owner) || cands.find(d => d.owner && d.file === file.path) || cands.find(d => d.owner));
      if (pick) { t.ref = pick.id; pick.refs.push({ file: file.path, tok: sig[n], line: t.line }); continue; }
      if (S(n + 1).v === "(") t.builtin = "fn";
      else if (member) t.member = true;
    }
  }

  // ---------- views: other renderings of the same code ----------
  // Display only: a view never changes the code. A pipe as nested calls and as a graph of its stages, a deep nesting
  // as a pipe, an enum-keyed object as a table, a @packed struct as its bit layout, and the whole file in its familiar
  // form (familiar). Read from the tokens, with no parser behind them: a construct too complex to read safely gets no
  // view, and in the familiar form it is shown as written, marked in the margin.

  // Helpers over one file's significant tokens.
  function kit(file) {
    const toks = file.toks, sig = file.sig, match = file.match;
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    const isOpen = x => (x.t === "punc" && "([{".includes(x.v)) || (x.t === "interp" && x.v === "${");
    const isClose = x => (x.t === "punc" && ")]}".includes(x.v)) || (x.t === "interp" && x.v === "}");
    const is = (n, v, t) => S(n).v === v && (!t || S(n).t === t);
    // the source of sig range [a, b): comments dropped, whitespace folded
    const text = (a, b) => (b <= a ? "" : file.src.slice(S(a).s, S(b - 1).s + S(b - 1).v.length)
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim());
    // the top-level parts of the group opened at sig `open`, split on `sep`: [[a, b)]
    const parts = (open, sep) => {
      const close = match.get(open), out = []; let a = open + 1;
      for (let q = open + 1; q <= close; q++) {
        const x = S(q);
        if (q < close && isOpen(x)) { q = match.get(q) || q; continue; }
        if (q === close || (x.t === "punc" && x.v === (sep || ","))) { if (q > a) out.push([a, q]); a = q + 1; }
      }
      return out;
    };
    // the end of a generic's `<…>` starting at sig q (exclusive), or -1
    const angle = q => {
      let depth = 0;
      for (let r = q; r < sig.length && r < q + 40; r++) {
        const x = S(r);
        if (x.v === "<") depth++;
        else if (x.v === ">" || x.v === ">>") { depth -= x.v.length; if (depth <= 0) return r + 1; }
        else if (!(x.t === "id" || x.t === "kw" || [",", "[", "]", ".", "?", "|"].includes(x.v) || x.t === "num")) return -1;
      }
      return -1;
    };
    // a name chain at sig a: `x`, `a.b.c`, `this.m`, `Box<T>.parse`; returns its end (exclusive) or -1
    const chain = a => {
      const x = S(a);
      if (!(x.t === "id" || (x.t === "kw" && ["this", "Self", "super"].includes(x.v)))) return -1;
      let q = a + 1;
      for (;;) {
        if (S(q).v === "<" && S(q).s === S(q - 1).s + S(q - 1).v.length) { const e = angle(q); if (e < 0) break; q = e; continue; }
        if (S(q).v === "." && S(q).t === "punc" && (S(q + 1).t === "id" || S(q + 1).t === "kw")) { q += 2; continue; }
        break;
      }
      return q;
    };
    const DECLS = new Set([...DECL, "operator", "new", "@"]);
    // a call at sig a: a name chain, then `(…)`. Not a declaration's name or a control word
    const callAt = a => {
      if (S(a).foreign || (S(a - 1).t === "kw" && DECLS.has(S(a - 1).v))) return null;
      if (S(a - 1).v === "." && S(a - 1).t === "punc") return null;
      const e = chain(a);
      if (e < 0 || !(S(e).v === "(" && S(e).t === "punc" && match.has(e))) return null;
      return { a, name: e - 1, open: e, close: match.get(e) };
    };
    const callIs = (a, b) => { const c = callAt(a); return c && c.close === b - 1 ? c : null; };
    const named = ([a, b]) => b > a + 2 && S(a).t === "id" && S(a + 1).v === "=" && S(a + 1).t === "op";
    const argCall = p => callIs(named(p) ? p[0] + 2 : p[0], p[1]);
    const memo = new Map();
    const depth = c => {
      if (memo.has(c.open)) return memo.get(c.open);
      let d = 1;
      for (const p of parts(c.open)) { const k = argCall(p); if (k) d = Math.max(d, 1 + depth(k)); }
      memo.set(c.open, d);
      return d;
    };
    // the innermost open group holding sig n, or -1
    const enclosing = n => {
      for (let q = n - 1; q >= 0; q--) {
        const x = S(q);
        if (isClose(x)) { const o = match.get(q); if (o !== undefined) q = o; continue; }
        if (isOpen(x)) return q;
      }
      return -1;
    };
    const lineStart = n => { for (let j = sig[n] - 1; j >= 0; j--) { const t = toks[j]; if (t.t === "nl") return true; if (t.t !== "ws") return false; } return true; };
    // the indentation of sig n's line
    const indentOf = n => { let j = sig[n]; while (j > 0 && toks[j - 1].t !== "nl") j--; return toks[j] && toks[j].t === "ws" ? toks[j].v : ""; };
    return { toks, sig, match, S, is, isOpen, isClose, text, parts, chain, callAt, callIs, named, argCall, depth, enclosing, lineStart, indentOf };
  }

  // A view is built from pieces: {r: [a, b)} a sig range of the file, as written (and with any rewrite inside it, in
  // the familiar form); {raw: [i, j], ind} raw tokens i..j, each new line indented `ind` more; {s} new text.
  function piecesText(K, pieces) {
    let out = "";
    for (const p of pieces) {
      const t = p.s !== undefined ? p.s : K.text(p.r[0], p.r[1]);
      if (t && out && /[,=]$/.test(out) && !/^\s/.test(t)) out += " ";
      out += t;
    }
    return out;
  }

  // The pipe whose `|>` is at sig p: {start, end, head: [a, b), stages: [[a, b)]}
  function pipeAt(K, p) {
    const { S, match, isOpen, isClose } = K;
    // the left end: back over the operand to a `(`, `,`, `;`, `=`, a keyword that starts a clause, or a new statement
    const LEFT_STOP = new Set(["return", "let", "const", "yield", "else", "in", "if", "while", "for", "where", "orelse",
      "catch", "spawn", "context", "shared", "defer", "errdefer", "comptime", "switch"]);
    const CMP = ["=", "==", "!=", "<=", ">=", "&&", "||", "=>", "+=", "-=", "*=", "/=", "//=", "??"];
    let start = p;
    for (let q = p - 1; q >= 0; q--) {
      const x = S(q);
      if (isClose(x)) {
        if (x.v === "}" && S(start).line > x.line && S(start).v !== "|>") break;   // the block before a new statement
        const o = match.get(q); if (o === undefined) break;
        q = o; start = q; continue;
      }
      if (isOpen(x) || (x.t === "punc" && [",", ";", ":"].includes(x.v)) || x.t === "attr" || x.t === "tag") break;
      if (x.t === "op" && CMP.includes(x.v)) break;
      if (x.t === "kw" && LEFT_STOP.has(x.v)) break;
      start = q;
    }
    let end = p + 1;
    for (let q = p + 1; q < K.sig.length; q++) {
      const x = S(q);
      if (q > p + 1 && x.line !== S(q - 1).line && x.v !== "|>" && S(q - 1).v !== "|>") break;   // a new statement
      if (isOpen(x)) {
        if (x.v === "{" && x.t === "punc" && S(q - 1).v !== "=>") break;
        q = match.get(q) || q; end = q + 1; continue;
      }
      if (isClose(x) || (x.t === "punc" && [",", ";"].includes(x.v)) || x.t === "tag") break;
      if (x.t === "kw" && ["orelse", "catch", "where", "else", "with", "for", "if", "in"].includes(x.v)) break;
      if (x.t === "op" && CMP.includes(x.v)) break;
      end = q + 1;
    }
    const cuts = [];
    for (let q = start; q < end; q++) {
      const x = S(q);
      if (isOpen(x)) { q = match.get(q) || q; continue; }
      if (x.t === "op" && x.v === "|>") cuts.push(q);
    }
    if (!cuts.length || cuts[0] === start) return null;
    const head = [start, cuts[0]];
    const stages = cuts.map((c, i) => [c + 1, i + 1 < cuts.length ? cuts[i + 1] : end]);
    if (stages.some(([a, b]) => b <= a)) return null;
    return { start, end, head, stages, cuts };
  }

  // A fan-out stage, `|> (header: count |> Header.forCount, body: bytes.concat)`: a group of two or more stage chains,
  // or one named. [{name, stages: [[a, b]…]}] for its branches, or null when the group is something else
  function fanOut(K, a, b) {
    const { S, match, parts, isOpen } = K;
    if (S(a).v !== "(" || match.get(a) !== b - 1) return null;
    const ps = parts(a);
    const named = ([x]) => S(x).t === "id" && S(x + 1).v === ":" && S(x + 1).t === "punc";
    if (!(ps.length > 1 || (ps.length === 1 && named(ps[0])))) return null;
    return ps.map(([x, y]) => {
      const name = named([x]) ? S(x).v : null;
      let from = name ? x + 2 : x;
      const stages = [];
      for (let q = from; q < y; q++) {
        if (isOpen(S(q))) { q = match.get(q) || q; continue; }
        if (S(q).t === "op" && S(q).v === "|>") { stages.push([from, q]); from = q + 1; }
      }
      stages.push([from, y]);
      return { name, stages };
    });
  }
  // a `|>` inside a fan-out's branch: part of the outer pipe, with no view or rewrite of its own
  function inFanOut(K, n) {
    const o = K.enclosing(n);
    return o > 0 && K.S(o).v === "(" && K.S(o - 1).v === "|>" && !!fanOut(K, o, K.match.get(o) + 1);
  }

  // A pipe as the nested calls it means: the value goes first, or where `_` is; a tuple spreads into the arguments,
  // and a fan-out gives each branch the value and spreads their results, named ones as named arguments.
  function pipeNested(K, pipe) {
    const { S, match, parts, callIs, chain } = K;
    const [ha, hb] = pipe.head;
    let value = [{ r: [ha, hb] }];
    if (S(ha).v === "(" && match.get(ha) === hb - 1 && parts(ha).length > 1) value = [{ r: [ha + 1, hb - 1] }];
    let spread = false;
    for (const [a, b] of pipe.stages) {
      const fan = fanOut(K, a, b);
      if (fan) {
        value = fan.flatMap((br, i) => [...(i ? [{ s: ", " }] : []), ...(br.name ? [{ s: `${br.name} = ` }] : []),
          ...br.stages.reduce((v, st) => applyStage(K, v, st), value)]);
        spread = true;
        continue;
      }
      value = applyStage(K, value, [a, b]);
      spread = false;
    }
    return spread ? [{ s: "(" }, ...value, { s: ")" }] : value;
  }
  function applyStage(K, value, [a, b]) {
    const { S, parts, callIs, chain } = K;
    {
      const c = callIs(a, b);
      if (c) {
        const args = parts(c.open);
        const hole = args.find(([x, y]) => (y === x + 1 && S(x).v === "_") || (y === x + 3 && S(x).t === "id" && S(x + 1).v === "=" && S(x + 2).v === "_"));
        if (hole) value = [{ r: [a, hole[1] - 1] }, ...value, { r: [hole[1], b] }];
        else if (args.length) value = [{ r: [a, c.open + 1] }, ...value, { s: ", " }, { r: [args[0][0], b] }];
        else value = [{ r: [a, c.open + 1] }, ...value, { r: [c.close, b] }];
      } else if (chain(a) === b) value = [{ r: [a, b] }, { s: "(" }, ...value, { s: ")" }];
      else value = [{ s: "(" }, { r: [a, b] }, { s: ")(" }, ...value, { s: ")" }];
    }
    return value;
  }

  // An inline `flow { … }` at sig n (the keyword): its nodes, each with the earlier nodes it reads, and its output.
  // {nodes: [{name, text, from}], out: {text, from}} or null
  function inlineFlow(K, n) {
    const { S, match, isOpen, text } = K;
    if (!(S(n).t === "kw" && S(n).v === "flow" && S(n + 1).v === "{" && match.has(n + 1))) return null;
    const close = match.get(n + 1), nodes = [];
    let out = null;
    const reads = (a, b) => { const seen = []; for (let q = a; q < b; q++) { const x = S(q); if (x.t === "id" && S(q - 1).v !== "." && nodes.some(d => d.name === x.v) && !seen.includes(x.v)) seen.push(x.v); } return seen; };
    for (let a = n + 2; a < close;) {
      let e = a;
      while (e < close && !(S(e).t === "punc" && S(e).v === ";")) { if (isOpen(S(e))) e = match.get(e) || e; e++; }
      if (S(a).t === "id" && S(a + 1).v === "=" && S(a + 1).t === "op") nodes.push({ name: S(a).v, text: text(a + 2, e), from: reads(a + 2, e) });
      else if (e > a) out = { text: text(a, e), from: reads(a, e) };
      a = e + 1;
    }
    return { nodes, out };
  }

  // A pipe of `filter` stages and at most one `map`, each given a one-parameter lambda (one name for them all) or a
  // function's name, and optionally a sink (`|> list`, `|> sum`): the shape a comprehension or a loop has.
  // {param, filters: [piece lists], map: piece list | null, block: [open, close] | null, sink: name | null}
  const SINKS = ["list", "sum", "min", "max", "avg", "any", "all", "sorted", "set"];
  function pipeEach(K, pipe) {
    const { S, match, chain } = K;
    let param = null;
    const stages = [];
    for (let i = 0; i < pipe.stages.length; i++) {
      const [a, b] = pipe.stages[i];
      if (i === pipe.stages.length - 1 && b === a + 1 && SINKS.includes(S(a).v)) { stages.push({ sink: S(a).v }); continue; }
      if (!["filter", "map"].includes(S(a).v) || S(a + 1).v !== "(" || match.get(a + 1) !== b - 1) return null;
      let q = a + 2, name = null;
      if (S(q).t === "id" && S(q + 1).v === "=>") { name = S(q).v; q += 2; }
      else if (S(q).v === "(" && S(q + 1).t === "id" && S(q + 2).v === ")" && S(q + 3).v === "=>") { name = S(q + 1).v; q += 4; }
      if (name !== null) {
        if (param !== null && param !== name) return null;
        param = name;
        stages.push({ kind: S(a).v, body: [q, b - 1] });
      } else if (chain(q) === b - 1) stages.push({ kind: S(a).v, fn: [q, b - 1] });
      else return null;
    }
    const sink = stages.length && stages[stages.length - 1].sink ? stages.pop().sink : null;
    const maps = stages.filter(x => x.kind === "map");
    if (maps.length > 1 || (maps.length && stages[stages.length - 1] !== maps[0])) return null;   // filters, then one map
    const v = param || "x";
    const call = x => (x.fn ? [{ r: x.fn }, { s: `(${v})` }] : [{ r: x.body }]);
    const m = maps[0] || null;
    const block = m && m.body && S(m.body[0]).v === "{" && match.get(m.body[0]) === m.body[1] - 1 ? m.body : null;
    return { param: v, filters: stages.filter(x => x.kind === "filter").map(call), map: m ? call(m) : null, block, sink };
  }

  // A deep nesting as a pipe: the value is the first argument where it can be, else `_` marks it.
  function callPipe(K, call) {
    const { parts, argCall, named, depth } = K;
    const stages = [];
    let cur = call, head;
    for (;;) {
      const args = parts(cur.open);
      let pi = args.length && !named(args[0]) && argCall(args[0]) ? 0 : -1;
      if (pi < 0) args.forEach((p, i) => { const k = argCall(p); if (k && (pi < 0 || depth(k) > depth(argCall(args[pi])))) pi = i; });
      if (pi < 0) { head = [{ r: [cur.a, cur.close + 1] }]; break; }
      const inner = argCall(args[pi]);
      let stage;
      if (pi === 0 && args.length === 1) stage = [{ r: [cur.a, cur.open] }];
      else if (pi === 0) stage = [{ r: [cur.a, cur.open + 1] }, { r: [args[1][0], cur.close + 1] }];
      else stage = [{ r: [cur.a, inner.a] }, { s: "_" }, { r: [inner.close + 1, cur.close + 1] }];
      stages.unshift(stage);
      cur = inner;
    }
    return { head, stages };
  }
  function pipeText(K, head, stages) {
    const h = piecesText(K, head), ss = stages.map(s => piecesText(K, s));
    const one = [h, ...ss].join(" |> ");
    return one.length <= 72 ? one : h + ss.map(s => "\n    |> " + s).join("");
  }

  // the rows of an enum-keyed object literal at sig `open`: [[key path, value]]; a nested group's keys are dotted
  function keyedRows(K, open, prefix) {
    const { S, parts, text, match } = K;
    const rows = [];
    for (const [a, b] of parts(open)) {
      if (!(S(a + 1).v === ":" && (S(a).t === "id" || S(a).t === "kw"))) return null;
      const key = (prefix ? prefix + "." : "") + S(a).v;
      if (S(a + 2).v === "{" && match.get(a + 2) === b - 1) {
        const inner = keyedRows(K, a + 2, key);
        if (!inner) return null;
        rows.push(...inner);
      } else rows.push([key, text(a + 2, b)]);
    }
    return rows;
  }

  // the size in bits of a packed field's type, or null
  function bitsOf(project, type, seen) {
    if (type === "bool") return 1;
    const m = /^[uif](\d+)$/.exec(type);
    if (m) return +m[1];
    for (const d of project.byName.get(type) || []) {
      if (d.packed && !seen.has(type)) { seen.add(type); const inner = packedLayout(project, d, seen); return inner && inner.total; }
      if (d.kind === "enum" && d.backing) return bitsOf(project, d.backing, seen);
    }
    return null;
  }
  // a @packed struct's fields, first field at the lowest bit, as Zig lays them out: {fields: [{name, type, bits, at}], total}
  function packedLayout(project, d, seen) {
    const file = project.files.find(f => f.path === d.file);
    const K = kit(file);
    const fields = [];
    let at = 0;
    for (const f of project.defs.filter(x => x.owner === d.name && x.kind === "field" && x.file === d.file)) {
      const n = file.sig.indexOf(f.tok);
      let e = n + 2; while (e < file.sig.length && !K.is(e, ";") && !K.is(e, "}")) e++;
      const type = K.text(n + 2, e);
      const bits = bitsOf(project, type, seen || new Set([d.name]));
      fields.push({ name: f.name, type, bits, at });
      at = bits === null || at === null ? null : at + bits;
    }
    return { fields, total: at };
  }

  // the groups a member name can stand for, across the project: {swizzles: [letters], groups: Map(name -> fields)}
  function groupInfo(project) {
    if (project.groupInfo) return project.groupInfo;
    const swizzles = ["xyzw", "rgba"], groups = new Map();
    for (const f of project.files) {
      if (f.kind === "source") continue;
      const fs = n => (n >= 0 && n < f.sig.length ? f.toks[f.sig[n]] : { t: "eof", v: "" });
      for (let n = 0; n < f.sig.length; n++) {
        if (fs(n).t === "attr" && fs(n).v === "@swizzle" && fs(n + 1).v === "(" && fs(n + 2).t === "str") swizzles.push(fs(n + 2).v.slice(1, -1));
        if (fs(n).t === "kw" && fs(n).v === "group" && fs(n + 1).t === "id" && fs(n + 2).v === "=" && fs(n + 3).v === "(") {
          const close = f.match.get(n + 3), names = [];
          for (let q = n + 4; q < close; q++) if (fs(q).t === "id") names.push(fs(q).v);
          groups.set(fs(n + 1).v, names);
        }
      }
    }
    return (project.groupInfo = { swizzles, groups });
  }
  // the fields a member name stands for, when it is a group: `.rgb` (declared, or a swizzle's letters), else null
  function groupFieldsOf(project, name) {
    const { swizzles, groups } = groupInfo(project);
    if (groups.has(name)) return groups.get(name);
    if (name.length < 2 || name.length > 4) return null;
    const set = swizzles.find(l => [...name].every(c => l.includes(c)));
    return set ? [...name] : null;
  }

  // ---------- per-component tuples ----------
  // A tuple of numbers is per component (the spec's Per-component math): `(p >> (24, 16, 8)) & 0xff` is a shift and a
  // mask a component, `rgb @ REC709` the dot product. Read from the tokens: binary operators over operands, where a
  // tuple literal, a group (`p.rgb`) or a name bound to a tuple gives a width. Anything else is a scalar.
  const TUPLE_PREC = { "**": 7, "*": 6, "/": 6, "//": 6, "%": 6, "@": 6, "+": 5, "-": 5, "<<": 4, ">>": 4, "&": 3, "^": 2, "|": 1 };
  // whether the `(` at sig q opens a group of its own (a tuple or parentheses) rather than a call's arguments
  function freeParen(K, q) {
    const p = K.S(q - 1);
    return K.is(q, "(", "punc") && !(p.t === "id" || p.t === "str" || (p.t === "punc" && [")", "]", "."].includes(p.v)) || (p.t === "kw" && !["return", "yield", "in", "else"].includes(p.v)) || (p.t === "op" && p.v === ">" ));
  }
  // the expression tree over sig [a, b), or null when it isn't one the browser reads. Nodes:
  // {k: "leaf", r, compound} {k: "tuple", parts: [node]} {k: "group", obj, fields} {k: "named", r, width} {k: "bin", op, l, x, w}
  function tupleTree(project, K, a, b, depth) {
    const { S, match, is, isOpen, chain, parts } = K;
    const operands = [], ops = [];
    let q = a;
    const operand = () => {
      const x = S(q);
      if (x.t === "num") return { k: "leaf", r: [q, ++q] };
      if (freeParen(K, q)) {
        const close = match.get(q), ps = parts(q);
        const start = q; q = close + 1;
        if (ps.length >= 2) {
          const nodes = ps.map(([pa, pb]) => tupleTree(project, K, pa, pb, depth + 1) || { k: "leaf", r: [pa, pb], compound: true });
          if (nodes.some(n => tupleWidth(n))) return null;                  // a tuple of tuples: not per component
          return { k: "tuple", parts: nodes, r: [start, q] };
        }
        if (ps.length !== 1) return null;
        return tupleTree(project, K, ps[0][0], ps[0][1], depth + 1);
      }
      const start = q;
      let e = chain(q), calls = false;
      if (e < 0) return null;
      for (;;) {   // calls, indexes and members after them: f(x).rgb, xs[i].r
        if (is(e, ".") && is(e + 1, "(")) {                                  // x.(r, a): an ad-hoc group
          const fields = parts(e + 1).map(([x1, y1]) => (y1 === x1 + 1 && S(x1).t === "id" ? S(x1).v : null));
          q = match.get(e + 1) + 1;
          return fields.length > 1 && fields.every(Boolean) ? { k: "group", obj: [start, e], fields } : null;
        }
        if (e < b && isOpen(S(e)) && S(e).v !== "{" && S(e).s === S(e - 1).s + S(e - 1).v.length) { e = match.get(e) + 1; calls = true; continue; }
        if (is(e, ".") && (S(e + 1).t === "id" || S(e + 1).t === "kw")) { e += 2; continue; }
        break;
      }
      q = e;
      if (e - start >= 3 && is(e - 2, ".")) {
        const fields = groupFieldsOf(project, S(e - 1).v);
        if (fields) return { k: "group", obj: [start, e - 2], fields, calls };
      }
      if (e === start + 1 && !calls && depth < 4) {
        const w = boundWidth(project, S(start), depth);
        if (w) return { k: "named", r: [start, e], width: w };
      }
      return { k: "leaf", r: [start, e], calls };
    };
    for (;;) {
      if (q >= b) return null;
      const o = operand();
      if (!o || q > b) return null;
      operands.push(o);
      if (q === b) break;
      const op = S(q);
      if (op.t !== "op" || TUPLE_PREC[op.v] === undefined) return null;
      ops.push(op.v); q++;
    }
    // by precedence, `**` to the right
    const build = (lo, hi) => {
      if (lo === hi) return operands[lo];
      let at = -1;
      for (let i = lo; i < hi; i++) {
        const p = TUPLE_PREC[ops[i]];
        if (at < 0 || p < TUPLE_PREC[ops[at]] || (p === TUPLE_PREC[ops[at]] && ops[i] !== "**")) at = i;
      }
      const l = build(lo, at), x = build(at + 1, hi);
      if (!l || !x) return null;
      const lw = tupleWidth(l), xw = tupleWidth(x);
      if (lw && xw && lw !== xw) return null;                                     // two lengths: a compile error
      const repeated = (y, otherW) => y.calls && (y.k === "group" || otherW);       // a call written out once a component
      if (repeated(l, xw) || repeated(x, lw)) return null;
      if (ops[at] === "@") return lw && xw ? { k: "bin", op: "@", l, x, w: null } : (lw || xw ? null : { k: "bin", op: "@", l, x, w: null, plain: true });
      return { k: "bin", op: ops[at], l, x, w: lw || xw || null };
    };
    return build(0, operands.length - 1);
  }
  function tupleWidth(n) {
    return n.k === "tuple" ? n.parts.length : n.k === "group" ? n.fields.length : n.k === "named" ? n.width : n.k === "bin" ? n.w : null;
  }
  // whether a tree has any per-component part, so the browser has something to show
  function perComponent(n) {
    if (!n) return false;
    if (n.k === "bin") return (n.op === "@" && !n.plain) || n.w !== null || perComponent(n.l) || perComponent(n.x);
    return false;
  }
  // the width of a name bound to a tuple: `const REC709 = (54, 183, 19);`, `let rgb = (p >> (24, 16, 8)) & 0xff;`
  function boundWidth(project, t, depth) {
    const id = t.ref !== undefined ? t.ref : t.def;
    const d = id !== undefined && project.defs[id];
    if (!d || !["const", "let", "local", "var"].includes(d.kind)) return null;
    const f = PROJECT_FILES.get(d.file);
    if (!f) return null;
    const K = kit(f), n = f.sig.indexOf(d.tok);
    if (!(K.is(n + 1, "=", "op"))) return null;
    let e = n + 2;
    while (e < f.sig.length && !K.is(e, ";")) { if (K.isOpen(K.S(e))) e = f.match.get(e) || e; e++; }
    const tree = tupleTree(project, K, n + 2, e, depth + 1);
    return tree && tupleWidth(tree);
  }
  // component i of a node: {p: pieces, c: compound (needs parentheses inside another operator)}
  function tupleComponent(n, i) {
    const r = (a, b) => ({ r: [a, b] }), s = v => ({ s: v });
    if (n.k === "leaf") return { p: [r(...n.r)], c: !!n.compound };
    if (n.k === "tuple") return tupleComponent(n.parts[i], 0);
    if (n.k === "group") return { p: [r(...n.obj), s("." + n.fields[i])], c: false };
    if (n.k === "named") return { p: [r(...n.r), s(`[${i}]`)], c: false };
    if (n.op === "@") return tupleWhole(n);
    const l = tupleWidth(n.l) ? tupleComponent(n.l, i) : tupleWhole(n.l);
    const x = tupleWidth(n.x) ? tupleComponent(n.x, i) : tupleWhole(n.x);
    const right = n.x.k === "tuple" ? n.x.parts[i] : n.x;
    if ((n.op === ">>" || n.op === "<<") && right.zero) return l;
    return { p: [...wrap(l), s(` ${n.op} `), ...wrap(x)], c: true };
  }
  function wrap(part) { return part.c ? [{ s: "(" }, ...part.p, { s: ")" }] : part.p; }
  // a scalar node as a whole: a leaf, an operator over scalars, or a dot product written out
  function tupleWhole(n) {
    if (n.k !== "bin") return tupleComponent(n, 0);
    if (n.op === "@" && !n.plain) {
      const w = tupleWidth(n.l), out = [];
      for (let i = 0; i < w; i++) {
        if (i) out.push({ s: " + " });
        out.push(...wrap(tupleComponent(n.l, i)), { s: " * " }, ...wrap(tupleComponent(n.x, i)));
      }
      return { p: out, c: true };
    }
    return { p: [...wrap(tupleWhole(n.l)), { s: ` ${n.op} ` }, ...wrap(tupleWhole(n.x))], c: true };
  }
  // drops `>> 0` and `<< 0`: the shift by zero a broadcast over (16, 8, 0) makes
  function markZeros(K, n) {
    if (!n) return;
    if (n.k === "leaf" && n.r[1] === n.r[0] + 1 && K.S(n.r[0]).t === "num" && /^0+$/.test(K.S(n.r[0]).v)) n.zero = true;
    if (n.k === "tuple") n.parts.forEach(x => markZeros(K, x));
    if (n.k === "bin") { markZeros(K, n.l); markZeros(K, n.x); }
  }
  // The per-component expression around the trigger at sig n (an operator next to a tuple, or `@`):
  // {a, b, tree, width} over the widest range that is still a tuple, or null
  function tupleExprAt(project, K, n) {
    const { S, match, isOpen, isClose } = K;
    const x = S(n);
    if (!(x.t === "op" && TUPLE_PREC[x.v] !== undefined)) return null;
    const tupleAt = q => freeParen(K, q) && K.parts(q).length >= 2;
    const nextTo = (isClose(S(n - 1)) && S(n - 1).v === ")" && tupleAt(match.get(n - 1))) || tupleAt(n + 1);
    if (!nextTo && x.v !== "@") return null;
    // out from the operator over operands and operators at its level
    const extend = (a, b) => {
      for (;;) {
        const p = S(a - 1);
        if (isClose(p) && p.v !== "}") { a = match.get(a - 1); continue; }
        if (p.t === "id" || p.t === "num" || (p.t === "kw" && p.v === "this") || (p.t === "punc" && p.v === ".")) { a--; continue; }
        if (p.t === "op" && TUPLE_PREC[p.v] !== undefined && a - 1 > 0) { a--; continue; }
        break;
      }
      for (;;) {
        const p = S(b);
        if (isOpen(p) && p.v !== "{" && p.v !== "${") { b = match.get(b) + 1; continue; }
        if (p.t === "id" || p.t === "num" || (p.t === "kw" && p.v === "this") || (p.t === "punc" && p.v === ".")) { b++; continue; }
        if (p.t === "op" && TUPLE_PREC[p.v] !== undefined) { b++; continue; }
        break;
      }
      return [a, b];
    };
    let [a, b] = extend(n, n + 1);
    let tree = tupleTree(project, K, a, b, 0);
    if (!tree || !perComponent(tree)) return null;
    // a tuple inside parentheses that are an operand themselves: climb, `(p >> (24, 16, 8)) & 0xff`
    while (tupleWidth(tree) && freeParen(K, a - 1) && match.get(a - 1) === b) {
      const [a2, b2] = extend(a - 1, b + 1);
      if (a2 === a - 1 && b2 === b + 1) break;
      const t2 = tupleTree(project, K, a2, b2, 0);
      if (!t2) break;
      [a, b, tree] = [a2, b2, t2];
    }
    markZeros(K, tree);
    return { a, b, tree, width: tupleWidth(tree) };
  }
  // a per-component expression as pieces: a tuple of its components, or a scalar written out
  function tuplePieces(e) {
    if (!e.width) return tupleWhole(e.tree).p;
    const out = [{ s: "(" }];
    for (let i = 0; i < e.width; i++) { if (i) out.push({ s: ", " }); out.push(...tupleComponent(e.tree, i).p); }
    out.push({ s: ")" });
    return out;
  }

  // the struct a binding was read as, when its value is `T.fromBits(…)`: `let c = Rgba.fromBits(p);` -> "Rgba"
  function fromBitsInit(project, d) {
    const f = PROJECT_FILES.get(d.file);
    if (!f) return null;
    const K = kit(f), n = f.sig.indexOf(d.tok);
    return K.is(n + 1, "=", "op") && K.S(n + 2).t === "id" && K.is(n + 3, ".") && K.S(n + 4).v === "fromBits" ? K.S(n + 2).v : null;
  }

  // what @packed and enum backings say, for every file before any view reads a layout
  function indexLayouts(project, file) {
    const S = n => (n >= 0 && n < file.sig.length ? file.toks[file.sig[n]] : { t: "eof", v: "" });
    for (let n = 0; n < file.sig.length; n++) {
      const t = S(n);
      if (t.foreign) continue;
      if (t.t === "attr" && t.v === "@packed") {
        let q = n + 1;
        while (S(q).t === "attr") { q++; if (S(q).v === "(" && file.match.has(q)) q = file.match.get(q) + 1; }
        if (S(q).v === "struct" && S(q + 1).def !== undefined) project.defs[S(q + 1).def].packed = true;
      }
      if (t.t === "kw" && t.v === "enum" && S(n + 1).def !== undefined && S(n + 2).v === ":") project.defs[S(n + 1).def].backing = S(n + 3).v;
    }
  }

  // Which tokens of a file have views, for the viewer to make them hoverable: the `|>` of each pipe, the name of the
  // outer call of each nesting more than two deep, an enum-keyed object's name, a @packed struct's name (and its
  // uses, and `T.fromBits`), the operator of a per-component tuple expression, and `@main` on a function.
  function indexViews(project, file) {
    const K = kit(file);
    const { S, sig, callAt, depth, parts, argCall } = K;
    file.views = new Map();
    const inner = new Set();
    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if (t.foreign) continue;
      if (t.t === "op" && t.v === "|>") { if (!inFanOut(K, n)) file.views.set(sig[n], "pipe"); continue; }
      if (t.t === "kw" && t.v === "flow" && S(n + 1).v === "{") { file.views.set(sig[n], "flow"); continue; }
      if (t.t === "op" && TUPLE_PREC[t.v] !== undefined && tupleExprAt(project, K, n)) { file.views.set(sig[n], "components"); continue; }
      const packed = id => id !== undefined && project.defs[id].packed && project.defs[id].kind === "struct";
      if (t.t === "id" && packed(t.ref)) file.views.set(sig[n], "bits");
      if (t.t === "id" && ["fromBits", "toBits"].includes(t.v) && S(n - 1).v === ".") {
        const owner = S(n - 2);
        const od = owner.ref !== undefined ? project.defs[owner.ref] : owner.def !== undefined ? project.defs[owner.def] : null;
        const typeName = od && (od.kind === "struct" ? od.name : typeOfDef(project, od) || fromBitsInit(project, od));
        const d = typeName && (project.byName.get(typeName) || []).find(x => x.packed && x.kind === "struct");
        if (d) { t.layoutOf = d.id; file.views.set(sig[n], "bits"); }
      }
      const c = t.t === "id" || t.t === "kw" ? callAt(n) : null;
      if (c && depth(c) >= 3) {
        for (const p of parts(c.open)) { const k = argCall(p); if (k) inner.add(k.a); }
        if (!inner.has(n)) file.views.set(sig[c.name], "nested");
      }
      // name: {[k in E]: T} = { … }
      if (t.isDecl && S(n + 1).v === ":" && S(n + 2).v === "{" && S(n + 3).v === "[" && S(n + 5).v === "in") {
        const close = file.match.get(n + 2);
        if (S(close + 1).v === "=" && S(close + 2).v === "{") {
          const d = project.defs[t.def]; d.keyed = { open: close + 2, enumName: K.text(n + 6, file.match.get(n + 3)) };
          file.views.set(sig[n], "table");
        }
      }
      if (t.isDecl && t.def !== undefined && S(n - 1).v === "struct" && project.defs[t.def].packed) file.views.set(sig[n], "bits");
      // @main on a function: its command line
      if (t.t === "attr" && t.v === "@main") {
        let q = n + 1;
        while (S(q).t === "attr") { q++; if (S(q).v === "(" && file.match.has(q)) q = file.match.get(q) + 1; }
        if (S(q).v === "async") q++;
        const d = S(q).v === "function" && S(q + 1).def !== undefined ? project.defs[S(q + 1).def] : null;
        if (d && d.params) { t.mainOf = d.id; file.views.set(sig[n], "command"); }
        // go to definition: the preset in std.cli
        const lib = (project.byName.get("main") || []).find(x => x.file === STD_CLI_PATH && x.kind === "function");
        if (lib) { t.ref = lib.id; lib.refs.push({ file: file.path, tok: sig[n], line: t.line }); }
      }
      // `shape is Circle` with Circle a type: `is` compares values, so the value can never equal it (Patterns)
      if (t.t === "kw" && t.v === "is") {
        const lint = isTypeLint(project, K, n);
        if (lint) { t.lint = lint; file.views.set(sig[n], "lint"); for (let q = lint.from; q <= lint.to; q++) if (S(q).t === "id") { S(q).lint = lint; file.views.set(sig[q], "lint"); } }
      }
      // a `ref` parameter, where it is declared and used: passed by reference (Values and references)
      if (t.t === "id" && !file.views.has(sig[n])) {
        const id = t.def !== undefined ? t.def : t.ref;
        if (id !== undefined && project.defs[id].kind === "param" && project.defs[id].byRef) file.views.set(sig[n], "byref");
      }
      // std.cli.parse and the rest: the library's own declarations
      if (t.t === "id" && t.v === "std" && S(n + 1).v === "." && S(n + 2).v === "cli" && S(n + 3).v === "." && S(n + 4).t === "id") {
        const x = S(n + 4), lib = (project.byName.get(x.v) || []).find(y => y.file === STD_CLI_PATH && !y.owner);
        if (lib && x.ref === undefined) { x.ref = lib.id; lib.refs.push({ file: file.path, tok: sig[n + 4], line: x.line }); }
      }
    }
  }

  // `x is T` where T is a type the project declares: `is` compares values, and a value never equals a type. A type
  // check is `typeof x is T` or a typed binding (`x is let c: T`), so neither is flagged, and neither is a value whose
  // own type is `type` (`f.type is Ref`, reflection). {from, to, text}: the type's tokens and the warning
  function isTypeLint(project, K, n) {
    const { S } = K;
    let a = n - 1;                                           // the left operand: a dotted name, `this`, or a call's close
    if (S(a).v === ")" && K.match.has(a)) return null;
    while (a >= 2 && S(a - 1).v === "." && (S(a - 2).t === "id" || S(a - 2).t === "kw")) a -= 2;
    if (!(S(a).t === "id" || (S(a).t === "kw" && S(a).v === "this"))) return null;
    if (S(a - 1).t === "kw" && S(a - 1).v === "typeof") return null;
    if (S(n - 1).v === "type") return null;
    let b = n + 1;
    if (S(b).t === "kw" && S(b).v === "not") b++;
    if (S(b).t !== "id") return null;
    let e = b;
    while (S(e + 1).v === "." && S(e + 2).t === "id") e += 2;
    if (["(", "<", "."].includes(S(e + 1).v)) return null;         // a member with its fields, a generic: a pattern
    const last = S(e);
    const d = last.ref !== undefined ? project.defs[last.ref] : null;
    if (!d || !["record", "struct", "class", "trait", "interface", "type", "newtype", "enum"].includes(d.kind)) return null;
    if (d.kind === "enum" && d.owner) return null;                   // a nested enum group: `is` tests membership
    const lhs = K.text(a, n), ty = K.text(b, e + 1);
    return { from: b, to: e, text: `${ty} is a type, and ${lhs} can never equal it: did you mean \`typeof ${lhs} is ${ty}\`?` };
  }

  // The command line a @main function implies, read from its signature and doc comments as std.cli.parse reads a
  // record (Program entry): required parameters positional unless after `*`, defaulted ones options, a tuple one value
  // per element, a bool with a default a flag, @short, @env, @flag, @positional and @choices on a parameter, and a
  // parameter whose type is an enum with data its subcommands, each read the same way.
  // {usage, about, rows: [[argument, type, default, help]], subcommands: [{name, usage, about, rows}]}
  function commandLine(project, file, d) {
    const K = kit(file);
    const kebab = s => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
    const meta = s => kebab(s).replace(/-/g, "_").toUpperCase();
    const unquote = s => s.trim().replace(/^"|"$/g, "");
    const docOf = doc => {
      const lines = (doc || "").split("\n"), first = lines.findIndex(l => l.startsWith("@")), helps = {};
      let cur = null;
      for (const l of first < 0 ? [] : lines.slice(first)) {
        const m = l.match(/^@param\s+(\w+)\s*(.*)$/);
        if (m) { cur = m[1]; helps[cur] = m[2]; } else if (l.startsWith("@")) cur = null; else if (cur) helps[cur] += " " + l.trim();
      }
      return { about: (first < 0 ? lines : lines.slice(0, first)).join(" ").replace(/\s+/g, " ").trim(), helps };
    };
    const enumOf = type => (project.byName.get(type.replace(/^\?/, "")) || []).find(x => x.kind === "enum");
    const membersOf = en => project.defs.filter(x => x.kind === "member" && x.owner === en.name && x.file === en.file);
    const read = (prog, params, doc) => {
      const { about, helps } = docOf(doc);
      const usage = [prog], rows = [], subcommands = [];
      let tail = null;
      for (const p of params.filter(x => !x.context && !x.star)) {
        const at = name => (p.attrs || []).find(a => a.name === name);
        const arg = a => (a && a.args ? K.text(a.args[0], a.args[1]) : "");
        let help = (helps[p.name] || "").trim();
        const dflt = p.dflt ? K.text(p.dflt[0], p.dflt[1]) : null;
        const en = enumOf(p.type), members = en ? membersOf(en) : [];
        if (members.some(m => m.params)) {                      // an enum with data: its subcommands
          const names = `{${members.map(m => kebab(m.name)).join(",")}}`;
          tail = `${names} ...`;
          rows.push([names, p.type, "", help || "the subcommand, then its own arguments"]);
          for (const m of members) {
            const sub = read(`${prog} ${kebab(m.name)}`, m.params || [], m.doc);
            subcommands.push(Object.assign({ name: kebab(m.name) }, sub));
          }
          continue;
        }
        const tuple = p.type.match(/^\((.*)\)$/);
        const arity = tuple ? tuple[1].split(",").filter(x => x.trim()).length : 1;
        let metas = [meta(p.name)];
        if (arity > 1) {
          const named = help.match(/^((?:[A-Z][A-Z0-9_]*\s+)*[A-Z][A-Z0-9_]*)\s*:\s*/);
          const words = named ? named[1].split(/\s+/) : [];
          if (words.length === arity) { metas = words; help = help.slice(named[0].length); }
          else metas = Array.from({ length: arity }, (_, i) => `${meta(p.name)}${i + 1}`);
        } else if (at("@choices")) metas = [`{${arg(at("@choices")).split(",").map(unquote).join(",")}}`];
        else if (/^list\[/.test(p.type)) metas = [`${meta(p.name)}...`];
        else if (members.length) metas = [`{${members.map(m => m.name).join(",")}}`];
        const flag = p.type === "bool" && (dflt !== null || !!at("@flag"));
        const off = flag && dflt === "true";                    // a flag that turns a true default off
        const short = at("@short") && !off ? `-${unquote(arg(at("@short")))}` : null;
        const long = `--${off ? "no-" : ""}${kebab(p.name)}`;
        const positional = !flag && (!!at("@positional") || (!p.optional && !p.kwOnly));
        const env = at("@env") ? unquote(arg(at("@env"))) : null;
        const names = short ? `${short}, ${long}` : long;
        let shown, inUsage;
        if (positional) { shown = metas.join(" "); inUsage = p.optional ? `[${shown}]` : shown; }
        else if (flag) { shown = names; inUsage = `[${short || long}]`; }
        else {
          shown = `${names} ${metas.join(" ")}`;
          inUsage = `${short || long} ${metas.join(" ")}`;
          if (p.optional || env) inUsage = `[${inUsage}]`;
        }
        usage.push(inUsage);
        if (env) help = `${help}${help ? "; " : ""}else $${env}`;
        rows.push([shown, p.type, dflt !== null ? dflt : flag ? "false" : positional || env ? "" : "required", help]);
      }
      if (tail) usage.push(tail);
      rows.push(["-h, --help", "", "", "prints this"]);
      return { usage: "usage: " + usage.join(" "), about, rows, subcommands };
    };
    return read(file.path.split("/").pop().replace(/\.tspx?$/, ""), d.params, d.doc);
  }

  // The views of the token at raw index k: [{kind: "nested" | "pipe" | "graph" | "table" | "bits" | "components" | "command", …}]
  function viewsAt(project, file, k) {
    const kind = file.views && file.views.get(k);
    if (!kind) return [];
    const K = kit(file);
    const n = file.sig.indexOf(k);
    if (kind === "pipe") {
      const pipe = pipeAt(K, n);
      if (!pipe) return [];
      const stages = [pipe.head, ...pipe.stages].map(([a, b], i) => {
        const fan = i > 0 && fanOut(K, a, b);                              // a tuple at the head is a join, not a fan-out
        return fan ? { branches: fan.map(br => ({ name: br.name, stages: br.stages.map(st => K.text(...st)) })) } : K.text(a, b);
      });
      return [{ kind: "nested", title: "the same, as nested calls", text: piecesText(K, pipeNested(K, pipe)) },
        { kind: "graph", title: stages.some(x => x.branches) ? "its stages: the value fans out, then joins" : "its stages", stages }];
    }
    if (kind === "flow") {
      const g = inlineFlow(K, n);
      // `flow`: the same body as a declared flow's, for the Graph view's drawing. It has no inputs of its own: what it
      // reads from around it stays text
      const flow = g && { name: "flow", inline: true, line: K.S(n).line, params: [], nodes: flowNodes(file, n + 1, K.match.get(n + 1), new Set(), null),
        def: { id: `inline:${file.path}:${k}`, file: file.path } };
      return g ? [{ kind: "flow", title: "its graph: each node, and the nodes it reads", nodes: g.nodes, out: g.out, flow }] : [];
    }
    if (kind === "nested") {
      let a = n; while (a >= 2 && K.S(a - 1).v === "." && (K.S(a - 2).t === "id" || K.S(a - 2).t === "kw")) a -= 2;
      const c = K.callAt(a);
      if (!c) return [];
      const { head, stages } = callPipe(K, c);
      return [{ kind: "pipe", title: "the same, as a pipe", text: pipeText(K, head, stages) }];
    }
    if (kind === "components") {
      const e = tupleExprAt(project, K, n);
      if (!e) return [];
      return [{ kind: "components", title: e.width ? `the same, per component: ${e.width} of them` : "the same, written out", text: piecesText(K, tuplePieces(e)) }];
    }
    const tk = file.toks[k];
    if (kind === "lint" && tk.lint) return [{ kind: "note", warn: true, title: "warning: is compares values", text: tk.lint.text }];
    const d = project.defs[tk.def !== undefined ? tk.def : tk.layoutOf !== undefined ? tk.layoutOf : tk.ref];
    if (kind === "byref" && d) return [{ kind: "note", title: `changes ${d.name}: passed by reference`,
      text: `${d.name} is passed by reference (ref): a change to it changes the caller's value, and a call passes it as ref, f(ref x). Without ref a ${typeOfDef(project, d) || "copyable value"} would be copied in.` }];
    if (kind === "table" && d && d.keyed) {
      const rows = keyedRows(K, d.keyed.open, "");
      return rows ? [{ kind: "table", title: `one row per ${d.keyed.enumName}`, head: [d.keyed.enumName, "value"], rows }] : [];
    }
    if (kind === "command" && tk.mainOf !== undefined) {
      const d = project.defs[tk.mainOf];
      return [Object.assign({ kind: "command", title: `the command line ${d.name} implies`, head: ["argument", "type", "default", "help"] }, commandLine(project, file, d))];
    }
    if (kind === "bits" && d) {
      const lay = packedLayout(project, d);
      const title = tk.layoutOf !== undefined ? `${d.name}.${tk.v}: ${lay.total === null ? "its" : `a u${lay.total},`} bit layout, lowest bit first` : "bit layout, lowest bit first";
      return [{ kind: "bits", title, fields: lay.fields, total: lay.total }];
    }
    return [];
  }

  // ---------- the familiar form ----------
  // The whole file with each TSP idiom written the way a TS or JS reader knows it, the pairs of the spec's "Two ways":
  // pipes as nested calls, `for x in xs` as `for (const x of xs)`, comprehensions as .filter().map(), `?T` and `orelse`
  // as `T | null` and `??`, `!T` and `try` as exceptions with try/catch, `defer` as `finally`, swizzle groups field by
  // field, `where` as locals first, `with` as a spread copy. Returns {items: [{t, k}], marks: Map(raw index -> why)}:
  // an item is an original token (k is its index, so hover and go to definition still work) or new text (no k).
  function familiar(project, file) {
    const K = kit(file);
    const { toks, sig, match, S, is, isOpen, isClose, parts, chain, callIs, text, enclosing, lineStart, indentOf } = K;
    const sigAt = new Map(sig.map((k, n) => [k, n]));
    const edits = [];
    const marks = new Map();
    const mark = (n, why) => { if (!marks.has(sig[n])) marks.set(sig[n], why); };
    const add = (a, b, out, extra) => {
      for (const e of edits) {
        const nests = (e.a <= a && b <= e.b) || (a <= e.a && e.b <= b);
        if (a < e.b && e.a < b && (!nests || (e.a === a && e.b === b))) { mark(a, "it overlaps another rewrite"); return false; }
      }
      edits.push(Object.assign({ a, b, out }, extra || {}));
      return true;
    };
    const r = (a, b) => ({ r: [a, b] });
    const s = v => ({ s: v });
    const nl = ind => ({ s: "\n" + ind });
    // the end (exclusive) of the statement starting at sig q: its `;`, or the end of the enclosing group
    const stmtEnd = q => { for (let e = q; e < sig.length; e++) { const x = S(e); if (isOpen(x)) { e = match.get(e) || e; continue; } if (isClose(x)) return e; if (is(e, ";", "punc")) return e + 1; } return sig.length; };
    // where the statement holding sig n starts: after `;`, `{` or a block's `}` on an earlier line
    const stmtStart = n => {
      let q = n;
      for (let m = n - 1; m >= 0; m--) {
        const x = S(m);
        if (isClose(x)) { if (x.v === "}" && S(q).line > x.line) break; const o = match.get(m); if (o === undefined) break; m = o; q = m; continue; }
        if (isOpen(x) || is(m, ";", "punc")) break;
        q = m;
      }
      return q;
    };
    // JSX at sig a..b as template text: `{x}` as `${x}`, `name={x}` as `name="${x}"`, and `name={if (c) { "v" }}` (left
    // out when None) as `<? if (c) { ?> name="v"<? } ?>`
    const jsxAsText = (a, b) => {
      let out = "";
      for (let k = sig[a]; k <= sig[b - 1];) {
        const t = toks[k], n = sigAt.get(k);
        const attr = t.t === "jattr" && is(n + 1, "=") && is(n + 2, "{") && match.has(n + 2);
        const open = attr ? n + 2 : n !== undefined && t.t === "punc" && t.v === "{" && match.has(n) ? n : -1;
        if (open < 0) { out += t.v; k++; continue; }
        const close = match.get(open), expr = text(open + 1, close);
        const cond = /^if\s*\(([\s\S]*)\)\s*\{\s*("[^"]*"|'[^']*')\s*\}$/.exec(expr);
        if (!attr) out += "${" + expr + "}";
        else if (cond) out = out.replace(/[ \t]+$/, "") + `<? if (${cond[1]}) { ?> ${t.v}=${cond[2]}<? } ?>`;
        else out += `${t.v}="\${${expr}}"`;
        k = sig[close] + 1;
      }
      return out;
    };
    // whether sig i sits inside a group opened after sig a (so an operator there belongs to a nested expression)
    const enclosingWithin = (a, i) => { const o = enclosing(i); return o >= a; };
    // the fields a member name stands for, when it is a group: `.rgb` (declared, or a swizzle's letters), else null
    const groupFields = name => groupFieldsOf(project, name);
    // a group at sig a to b: `obj.rgb` or `obj.(r, a)`. {obj: [a, e), fields}
    const groupAt = (a, b) => {
      const e = chain(a);
      if (e === b && e - a >= 3 && is(e - 2, ".")) { const f = groupFields(S(e - 1).v); return f ? { obj: [a, e - 2], fields: f } : null; }
      if (e > 0 && is(e, ".") && is(e + 1, "(") && match.get(e + 1) === b - 1) {
        const fields = parts(e + 1).map(([x, y]) => (y === x + 1 && S(x).t === "id" ? S(x).v : null));
        return fields.every(Boolean) && fields.length > 1 ? { obj: [a, e], fields } : null;
      }
      return null;
    };

    for (let n = 0; n < sig.length; n++) {
      const x = S(n);
      if (x.foreign) continue;
      // pipes: the nested calls they mean
      if (x.t === "op" && x.v === "|>") {
        if (inFanOut(K, n)) continue;                                       // a branch: its pipe rewrites it
        const pipe = pipeAt(K, n);
        if (!pipe) { mark(n, "a pipe the browser can't read"); continue; }
        if (pipe.cuts[0] !== n) continue;
        const each = pipeEach(K, pipe);
        // in a template, `${ rows |> map(r => <li>…</li>) }`: the text-mode loop it stands for
        const body = each && each.map && each.map.length === 1 && each.map[0].r;
        if (file.kind === "template" && body && !each.sink && S(body[0]).t === "jsx" && is(pipe.start - 1, "${") && is(pipe.end, "}")
            && each.filters.every(f => f.length === 1 && f[0].r)) {
          const cond = each.filters.map(f => text(...f[0].r)).join(" && ");
          const lines = jsxAsText(body[0], body[1]).split("\n");
          const ind = Math.min(...lines.slice(1).filter(l => l.trim()).map(l => /^ */.exec(l)[0].length), Infinity);
          const markup = [lines[0], ...lines.slice(1).map(l => l.slice(Number.isFinite(ind) ? ind : 0))].join("\n");
          add(pipe.start - 1, pipe.end + 1, [s(`<? for ${each.param} in ${text(...pipe.head)} { ?>\n` + (cond ? `<? if (${cond}) { ?>\n` : "")
            + markup + "\n" + (cond ? "<? } ?>\n" : "") + "<? } ?>")]);
          continue;
        }
        const head = [r(...pipe.head)];
        const cond = each && each.filters.flatMap((f, i) => [...(i ? [s(" && ")] : []), ...(each.filters.length > 1 ? [s("("), ...f, s(")")] : f)]);
        const statement = (pipe.start === 0 || ["{", "}", ";"].includes(S(pipe.start - 1).v) || lineStart(pipe.start)) && is(pipe.end, ";");
        if (each && each.map && !each.sink && statement) {
          // a pipe run for its effects: the loop it stands for
          const body = each.block ? [r(...each.block)] : [s("{ "), ...(cond.length ? [s("if ("), ...cond, s(") ")] : []), ...each.map, s("; }")];
          add(pipe.start, pipe.end + 1, [s(`for (const ${each.param} of `), ...head, s(") "), ...body]);
        } else if (each && !each.block && !statement && (each.map || cond.length)) {
          // a pipe that keeps items: the comprehension, Python's form
          const comp = [s("["), ...(each.map || [s(each.param)]), s(` for ${each.param} in `), ...head, ...(cond.length ? [s(" if "), ...cond] : []), s("]")];
          add(pipe.start, pipe.end, !each.sink || each.sink === "list" ? comp : [s(`${each.sink}(`), ...comp, s(")")]);
        } else add(pipe.start, pipe.end, pipeNested(K, pipe));
        continue;
      }
      // all(a, b, any(c, d)) as a && b && (c || d): the chain of && and || it stands for
      if (x.t === "id" && ["all", "any"].includes(x.v) && is(n + 1, "(") && S(n - 1).v !== "." && S(n - 1).v !== "|>") {
        const args = parts(n + 1);
        if (args.length >= 2) {
          const compound = ([a, b]) => (["all", "any"].includes(S(a).v) && is(a + 1, "(") && match.get(a + 1) === b - 1)
            || [...Array(b - a).keys()].some(i => S(a + i).t === "op" && ["&&", "||", "|"].includes(S(a + i).v) && !enclosingWithin(a, a + i));   // `x is .A | .B` becomes || too
          const op = x.v === "all" ? " && " : " || ";
          add(n, match.get(n + 1) + 1, args.flatMap((g, i) => [...(i ? [s(op)] : []), ...(compound(g) ? [s("("), r(...g), s(")")] : [r(...g)])]));
        }
      }
      // x is .A | .B as x is .A || x is .B
      if (x.t === "kw" && x.v === "is") {
        let a = n - 1;
        while (a >= 2 && is(a - 1, ".") && (S(a - 2).t === "id" || S(a - 2).t === "kw")) a -= 2;
        const alts = []; let from = n + 1, q = n + 1;
        for (; q < sig.length; q++) {
          const y = S(q);
          if (isOpen(y)) { q = match.get(q) || q; continue; }
          if (isClose(y) || (y.t === "punc" && [",", ";"].includes(y.v)) || (y.t === "op" && ["&&", "||", "=>"].includes(y.v)) || (y.t === "punc" && y.v === "{")) break;
          if (y.t === "op" && y.v === "|") { alts.push([from, q]); from = q + 1; }
        }
        if (alts.length && (S(a).t === "id" || S(a).v === "this")) {
          alts.push([from, q]);
          add(a, q, alts.flatMap((g, i) => [...(i ? [s(" || ")] : []), r(a, n + 1), s(" "), r(...g)]));
        }
      }
      // per-component tuples: each component written out, a dot product as its sum
      if (x.t === "op" && TUPLE_PREC[x.v] !== undefined) {
        const e = tupleExprAt(project, K, n);
        if (!e) continue;
        const st = stmtStart(e.a), end = stmtEnd(e.a), names = [];
        let q = st + 1;
        if (S(st).t === "kw" && ["let", "const"].includes(S(st).v)) while (S(q).t === "id") { names.push(q); if (is(q + 1, ",")) q += 2; else { q++; break; } }
        if (names.length > 1 && names.length === e.width && is(q, "=", "op") && q + 1 === e.a && is(e.b, ";") && end === e.b + 1) {
          // let r, g, b = (hex >> (16, 8, 0)) & 0xff;  ->  one let a component
          const ind = indentOf(st);
          add(st, end, names.flatMap((v, i) => [...(i ? [nl(ind)] : []), s(S(st).v + " "), r(v, v + 1), s(" = "), ...tupleComponent(e.tree, i).p, s(";")]));
          n = end - 1;
        } else { add(e.a, e.b, tuplePieces(e)); n = e.b - 1; }
        continue;
      }
      if (x.t === "kw" && x.v === "for" && !(S(n - 1).t === "kw" && ["comptime", "parallel"].includes(S(n - 1).v))) {
        const o = enclosing(n);
        if (o >= 0 && S(o).v !== "{") continue;                                // a comprehension's for: below
        if (!(lineStart(n) || ["{", ";", "}"].includes(S(n - 1).v))) continue;
        const vars = []; let q = n + 1;
        while (S(q).t === "id") { vars.push(q); if (is(q + 1, ",")) q += 2; else { q++; break; } }
        let body = -1;
        for (let e = q + 1; e < sig.length; e++) { const y = S(e); if (y.v === "{" && y.t === "punc") { body = e; break; } if (isOpen(y)) { e = match.get(e) || e; continue; } if (is(e, ";")) break; }
        if (!vars.length || !is(q, "in") || body < 0) { mark(n, "a for loop the browser can't read"); continue; }
        let dots = -1;
        for (let e = q + 1; e < body; e++) { if (isOpen(S(e))) { e = match.get(e) || e; continue; } if (S(e).t === "op" && ["..", "..="].includes(S(e).v)) dots = e; }
        if (dots >= 0 && vars.length === 1) {
          const v = S(vars[0]).v;
          add(n, body, [s(`for (let ${v} = `), r(q + 1, dots), s(`; ${v} ${S(dots).v === "..=" ? "<=" : "<"} `), r(dots + 1, body), s(`; ${v}++)`)]);
        } else {
          const target = vars.length === 1 ? [r(vars[0], vars[0] + 1)] : [s("["), r(vars[0], vars[vars.length - 1] + 1), s("]")];
          add(n, body, [s("for (const "), ...target, s(" of "), r(q + 1, body), s(")")]);
        }
        continue;
      }
      // comprehensions: [e for x in xs if c] as xs.filter(x => c).map(x => e)
      if ((x.v === "[" || x.v === "{") && x.t === "punc" && match.has(n)) {
        const close = match.get(n);
        const cuts = [];
        for (let q = n + 1; q < close; q++) { const y = S(q); if (isOpen(y)) { q = match.get(q) || q; continue; } if (y.t === "kw" && (y.v === "for" || y.v === "if")) cuts.push(q); }
        const fors = cuts.filter(q => S(q).v === "for");
        if (!fors.length || cuts[0] !== fors[0] || cuts[0] === n + 1) continue;
        if (x.v === "{" && (lineStart(fors[0]) || [";", "{", "}"].includes(S(fors[0] - 1).v))) continue;   // a block with a loop in it
        const clauses = [];
        for (let i = 0; i < cuts.length; i++) {
          const q = cuts[i], end = i + 1 < cuts.length ? cuts[i + 1] : close;
          if (S(q).v === "for") {
            const vars = []; let v = q + 1;
            while (S(v).t === "id") { vars.push(v); if (is(v + 1, ",")) v += 2; else { v++; break; } }
            if (!vars.length || !is(v, "in")) { clauses.length = 0; break; }
            clauses.push({ vars, xs: [v + 1, end], ifs: [] });
          } else clauses[clauses.length - 1].ifs.push([q + 1, end]);
        }
        if (!clauses.length || clauses.length > 2) { mark(n, clauses.length ? "a comprehension with more than two for clauses" : "a comprehension the browser can't read"); continue; }
        let elem = [n + 1, fors[0]];
        let pair = null;
        if (x.v === "{") {
          let colon = -1;
          for (let q = elem[0]; q < elem[1]; q++) { if (isOpen(S(q))) { q = match.get(q) || q; continue; } if (is(q, ":", "punc")) { colon = q; break; } }
          if (colon < 0) { mark(n, "a comprehension the browser can't read"); continue; }
          pair = [[elem[0], colon], [colon + 1, elem[1]]];
        }
        const param = c => (c.vars.length === 1 ? [r(c.vars[0], c.vars[0] + 1)] : [s("(["), r(c.vars[0], c.vars[c.vars.length - 1] + 1), s("])")]);
        const primary = ([a, b]) => { if (chain(a) === b) return true; for (let q = a; q < b; q++) { const y = S(q); if (isOpen(y)) { q = match.get(q) || q; continue; } if (y.t === "op" || y.t === "kw") return false; } return true; };
        const source = c => (primary(c.xs) ? [r(...c.xs)] : [s("("), r(...c.xs), s(")")]);
        const filters = c => c.ifs.flatMap(f => [s(".filter("), ...param(c), s(" => "), r(...f), s(")")]);
        const last = clauses[clauses.length - 1];
        const lastVar = last.vars.length === 1 && elem[1] === elem[0] + 1 && S(elem[0]).v === S(last.vars[0]).v;
        const body = pair ? [s("["), r(...pair[0]), s(", "), r(...pair[1]), s("]")] : [r(...elem)];
        // the item itself, unfiltered: a copy of the list
        if (lastVar && !pair && clauses.length === 1 && !last.ifs.length) { add(n, close + 1, [s("[..."), r(...last.xs), s("]")]); continue; }
        let chainOut = [...source(last), ...filters(last), ...(lastVar && !pair ? [] : [s(".map("), ...param(last), s(" => "), ...body, s(")")])];
        if (clauses.length === 2) {
          const first = clauses[0];
          chainOut = [...source(first), ...filters(first), s(".flatMap("), ...param(first), s(" => "), ...chainOut, s(")")];
        }
        if (pair) chainOut = [s("Object.fromEntries("), ...chainOut, s(")")];
        add(n, close + 1, chainOut);
        continue;
      }
      // ?T in a type: T | null
      if (x.t === "op" && x.v === "?" && S(n + 1).s === x.s + 1 && ["id", "punc", "op"].includes(S(n + 1).t)) {
        const y = S(n + 1);
        if (y.t === "op" && y.v === "*") { mark(n, "an optional pointer"); continue; }
        let e = -1;
        if (y.t === "id") { e = chain(n + 1); if (e > 0 && is(e, "[") ) e = match.get(e) + 1; }
        else if (y.v === "(" && y.t === "punc") e = match.get(n + 1) + 1;
        if (e > 0) add(n, e, [r(n + 1, e), s(" | null")]);
        continue;
      }
      if (x.t === "kw" && x.v === "orelse") {
        const jump = S(n + 1);
        if (!((jump.t === "kw" && ["return", "continue", "break", "goto"].includes(jump.v)) || (jump.t === "id" && jump.v === "panic"))) { add(n, n + 1, [s("??")]); continue; }
        // let x = f() orelse return …;  ->  let x = f(); if (x === null) return …;
        const st = stmtStart(n), end = stmtEnd(n);
        if (S(st).t === "kw" && ["let", "const"].includes(S(st).v) && S(st + 1).t === "id" && is(st + 2, "=", "op") && is(end - 1, ";")) {
          const ind = indentOf(st);
          add(st, end, [r(st, n), s(";"), nl(ind), s(`if (${S(st + 1).v} === null) `), r(n + 1, end)]);
        } else mark(n, "orelse with a jump, outside a let");
        continue;
      }
      if (x.t === "kw" && x.v === "None") {
        if (is(n + 1, ".")) { mark(n, "None with a reason"); continue; }
        if (is(n + 1, "=>")) continue;                                                     // a switch arm
        if (S(n - 1).t === "kw" && S(n - 1).v === "is") add(n - 1, n + 1, [s("=== null")]);
        else if (S(n - 1).t === "kw" && S(n - 1).v === "not" && S(n - 2).v === "is") add(n - 2, n + 1, [s("!== null")]);
        else add(n, n + 1, [s("null")]);
        continue;
      }
      if (x.t === "id" && x.v === "Some" && is(n + 1, "(") && !(S(n - 1).t === "kw" && S(n - 1).v === "is") && !is(match.get(n + 1) + 1, "=>")) {
        add(n, match.get(n + 1) + 1, [r(n + 2, match.get(n + 1))]);
        continue;
      }
      // !T and E!T in a type: the error is thrown, not returned
      const typeAhead = y => (y.t === "id" && (/^[A-Z]/.test(y.v) || BUILTIN_TYPES.has(y.v))) || (y.t === "op" && y.v === "?") || (y.t === "punc" && ["(", "["].includes(y.v));
      if (x.t === "op" && x.v === "!" && S(n + 1).s === x.s + 1 && typeAhead(S(n + 1)) && [":", "=>"].includes(S(n - 1).v)) { add(n, n + 1, []); continue; }
      if (x.t === "id" && is(n + 1, "!", "op") && S(n + 1).s === x.s + x.v.length && S(n + 2).s === S(n + 1).s + 1 && typeAhead(S(n + 2)) && is(n - 1, ":")) { add(n, n + 2, []); n++; continue; }
      if (x.t === "kw" && x.v === "try" && !is(n + 1, "{")) { add(n, n + 1, [], { eatWs: true }); continue; }
      if (x.t === "kw" && x.v === "return" && S(n + 1).t === "id" && S(n + 1).v === "Err" && is(n + 2, "(")) {
        const close = match.get(n + 2);
        add(n, close + 1, [s("throw new Error("), r(n + 3, close), s(")")]);
        continue;
      }
      if (x.t === "kw" && x.v === "return" && S(n + 1).t === "kw" && S(n + 1).v === "error" && is(n + 2, ".") && S(n + 3).t === "id") {
        add(n, n + 4, [s(`throw new Error("${S(n + 3).v}")`)]);
        continue;
      }
      // x catch |e| handler: try { } catch (e) { }
      if (x.t === "kw" && x.v === "catch") {
        const named = is(n + 1, "|") && S(n + 2).t === "id" && is(n + 3, "|");
        const h = named ? n + 4 : n + 1, e = named ? S(n + 2).v : "e";
        const st = stmtStart(n), end = stmtEnd(n);
        const letForm = S(st).t === "kw" && ["let", "const"].includes(S(st).v) && S(st + 1).t === "id" && is(st + 2, "=", "op") && is(end - 1, ";");
        const block = is(h, "{") && match.get(h) === end - 2;
        const plain = (() => { for (let q = h; q < end - 1; q++) { const y = S(q); if (isOpen(y)) { if (y.v === "{") return false; q = match.get(q) || q; continue; } if (y.t === "kw" && ["switch", "return", "goto"].includes(y.v)) return false; } return h < end - 1; })();
        if (!letForm || !(block || plain)) { mark(n, "a catch the browser can't rewrite"); continue; }
        const ind = indentOf(st), name = S(st + 1).v;
        const head = [s(`let ${name};`), nl(ind), s("try {"), nl(ind + "    "), s(`${name} = `), r(st + 3, n), s(";"), nl(ind), s(`} catch (${e}) `)];
        add(st, end, block ? [...head, r(h, end - 1)] : [...head, s("{"), nl(ind + "    "), s(`${name} = `), r(h, end - 1), s(";"), nl(ind), s("}")]);
        continue;
      }
      // defer s;  rest  ->  try { rest } finally { s; }
      if (x.t === "kw" && (x.v === "defer" || x.v === "errdefer")) {
        const o = enclosing(n), end = stmtEnd(n);
        const close = o >= 0 ? match.get(o) : -1;
        if (o < 0 || S(o).v !== "{" || !is(end - 1, ";") || close <= end) { mark(n, `a ${x.v} the browser can't rewrite`); continue; }
        const ind = indentOf(n);
        const tail = x.v === "defer" ? [s("} finally {"), nl(ind + "    "), r(n + 1, end), nl(ind), s("}")]
          : [s(`} catch (e) {`), nl(ind + "    "), r(n + 1, end), nl(ind + "    "), s("throw e;"), nl(ind), s("}")];
        add(n, close, [s("try {"), { raw: [sig[end - 1] + 1, sig[close - 1]], ind: "    " }, nl(ind), ...tail]);
        continue;
      }
      // e where { a = …; b = …; }  ->  const a = …; const b = …; e
      if (x.t === "kw" && x.v === "where" && is(n + 1, "{")) {
        const st = stmtStart(n), close = match.get(n + 1);
        if (st === n || is(st - 1, "=>")) { mark(n, "a where the browser can't rewrite"); continue; }
        const ind = indentOf(st), out = [];
        for (const [a, b] of parts(n + 1, ";")) {
          if (!(S(a).t === "id" && is(a + 1, "=", "op"))) { out.length = 0; break; }
          out.push(s("const "), r(a, b), s(";"), nl(ind));
        }
        if (!out.length) { mark(n, "a where the browser can't rewrite"); continue; }
        add(st, close + 1, [...out, r(st, n)]);
        continue;
      }
      // r with { f = v }  ->  { ...r, f: v }
      if (x.t === "kw" && x.v === "with" && is(n + 1, "{")) {
        let a = n;
        for (let q = n - 1; q >= 0; q--) {
          const y = S(q);
          if (isClose(y) && y.v !== "}") { q = match.get(q); if (q === undefined) break; a = q; continue; }
          if (y.t === "id" || (y.t === "kw" && ["this", "Self"].includes(y.v)) || (y.v === "." && y.t === "punc")) { a = q; continue; }
          break;
        }
        const close = match.get(n + 1);
        let fields = parts(n + 1, ",");
        if (fields.length === 1 && parts(n + 1, ";").length > 1) fields = parts(n + 1, ";");
        if (a === n || !fields.every(([p, q]) => S(p).t === "id" && is(p + 1, "=", "op") && q > p + 2)) { mark(n, "a with the browser can't rewrite"); continue; }
        add(a, close + 1, [s("{ ..."), r(a, n), ...fields.flatMap(([p, q]) => [s(", "), r(p, p + 1), s(": "), r(p + 2, q)]), s(" }")]);
        continue;
      }
      // a swizzle or group written as one: p.rgb = p.rgb * 2;  ->  one line a field
      if ((x.t === "id" || (x.t === "kw" && x.v === "this")) && (lineStart(n) || is(n - 1, ";"))) {
        const e = chain(n);
        let lhsEnd = e;
        if (e > 0 && is(e, ".") && is(e + 1, "(")) lhsEnd = match.get(e + 1) + 1;
        const op = S(lhsEnd);
        if (e < 0 || !(op.t === "op" && /^([-+*/%]|\/\/)?=$/.test(op.v))) continue;
        const lhs = groupAt(n, lhsEnd);
        if (!lhs) continue;
        const end = stmtEnd(n);
        if (!is(end - 1, ";")) { mark(n, "a group assignment the browser can't rewrite"); continue; }
        const [ra, rb] = [lhsEnd + 1, end - 1];
        const N = lhs.fields.length;
        const L = i => [r(...lhs.obj), s("." + lhs.fields[i])];
        let R = null;   // i -> pieces
        const g = groupAt(ra, rb);
        const groupR = gg => i => [r(...gg.obj), s("." + gg.fields[i])];
        if (g && g.fields.length === N) R = groupR(g);
        if (!R) {   // g |> map(f)
          let q = ra; while (q < rb && !(S(q).t === "op" && S(q).v === "|>")) { if (isOpen(S(q))) q = match.get(q) || q; q++; }
          const gg = q < rb && groupAt(ra, q);
          const c = gg && callIs(q + 1, rb);
          if (gg && gg.fields.length === N && c && S(c.a).v === "map" && c.name === c.a && parts(c.open).length === 1) { const [fa, fb] = parts(c.open)[0]; R = i => [r(fa, fb), s("("), ...groupR(gg)(i), s(")")]; }
        }
        if (!R) {   // f(g)
          const c = callIs(ra, rb), ps = c && parts(c.open);
          const gg = ps && ps.length === 1 && groupAt(...ps[0]);
          if (gg && gg.fields.length === N) R = i => [r(c.a, c.open + 1), ...groupR(gg)(i), s(")")];
        }
        if (!R && is(ra, "(") && match.get(ra) === rb - 1) {   // (a, b)
          const ps = parts(ra);
          if (ps.length === N) R = i => [r(...ps[i])];
        }
        if (!R) {   // g op x, x a scalar or a group of the same size
          let q = ra; while (q < rb && !(S(q).t === "op" && ["+", "-", "*", "/", "//", "%"].includes(S(q).v))) { if (isOpen(S(q))) q = match.get(q) || q; q++; }
          const gg = q < rb && groupAt(ra, q);
          let more = false; for (let p = q + 1; p < rb; p++) { if (isOpen(S(p))) { p = match.get(p) || p; continue; } if (S(p).t === "op") more = true; }
          if (gg && gg.fields.length === N && !more) {
            const other = groupAt(q + 1, rb);
            R = i => [...groupR(gg)(i), s(` ${S(q).v} `), ...(other && other.fields.length === N ? groupR(other)(i) : [r(q + 1, rb)])];
          }
        }
        if (!R) {   // a per-component expression: led.rgb = (hex >> (16, 8, 0)) & 0xff
          const tree = tupleTree(project, K, ra, rb, 0);
          if (tree && tupleWidth(tree) === N) { markZeros(K, tree); R = i => tupleComponent(tree, i).p; }
        }
        if (!R && op.v !== "=") {   // p.rgba += 1
          const other = groupAt(ra, rb);
          R = i => (other && other.fields.length === N ? groupR(other)(i) : [r(ra, rb)]);
        }
        if (!R) { mark(n, "a group assignment the browser can't rewrite"); continue; }
        const ind = indentOf(n), opText = ` ${op.v} `;
        const objText = text(...lhs.obj);
        // a field written before another line reads it: assign all at once
        const reads = i => piecesText(K, R(i));
        const clash = lhs.fields.some((f, i) => lhs.fields.slice(0, i).some(w => reads(i).includes(`${objText}.${w}`)));
        let out;
        if (clash && op.v === "=") out = [s("["), ...lhs.fields.flatMap((f, i) => [...(i ? [s(", ")] : []), ...L(i)]), s("] = ["), ...lhs.fields.flatMap((f, i) => [...(i ? [s(", ")] : []), ...R(i)]), s("];")];
        else out = lhs.fields.flatMap((f, i) => [...(i ? [nl(ind)] : []), ...L(i), s(opText), ...R(i), s(";")]);
        add(n, end, out);
        n = end - 1;
        continue;
      }
    }

    // render: the tokens in order, each edit's pieces in place of its range, rewrites inside a range applied too
    const byStart = new Map();
    for (const e of edits) { if (!byStart.has(e.a)) byStart.set(e.a, []); byStart.get(e.a).push(e); }
    for (const list of byStart.values()) list.sort((p, q) => q.b - p.b);
    const items = [];
    const synth = (v, ind) => {
      const parts = ind ? v.split("\n").join("\n" + ind) : v;
      for (const t of tokenize(parts, "code")) {   // new text is TS: its keywords (finally, throw, null) drawn as keywords
        if (t.t === "id" && TS_KW.has(t.v)) t.t = "kw";
        items.push({ t: Object.assign(t, { syn: true }) });
      }
    };
    let guard = 0;
    const emit = (from, to, ind) => {   // raw tokens from..to, inclusive
      if (guard++ > 200000) return;
      for (let k = from; k <= to; k++) {
        const n = sigAt.get(k);
        const e = n !== undefined && (byStart.get(n) || []).find(e => sig[e.b - 1] <= to && !(e.a === emitting.a && e.b === emitting.b));
        if (e) {
          const outer = emitting; emitting = e;
          for (const p of e.out) {
            const first = p.s !== undefined ? p.s[0] : toks[p.r ? sig[p.r[0]] : p.raw[0]] && toks[p.r ? sig[p.r[0]] : p.raw[0]].v[0];
            const last = items.length && items[items.length - 1].t.v;
            if (last && /[,=]$/.test(last) && first && !/\s/.test(first)) items.push({ t: { t: "ws", v: " ", syn: true } });
            if (p.s !== undefined) synth(p.s, ind);
            else if (p.r) { if (p.r[1] > p.r[0]) emit(sig[p.r[0]], sig[p.r[1] - 1], ind); }
            else emit(p.raw[0], p.raw[1], ind + (p.ind || ""));
          }
          emitting = outer;
          k = sig[e.b - 1];
          if (e.eatWs) while (k + 1 <= to && toks[k + 1].t === "ws") k++;
          continue;
        }
        items.push({ t: toks[k], k });
        if (ind && toks[k].t === "nl" && k < to) items.push({ t: { t: "ws", v: ind, syn: true } });
      }
    };
    let emitting = { a: -1, b: -1 };
    emit(0, toks.length - 1, "");
    return { items, marks };
  }
  // A declaration's signature as hover shows it: its parameters or fields one per line, however the source wrote it
  // (a declaration of up to five may sit on one line in the source). Fields in a one-line body (`struct Area { a: T; }`)
  // the same. Text in, text out
  function signatureLines(text) {
    const toks = tokenize(text, "code");
    const sig = toks.map((t, i) => i).filter(i => !["ws", "nl", "com", "doc"].includes(toks[i].t));
    const piece = (a, b) => text.slice(toks[sig[a]].s, toks[sig[b - 1]].s + toks[sig[b - 1]].v.length).replace(/\s*\n\s*/g, " ");
    const split = (open, close, sep) => {
      const parts = []; let from = open + 1, depth = 0;
      for (let q = open + 1; q < close; q++) {
        const v = toks[sig[q]].v, t = toks[sig[q]].t;
        if (t === "punc" && "([{".includes(v)) depth++;
        else if (t === "punc" && ")]}".includes(v)) depth--;
        else if (depth === 0 && t === "punc" && v === sep) { parts.push([from, q]); from = q + 1; }
      }
      if (from < close) parts.push([from, close]);
      return parts.filter(([a, b]) => b > a);
    };
    let depth = 0;
    for (let q = 0; q < sig.length; q++) {
      const t = toks[sig[q]];
      if (t.t !== "punc") continue;
      if ((t.v === "(" || t.v === "{") && depth === 0) {
        let close = -1, d = 0;
        for (let e = q; e < sig.length; e++) { const y = toks[sig[e]]; if (y.t !== "punc") continue; if ("([{".includes(y.v)) d++; else if (")]}".includes(y.v) && --d === 0) { close = e; break; } }
        if (close < 0) return text;
        const parts = split(q, close, t.v === "(" ? "," : ";");
        if (!parts.length || (t.v === "{" && !parts.every(([a, b]) => b - a >= 3 && toks[sig[a + 1]].v === ":"))) { if (t.v === "(") return text; continue; }
        const head = text.slice(0, toks[sig[q]].s + 1).replace(/\s+$/, "");
        const tail = text.slice(toks[sig[close]].s);
        const sep = t.v === "(" ? "," : ";";
        return `${head}\n${parts.map(([a, b]) => `    ${piece(a, b)}${sep}`).join("\n")}\n${tail.replace(/^\s+/, "")}`;
      }
      if ("([{".includes(t.v)) depth++; else if (")]}".includes(t.v)) depth--;
    }
    return text;
  }

  // A template's outer language, from its inner extension: "markup" for .html/.svg/.xml.tspx, "markdown" for .md.tspx,
  // "" for anything else (plain text).
  function outerLanguage(path) {
    const m = /\.([A-Za-z0-9]+)\.tspx$/.exec(path.split("/").pop());
    const e = m ? m[1].toLowerCase() : "";
    return ["html", "htm", "svg", "xml"].includes(e) ? "markup" : ["md", "markdown"].includes(e) ? "markdown" : "";
  }

  // A template's text, highlighted as its outer language, in the classes the TSP tokens of the same role take: a tag's
  // name as a JSX tag's (fd), an attribute's name as a JSX attribute's (ja), its value as a string (s), `<` `>` `/`
  // as JSX's own (o), a comment (c), a doctype (k), an entity (n); in Markdown a heading (k), emphasis (ty), code (s),
  // a list marker (o), a link's text (fn). `on` false leaves the text plain, the TSP parts untouched either way.
  // Map(token index -> [{v, c}]) for the text tokens. The markup state runs across the TSP parts between text tokens,
  // so `<li class="${x}">` still reads as one tag.
  function templateText(file, on) {
    const out = new Map();
    if (file.kind !== "template") return out;
    const lang = on ? outerLanguage(file.path) : "";
    const st = { tag: false, name: false, quote: null, comment: false };
    file.toks.forEach((t, k) => {
      if (t.t !== "text") return;
      if (!lang) { out.set(k, [{ v: t.v, c: "tx-t" }]); return; }
      const segs = [];
      const push = (v, c) => { if (!v) return; const last = segs[segs.length - 1]; if (last && last.c === c) last.v += v; else segs.push({ v, c }); };
      const s = t.v;
      if (lang === "markdown") {
        let m;
        if ((m = /^(\s*#{1,6}\s.*)$/.exec(s))) { push(m[1], "k"); out.set(k, segs); return; }
        let i = 0;
        if ((m = /^(\s*)([-*+]|\d+\.)(\s)/.exec(s))) { push(m[1], "tx-t"); push(m[2], "o"); push(m[3], "tx-t"); i = m[0].length; }
        const re = /(`[^`]+`)|(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\])(\([^)]*\))?/g;
        re.lastIndex = i;
        for (let mm; (mm = re.exec(s));) {
          push(s.slice(i, mm.index), "tx-t");
          if (mm[1]) push(mm[1], "s"); else if (mm[2]) push(mm[2], "ty"); else { push(mm[3], "fn"); push(mm[4] || "", "s"); }
          i = re.lastIndex;
        }
        push(s.slice(i), "tx-t");
        out.set(k, segs); return;
      }
      for (let i = 0; i < s.length;) {
        if (st.comment) { const e = s.indexOf("-->", i); const end = e < 0 ? s.length : e + 3; push(s.slice(i, end), "c"); if (e >= 0) st.comment = false; i = end; continue; }
        if (st.quote) { const e = s.indexOf(st.quote, i); const end = e < 0 ? s.length : e + 1; push(s.slice(i, end), "s"); if (e >= 0) st.quote = null; i = end; continue; }
        if (!st.tag) {
          if (s.startsWith("<!--", i)) { st.comment = true; continue; }
          const m = /^<(!|\/)?([A-Za-z][\w:-]*)/.exec(s.slice(i));
          if (m) { push("<" + (m[1] === "/" ? "/" : ""), "o"); push((m[1] === "!" ? "!" : "") + m[2], m[1] === "!" ? "k" : "fd"); st.tag = true; i += m[0].length; continue; }
          const ent = /^&#?\w+;/.exec(s.slice(i));
          if (ent) { push(ent[0], "n"); i += ent[0].length; continue; }
          push(s[i], "tx-t"); i++; continue;
        }
        const c = s[i];
        if (c === ">" || s.startsWith("/>", i)) { const v = c === ">" ? ">" : "/>"; push(v, "o"); st.tag = false; i += v.length; continue; }
        if (c === '"' || c === "'") { st.quote = c; push(c, "s"); i++; continue; }
        if (c === "=") { push(c, "o"); i++; continue; }
        const w = /^[A-Za-z_:][\w:.-]*/.exec(s.slice(i));
        if (w) { push(w[0], "ja"); i += w[0].length; continue; }
        push(c, "tx-t"); i++;
      }
      out.set(k, segs);
    });
    return out;
  }

  // A file's size in statements, as site/build.py counts a TSP side (count_statements): each `;`-ended statement, each
  // block statement once at its closing brace, and each block's value line. Layout is free: a pipe one stage per line
  // is one statement. Another language's `<?lang ?>` block counts as one. Used for House against Familiar.
  function countStatements(src) {
    const toks = tokenize(src, "code").filter(t => !["ws", "com", "doc"].includes(t.t) && !t.foreign);
    let count = 0;
    const frames = [{ block: true, parens: 0, content: false }];
    const CLAUSE = ["else", "catch", "finally", "orelse"];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], f = frames[frames.length - 1];
      if (t.t === "nl") continue;
      if (t.t === "tag" && t.lang && t.lang !== "tsp" && t.lang !== "=") { if (t.v.startsWith("<")) { count++; f.content = false; } continue; }
      const v = t.t === "punc" || t.t === "op" ? t.v : null;
      if (v === "(" || v === "[") { f.parens++; f.content = true; }
      else if (v === ")" || v === "]") f.parens = Math.max(0, f.parens - 1);
      else if (v === ";") { if (f.parens === 0) { count++; f.content = false; } }
      else if (v === "{") {
        let k = i - 1; while (k >= 0 && toks[k].t === "nl") k--;
        const p = toks[k];
        const block = !!p && ([")", "]", "?", "=>"].includes(p.v) || p.t === "attr" || ((p.t === "id" || p.t === "kw") && !["return", "with", "in"].includes(p.v)));
        f.content = true;
        frames.push({ block, parens: 0, content: false });
      } else if (v === "}") {
        const inner = frames.length > 1 ? frames.pop() : { block: false, content: false };
        const g = frames[frames.length - 1];
        if (inner.block && inner.content) count++;
        const next = toks[i + 1];
        const after = toks.slice(i + 1).find(x => x.t !== "nl");
        const sameLine = next && next.t !== "nl";
        const ends = !sameLine && !(after && CLAUSE.includes(after.v)) && g.parens === 0;
        if (inner.block && ends) { count++; g.content = false; } else g.content = true;
      } else f.content = true;
    }
    return count;
  }

  // the familiar form as text, and the lines left as written: for tests and tools
  function familiarText(project, file) {
    const { items, marks } = familiar(project, file);
    let out = "", line = 1;
    const asIs = new Set();
    for (const it of items) {
      if (it.k !== undefined && marks.has(it.k)) asIs.add(line);
      out += it.t.v;
      line += (it.t.v.match(/\n/g) || []).length;
    }
    return { text: out, asIs: [...asIs].sort((a, b) => a - b), reasons: [...marks.values()] };
  }

  // ---------- what a token is drawn as ----------
  // The CSS class the viewer gives a token, after analyse: a declared or resolved name by what it names.
  const KIND_CLASS = { record: "ty", struct: "ty", class: "ty", enum: "ty", trait: "ty", interface: "ty", type: "ty", alias: "ty", newtype: "ty", module: "ty",
    function: "fn", method: "fn", sequence: "fn", template: "fn", flow: "fn", node: "va", field: "fd", binding: "fd", member: "en", param: "pa", local: "va", var: "va", const: "va",
    typeparam: "tp", label: "lb", step: "s", feature: "ty", scenario: "fn" };
  const TOKEN_CLASS = { kw: "k", str: "s", num: "n", com: "c", doc: "d", attr: "at", op: "o", punc: "p", interp: "ip", hole: "hole",
    tag: "tag", text: "tx-t", gtag: "at", jsx: "o", jtag: "fd", jattr: "ja" };
  const BUILTIN_CLASS = { type: "bt", fn: "bf", ns: "ns", attrarg: "aa", err: "en" };
  function tokenClass(project, t) {
    if (t.t === "title") return t.def !== undefined ? KIND_CLASS[project.defs[t.def].kind] : "fn";
    if (t.t === "id") {
      if (t.shorthand) return "en";
      if (t.def !== undefined && project.defs[t.def].kind === "template" && t.v === "params") return "k";   // a template's `params`
      const id = t.def !== undefined ? t.def : t.ref;
      if (id !== undefined) return KIND_CLASS[project.defs[id].kind] || "va";
      if (t.builtin) return BUILTIN_CLASS[t.builtin] || "";
      if (t.member) return "mb";
      if (/^[A-Z]/.test(t.v)) return "ty";
      return "";
    }
    return TOKEN_CLASS[t.t] || "";
  }

  function aliasTarget(project, d) { // alias Money = shared.money.Money  -> "Money"
    const file = project.files.find(f => f.path === d.file);
    const k = file.sig.indexOf(d.tok);
    let last = null;
    for (let n = k + 2; n < file.sig.length; n++) { const t = file.toks[file.sig[n]]; if (t.v === ";") break; if (t.t === "id") last = t.v; }
    return last;
  }

  function typeOfDef(project, d) { // the declared type name after `name:`
    const file = project.files.find(f => f.path === d.file);
    const k = file.sig.indexOf(d.tok);
    const nx = file.toks[file.sig[k + 1]];
    if (nx && nx.v === ":") {
      for (let n = k + 2; n < Math.min(k + 8, file.sig.length); n++) { const t = file.toks[file.sig[n]]; if (t.t === "id" && /^[A-Z]/.test(t.v)) return t.v; if (t.v === "=" || t.v === "," || t.v === ")") break; }
    }
    return null;
  }

  // Parameter names inline (docs/spec.md, Views): the raw index of each argument passed by position -> the name of the
  // parameter it fills, for a call whose callee is known. Not for a named argument, a spread, an argument that is a
  // variable or field of the parameter's name, or a call of one argument. In a pipe stage the value fills the first
  // parameter, unless a `_` places it.
  function inlayHints(project, file) {
    if (file.inlay) return file.inlay;
    const out = file.inlay = new Map();
    if (file.kind !== "code" && file.kind !== "template") return out;
    const toks = file.toks, sig = file.sig, match = file.match;
    const S = n => (n >= 0 && n < sig.length ? toks[sig[n]] : { t: "eof", v: "" });
    const fieldsOf = d => project.defs.filter(f => f.owner === d.name && f.kind === "field" && f.file === d.file).sort((a, b) => a.tok - b.tok).map(f => f.name);
    for (let n = 0; n < sig.length; n++) {
      const t = S(n);
      if (t.t !== "id" || t.isDecl || t.ref === undefined || S(n + 1).v !== "(" || !match.has(n + 1)) continue;
      if (t.overloads && t.overloads.length > 1 && !t.overloadSure && t.overloadFits !== 1) continue;   // never a guess
      const d = project.defs[t.ref];
      let names;
      if (d.params) names = d.params.filter(p => !p.context && !p.star && !p.kwOnly).map(p => p.name);
      else if (["record", "struct"].includes(d.kind)) names = fieldsOf(d);
      else continue;
      if (!names.length) continue;
      // the arguments: [first, end) at depth 0
      const open = n + 1, close = match.get(open), args = [];
      let a = open + 1;
      for (let q = open + 1; q <= close; q++) {
        const x = S(q);
        if (q < close && x.t === "punc" && "([{".includes(x.v)) { q = match.get(q) || q; continue; }
        if (q < close && !(x.t === "punc" && x.v === ",")) continue;
        if (q > a) args.push([a, q]);
        a = q + 1;
      }
      if (args.length < 2) continue;
      // the start of this call's own expression: a dotted name (`Header.forCount`) counts as one
      let head = n; while (S(head - 1).v === "." && S(head - 2).t === "id") head -= 2;
      const piped = S(head - 1).v === "|>" && S(head - 1).t === "op" && !args.some(([x, y]) => y === x + 1 && S(x).v === "_");
      let pos = piped ? 1 : 0;
      for (const [x, y] of args) {
        const first = S(x);
        if (first.t === "op" && (first.v === "*" || first.v === "**")) { pos = names.length; continue; }   // a spread: the rest can't be told
        if (first.t === "id" && S(x + 1).v === "=" && S(x + 1).t === "op") continue;                         // named: it says already
        const name = names[pos++];
        if (!name) break;
        // a variable or field of the parameter's name: `body`, `form.body`
        let plain = true, lastId = null;
        for (let z = x; z < y; z++) { const w = S(z); if (w.t === "id") lastId = w.v; else if (!(w.t === "punc" && w.v === ".")) { plain = false; break; } }
        if (plain && lastId === name) continue;
        out.set(sig[x], name);
      }
    }
    return out;
  }

  root.TSP = { inlayHints, countStatements, signatureLines, outerLanguage, templateText, tokenize, tokenizeTemplate, analyse, fileKind, languageOf, tokenClass, KIND_CLASS, FEATURES, KEYWORDS, BUILTIN_TYPES, BUILTIN_FNS,
    viewsAt, familiar, familiarText };
  if (typeof module !== "undefined") module.exports = root.TSP;
})(typeof globalThis !== "undefined" ? globalThis : this);
