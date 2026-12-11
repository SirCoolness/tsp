const list = (rule) =>
  optional(seq(rule, repeat(seq(",", rule)), optional(",")));
const afterDot = ($) => choice($.identifier, alias(choice(...reservedWords), $.identifier));
const named = ($) => field("name", $.identifier);
const annotation = ($) => seq(":", field("type", $.type_expression));
const enclosed = (open, item, close) => seq(open, list(item), close);
const modifiers = [
  "declare",
  "spawn",
  "abstract",
  "static",
  "public",
  "private",
  "protected",
  "async",
  "shared",
  "comptime",
  "lazy",
  "workgroup",
];
const contextualWords = [
  "ref",
  "after",
  "const",
  "constructor",
  "group",
  "none",
  "protected",
  "abstract",
  "alias",
  "as",
  "async",
  "await",
  "catch",
  "class",
  "comptime",
  "context",
  "declare",
  "do",
  "enum",
  "extends",
  "fieldof",
  "flow",
  "from",
  "function",
  "implements",
  "import",
  "in",
  "init",
  "instanceof",
  "insteadof",
  "interface",
  "is",
  "keyof",
  "labelof",
  "lazy",
  "let",
  "many",
  "matching",
  "methodof",
  "module",
  "mut",
  "namespace",
  "new",
  "newtype",
  "not",
  "operator",
  "orelse",
  "parallel",
  "private",
  "public",
  "record",
  "sampler",
  "sequence",
  "settings",
  "shared",
  "spawn",
  "static",
  "storage",
  "struct",
  "texture",
  "trait",
  "try",
  "type",
  "typeof",
  "uniform",
  "uses",
  "var",
  "via",
  "when",
  "where",
  "with",
  "workgroup",
  "write",
];
const reservedWords = [
  "if",
  "else",
  "for",
  "while",
  "switch",
  "return",
  "break",
  "continue",
  "goto",
  "yield",
  "defer",
  "errdefer",
  "true",
  "false",
  "None",
];
module.exports = grammar({
  reserved: { global: ($) => reservedWords },
  name: "tsp",
  word: ($) => $._word,
  extras: ($) => [/\s/, $.comment],
  conflicts: ($) => [
    [$.tuple, $.tuple_pattern],
    [$.object, $.flow_switch],
    [$.switch_expression, $.flow_switch],
    [$.conditional, $.flow_if],
    [$.tuple, $._named_fanout],
    [$.identifier, $.inline_flow],
    [$.path, $.generics],
    [$.path, $._expr],
    [$.type_expression, $.literal],
    [$.identifier, $.parameter, $.ref_argument],
    [$.parameter, $.ref_argument],
    [$.identifier, $.ref_argument],
    [$.tuple, $._argument],
    [$._expr, $.shorthand],
    [$.switch_expression, $.shorthand],
    [$.conditional, $.shorthand],
    [$.literal, $.shorthand],
    [$._expr, $._named_ref_argument],
    [$.source_file, $._expr],
    [$.identifier, $.async_lambda],
    [$.declaration, $.async_lambda],
    [$.binding, $.async_lambda],
    [$.declaration, $.binding, $.async_lambda],
    [$.object_field, $.label, $._expr],
    [$.object_type, $.block, $.object],
    [$.object_type, $.block],
    [$.match_pattern],
    [$.object_field, $._expr],
    [$.object_type, $.object],
    [$.declaration, $.group_declaration, $.property, $.method, $.binding],
    [$.declaration, $.group_declaration, $.property, $.method],
    [$.identifier, $.declaration, $.static_field, $.property, $.method],
    [$.declaration, $.static_field, $.property, $.method, $.binding],
    [$.declaration, $.static_field, $.property, $.method],
    [$.identifier, $.group_declaration],
    [$.identifier, $.none_declaration],
    [$.identifier, $.enum_member],
    [$.identifier, $.method],
    [$.identifier, $.property],
    [$.identifier, $.declaration, $.property, $.method],
    [$.identifier, $.generics],
    [$.namespace_block, $.identifier],
    [$.identifier, $._expr],
    [$.identifier, $.parameter],
    [$.identifier, $.for_statement],
    [$.identifier, $.sequence_declaration],
    [$.identifier, $.import_statement],
    [$.identifier, $.function_declaration],
    [$.identifier, $.enum_declaration],
    [$.identifier, $.binding],
    [$.identifier, $.aggregate],
    [$.identifier, $.alias_declaration],
    [$.identifier, $.declaration, $.binding],
    [$.namespace_header, $.namespace_block, $.identifier],
    [$._target, $._expr],
    [$.type_expression, $._expr, $._lambda_parameters],
    [$._expr, $._lambda_parameters],
    [$.type_expression, $._lambda_parameters],
    [$.generics, $._expr],
    [$.declaration, $.property, $.method],
    [$._statement, $.while_statement],
    [$._statement, $.if_statement, $.conditional],
    [$._statement, $.if_statement],
    [$.declaration, $.binding],
    [$.generics, $.type_arguments],
    [$.generics, $.type_expression],
    [$.generics, $.generic_lambda],
    [$.type_expression, $.generic_lambda],
    [$.array, $.subscript],
    [$.tuple, $.arguments],
    [$.type_arguments, $.jsx_element],
    [$.path, $.type_expression, $._expr],
    [$.attribute, $._expr],
    [$._statement, $.object],
    [$.method, $.enum_member],
    [$._statement, $._expr],
    [$._expr],
    [$._expr, $.conditional],
    [$.type_expression, $.tuple],
    [$.declaration, $.property, $.method, $.binding],
    [$.label, $._expr],
    [$.type_arguments, $._expr],
    [$.binary, $.specialize],
    [$.unary, $.binary, $.specialize],
    [$.declaration, $.binding, $._expr],
    [$.type_expression, $._expr],
    [$.block, $.object],
    [$.parameter, $._expr],
  ],
  rules: {
    source_file: ($) =>
      seq(
        optional($.namespace_header),
        repeat(choice($._statement, $.namespace_block, $.settings_block, $.embedded)),
      ),
    settings_block: ($) =>
      prec.dynamic(3, seq("settings", "{", repeat($.setting), "}")),
    setting: ($) =>
      seq(
        field("key", $.path),
        "=",
        field("value", choice("true", "false", $.string, $.number, $.shorthand, $.array)),
        ";",
      ),
    namespace_header: ($) =>
      prec.dynamic(3, seq("namespace", field("path", $.namespace_path), ";")),
    namespace_block: ($) =>
      prec.dynamic(
        3,
        seq(
          "namespace",
          field("path", $.namespace_path),
          "{",
          repeat(choice($._statement, $.namespace_block)),
          "}",
        ),
      ),
    namespace_path: ($) =>
      seq(
        optional(choice(".", "..", "...")),
        $.identifier,
        repeat(seq(".", afterDot($))),
      ),

    comment: (_) => token(seq("/*", /[^*]*\*+([^/*][^*]*\*+)*/, "/")),
    identifier: ($) => choice($._word, ...contextualWords),
    _word: (_) => /[a-zA-Z_$][a-zA-Z_$0-9]*/,
    number: (_) =>
      /([0-9]{4}-[0-9]{2}-[0-9]{2}|0[xX][a-fA-F0-9_]+|0[bB][01_]+|[0-9][0-9_]*(\.[0-9][0-9_]*)?([Ee][+-]?[0-9]+)?)/,
    string: (_) => token(choice(/r?"([^"\\\n]|\\.)*"/, /r?'([^'\\\n]|\\.)*'/)),
    template: ($) =>
      seq(
        "`",
        repeat(
          choice(
            token.immediate(/([^`$\\]|\\.)+/),
            "$",
            seq("${", $._expr, "}"),
          ),
        ),
        "`",
      ),
    attribute: ($) => prec.right(seq("@", named($), optional($.arguments))),
    _statement: ($) =>
      choice(
        $.declaration,
        $.binding,
        $.import_statement,
        $.block,
        $.comptime_block,
        $.for_statement,
        $.while_statement,
        $.label,
        $.jump_statement,
        $.tuple_assignment,
        seq(choice("defer", "errdefer"), $._expr, ";"),
        seq($.attribute, $.block),
        seq($._expr, repeat(seq(",", $._expr)), ";"),
        ";",
        $.if_statement,
      ),
    comptime_block: ($) => seq("comptime", $.block),
    declaration: ($) =>
      choice(
        // Keep prefix operators viable as modifiers before a function keyword.
        seq(choice("comptime", "spawn", "async"), $.function_declaration),
        seq(
          repeat(choice($.attribute, ...modifiers)),
          choice(
            $.function_declaration,
            $.aggregate,
            $.enum_declaration,
            $.alias_declaration,
            $.sequence_declaration,
            $.none_declaration,
          ),
        ),
      ),
    function_declaration: ($) =>
      seq(
        choice(
          seq(field("kind", "function"), named($), optional($.generics), $.parameters),
          seq(field("kind", "flow"), named($), optional($.generics),
            choice($.parameters, alias($._inferred_flow_parameters, $.parameters))),
        ),
        optional(annotation($)),
        choice(
          $.block,
          $.embedded,
          prec.dynamic(1, seq("=>", $._expr, ";")),
          ";",
        ),
      ),
    aggregate: ($) =>
      prec.right(
        seq(
          field(
            "kind",
            choice("record", "class", "trait", "interface", "module", "struct"),
          ),
          named($),
          optional($.generics),
          optional($.parameters),
          repeat(
            seq(
              choice("extends", "implements", "uses"),
              $.type_expression,
              repeat(seq(",", $.type_expression)),
            ),
          ),
          choice($.members, ";"),
        ),
      ),
    members: ($) =>
      seq(
        "{",
        repeat(
          choice(
            $.declaration,
            $.method,
            $.property,
            $.binding,
            seq(choice("init", "constructor", "after"), $.block),
            $.group_declaration,
            $.static_field,
            seq($.path, choice("insteadof", "as"), $.identifier, ";"),
          ),
        ),
        "}",
      ),
    group_declaration: ($) => seq(repeat($.attribute), "group", named($), "=", "(", list($.identifier), ")", ";"),
    static_field: ($) => seq("static", named($), "=", $._expr, ";"),
    property: ($) =>
      seq(
        repeat(
          choice(
            $.attribute,
            ...modifiers,
            "uniform",
            "storage",
            "mut",
            "texture",
            "sampler",
          ),
        ),
        named($),
        annotation($),
        optional("write"),
        optional(seq(choice("=", "=>"), choice($._expr, $.block))),
        ";",
      ),
    method: ($) =>
      seq(
        repeat(choice($.attribute, ...modifiers)),
        choice(
          named($),
          seq(
            "operator",
            field(
              "name",
              choice(
                "+",
                "-",
                "*",
                "/",
                "==",
                "<",
                ">",
                "in",
                "for",
                "[]",
                "()",
              ),
            ),
          ),
        ),
        optional($.generics),
        $.parameters,
        optional(annotation($)),
        optional(
          choice(
            ";",
            $.block,
            prec.dynamic(1, seq("=>", $._expr, optional(";"))),
          ),
        ),
      ),
    enum_declaration: ($) =>
      seq(
        "enum",
        named($),
        optional($.generics),
        optional(annotation($)),
        "{",
        repeat(
          choice(
            $.enum_declaration,
            $.method,
            seq($.enum_member, optional(choice(",", ";"))),
          ),
        ),
        "}",
      ),
    enum_member: ($) =>
      seq(
        optional("alias"),
        named($),
        optional($.parameters),
        optional(seq("=", choice($.number, $.string, $.identifier))),
      ),
    alias_declaration: ($) =>
      seq(
        field("kind", choice("alias", "newtype", "type")),
        named($),
        optional($.generics),
        "=",
        $.type_expression,
        ";",
      ),
    none_declaration: ($) => seq("none", named($), optional($.parameters), ";"),
    sequence_declaration: ($) =>
      seq(
        "sequence",
        named($),
        "{",
        repeat(
          seq(
            $.string,
            "=>",
            choice($._expr, $.block),
            optional(
              seq(
                choice(seq("comptime", "if"), seq("if", optional("comptime"))),
                $._expr,
              ),
            ),
            optional(choice(";", ",")),
          ),
        ),
        "}",
      ),
    binding: ($) =>
      seq(
        repeat(choice($.attribute, "context", ...modifiers)),
        field("kind", choice("let", "const")),
        choice($.names, seq("{", $.names, "}")),
        optional(annotation($)),
        optional(seq("=", $._expr)),
        ";",
      ),
    pattern: ($) =>
      choice(named($), seq("(", $.names, ")"), seq("*", named($))),
    names: ($) => seq($.pattern, repeat(seq(",", $.pattern))),
    import_statement: ($) =>
      seq(
        optional("comptime"),
        "import",
        choice(enclosed("{", $.identifier, "}"), $.identifier),
        "from",
        choice($.namespace_path, $.string, seq($.identifier, $.arguments)),
        ";",
      ),
    path: ($) => seq($.identifier, repeat(seq(".", afterDot($)))),
    generics: ($) =>
      enclosed(
        "<",
        seq(
          optional("comptime"),
          named($),
          optional(choice(annotation($), seq("extends", $.type_expression))),
          optional(seq("=", choice($.number, $.string, $.identifier))),
        ),
        ">",
      ),
    type_arguments: ($) =>
      enclosed(
        "<",
        choice($.type_expression, seq($.identifier, "=", $._expr)),
        ">",
      ),
    parameters: ($) => enclosed("(", choice($.parameter, "*"), ")"),
    _inferred_flow_parameters: ($) =>
      seq("(", alias($._untyped_input, $.parameter), repeat(seq(",", $.parameter)), optional(","), ")"),
    _untyped_input: ($) => named($),
    parameter: ($) =>
      seq(
        repeat(
          choice($.attribute, "public", "private", "protected", "context", "ref", "*", "**"),
        ),
        named($),
        annotation($),
        optional(seq("=", $._expr)),
      ),
    type_expression: ($) =>
      choice(
        $.object_type,
        "None",
        $.shorthand,
        $.identifier,
        seq("many", $.type_arguments),
        $.string,
        $.number,
        seq($.generics, $.parameters, "=>", $.type_expression),
        prec(
          5,
          seq(
            choice(
              "?",
              "!",
              "**",
              "*",
              "[*]",
              "many",
              "methodof",
              "typeof",
              "keyof",
              "fieldof",
              "labelof",
            ),
            $.type_expression,
          ),
        ),
        prec(5, seq($.attribute, $.type_expression)),
        prec.left(9, seq($.type_expression, ".", afterDot($))),
        prec.left(
          8,
          seq(
            $.type_expression,
            choice(
              $.type_arguments,
              enclosed("[", $.type_expression, "]"),
              $.arguments,
            ),
          ),
        ),
        enclosed("(", choice($.type_expression, $.parameter), ")"),
        seq("[", $.type_expression, ";", $._expr, "]"),
        prec.right(
          1,
          seq(
            $.type_expression,
            choice("=>", "|", "!", "matching", "via"),
            $.type_expression,
          ),
        ),
        seq(
          "{",
          "[",
          $.identifier,
          "in",
          $.type_expression,
          "]",
          ":",
          $.type_expression,
          "}",
        ),
      ),
    object_type: ($) => seq("{", optional(seq($.object_field, repeat(seq(choice(",", ";"), $.object_field)), optional(choice(",", ";")))), "}"),
    object_field: ($) => seq(named($), optional("?"), annotation($)),
    block: ($) => seq("{", repeat($._statement), optional($._expr), "}"),
    label: ($) => seq(named($), ":", $.block),
    tuple_assignment: ($) =>
      prec.dynamic(
        2,
        seq(
          $._target,
          repeat1(seq(",", $._target)),
          "=",
          $._expr,
          repeat(seq(",", $._expr)),
          ";",
        ),
      ),
    _target: ($) =>
      choice($.identifier, $.member, $.subscript, seq("*", $._expr)),
    jump_statement: ($) =>
      seq(
        choice("return", "break", "continue", "goto", "yield"),
        optional(seq($._expr, repeat(seq(",", $._expr)))),
        ";",
      ),
    for_statement: ($) =>
      seq(
        optional(choice("parallel", "comptime")),
        "for",
        $.names,
        "in",
        $._expr,
        $.block,
      ),
    while_statement: ($) =>
      seq("while", $._expr, choice($.block, $._statement)),
    if_statement: ($) =>
      prec.right(
        seq(
          optional("comptime"),
          "if",
          optional("comptime"),
          $.tuple,
          choice($.block, $._statement),
          optional(seq("else", choice($.block, $._statement))),
        ),
      ),
    _expr: ($) =>
      choice(
        $.literal,
        $.identifier,
        $.number,
        $.string,
        $.template,
        $.tuple,
        $.array,
        $.object,
        $.binary,
        $.unary,
        $.call,
        $.member,
        $.subscript,
        $.shorthand,
        $.conditional,
        $.switch_expression,
        $.lambda,
        $.async_lambda,
        $.embedded,
        $.jsx_element,
        $.specialize,
        $.generic_lambda,
        $.is_pattern,
        $.selection,
        $.as_expression,
        $.catch_expression,
        $.attribute,
        seq($.attribute, $.block),
        seq("do", $.block),
        $.hole,
        prec(14, seq($.identifier, $.template)),
        $.with_expression,
        $.where_expression,
        $.inline_flow,
      ),
    hole: ($) => prec.right(seq("???", optional(field("note", $.string)), optional(annotation($)))),
    with_expression: ($) => prec(1, seq($._expr, "with", $.object)),
    where_expression: ($) => prec(1, seq($._expr, "where", $.block)),
    tuple: ($) => enclosed("(", choice($._expr, $.parameter), ")"),
    array: ($) =>
      seq(
        "[",
        list(
          choice($._expr, seq(optional("comptime"), "if", $.tuple, $._expr)),
        ),
        repeat($.comprehension),
        "]",
      ),
    comprehension: ($) =>
      seq("for", $.names, "in", $._expr, optional(seq("if", $._expr))),
    object: ($) =>
      seq(
        "{",
        list(
          choice(
            $._expr,
            $.pair,
            seq(optional("comptime"), "if", $.tuple, $._expr),
          ),
        ),
        repeat($.comprehension),
        "}",
      ),
    pair: ($) =>
      seq(
        optional(seq(optional("comptime"), "if", $.tuple)),
        $._expr,
        ":",
        $._expr,
      ),
    unary: ($) =>
      prec(
        11,
        seq(
          choice(
            "!",
            "~",
            "-",
            "+",
            "*",
            "**",
            "&",
            "try",
            "await",
            "spawn",
            "new",
            "comptime",
            "typeof",
            "return",
          ),
          $._expr,
        ),
      ),
    inline_flow: ($) => seq("flow", $.block),
    flow_if: ($) => prec.right(seq("if", field("condition", $.tuple),
      field("then", $.block), optional(seq("else", field("otherwise", $.block))))),
    flow_switch: ($) => seq("switch", optional(field("subject", $._expr)), "{", repeat($.switch_arm), "}"),
    pipe_branch: ($) => seq(field("name", $.identifier), ":", field("stage", $._expr)),
    _named_fanout: ($) => seq("(", repeat(seq($._expr, ",")), $.pipe_branch,
      repeat(seq(",", choice($.pipe_branch, $._expr))), optional(","), ")"),
    binary: ($) =>
      choice(
        prec.dynamic(3, prec.left(2, seq(field("left", $._expr), field("operator", "|>"),
          field("right", choice($.flow_if, $.flow_switch))))),
        prec.dynamic(2, prec.left(2, seq(field("left", $._expr), field("operator", "|>"),
          field("right", alias($._named_fanout, $.tuple))))),
        prec.left(2, seq(field("left", $._expr), field("operator", "orelse"),
          field("right", choice("return", "break", "continue")))),
        prec.right(
          12,
          seq(
            field("left", $._expr),
            field("operator", "**"),
            field("right", $._expr),
          ),
        ),
        ...[
          [1, ["=", "+=", "-=", "*=", "/="]],
          [2, ["|>", "orelse"]],
          [3, ["||"]],
          [4, ["&&"]],
          [
            5,
            [
              "in",
              seq("not", "in"),
              "instanceof",
              "==",
              "!=",
              "<",
              ">",
              "<=",
              ">=",
            ],
          ],
          [6, ["<<", ">>", "..", "..=", "|", "&", "^"]],
          [7, ["+", "-"]],
          [8, ["*", "/", "//", "%", "@"]],
        ].map(([p, ops]) =>
          prec.left(
            p,
            seq(
              field("left", $._expr),
              field("operator", ops.length === 1 ? ops[0] : choice(...ops)),
              field("right", $._expr),
            ),
          ),
        ),
      ),
    generic_lambda: ($) =>
      seq("<", named($), ",", ">", $.tuple, "=>", choice($._expr, $.block)),
    selection: ($) => prec.left(16, seq(field("object", $._expr), ".", "(", list($.identifier), ")")),
    is_pattern: ($) => prec(6, seq($._expr, "is", optional("not"), $.case_pattern)),
    as_expression: ($) => prec(5, seq($._expr, "as", field("type", $.type_expression))),
    match_pattern: ($) => prec(20, seq("let", named($), optional(annotation($)))),
    _lambda_parameters: ($) => choice($.identifier, $.tuple),
    async_lambda: ($) => seq("async", $.lambda),
    lambda: ($) =>
      prec.right(1, seq(field("params", $._lambda_parameters), "=>", choice($._expr, $.block))),
    conditional: ($) =>
      prec.right(
        seq(
          "if",
          optional("comptime"),
          $.tuple,
          $.block,
          "else",
          choice($.block, $.conditional),
        ),
      ),
    switch_expression: ($) =>
      seq("switch", $._expr, "{", repeat($.switch_arm), "}"),
    switch_arm: ($) =>
      seq(
        $.case_pattern,
        optional($.guard),
        "=>",
        choice($._expr, $.block),
        optional(","),
      ),
    guard: ($) => prec(20, seq("when", $._expr)),
    case_pattern: ($) => prec(5, choice(
      $.literal, $.identifier, $.number, $.string, $.shorthand, alias($._pattern_member,$.member),
      $.match_pattern, $.tuple_pattern, $.payload_pattern, $.alternative_pattern,
    )),
    alternative_pattern: ($) => prec.left(7, seq($.case_pattern, "|", $.case_pattern)),
    tuple_pattern: ($) => enclosed("(", $.case_pattern, ")"),
    _pattern_member: ($) => prec.left(22, seq(field("object",choice($.literal, $.identifier,$.shorthand,alias($._pattern_member,$.member))), ".", field("name", afterDot($)))),
    payload_pattern: ($) => prec(21, seq(choice($.identifier, alias($._pattern_member,$.member), $.shorthand), $.tuple_pattern)),
    catch_expression: ($) =>
      prec.left(
        2,
        seq(
          $._expr,
          "catch",
          optional(seq("|", named($), "|")),
          choice($._expr, $.block, "break", "continue"),
        ),
      ),
    _argument: ($) => choice($._expr, $.ref_argument, alias($._named_ref_argument, $.binary)),
    _named_ref_argument: ($) => seq(field("left", $.identifier), field("operator", "="), field("right", $.ref_argument)),
    ref_argument: ($) => seq("ref", field("value", choice($.identifier, $.member, $.subscript))),
    arguments: ($) => seq("(", list($._argument), repeat($.comprehension), ")"),
    call: ($) =>
      choice(
        prec.left(15, seq(field("function", $._expr), $.arguments)),
        prec.dynamic(
          2,
          prec.left(
            15,
            seq(
              field(
                "function",
                alias(
                  choice("await", "comptime", "new", "spawn", "try", "typeof"),
                  $.identifier,
                ),
              ),
              alias($._adjacent_arguments, $.arguments),
            ),
          ),
        ),
      ),
    _adjacent_arguments: ($) =>
      seq(token.immediate("("), list($._argument), repeat($.comprehension), ")"),
    specialize: ($) =>
      prec.dynamic(1, prec.left(14, seq($._expr, $.type_arguments))),
    member: ($) =>
      prec.left(16, seq(field("object", $._expr), choice(".", "?."), field("name", afterDot($)))),
    literal: ($) => choice("true", "false", "None"),
    shorthand: ($) => seq(choice(".", "..", "..."), field("name", afterDot($))),
    subscript: ($) =>
      prec.left(
        15,
        seq(
          $._expr,
          optional("?."),
          enclosed(
            "[",
            choice(
              $._expr,
              seq(
                optional($._expr),
                ":",
                optional($._expr),
                optional(seq(":", optional($._expr))),
              ),
            ),
            "]",
          ),
        ),
      ),
    content: ($) =>
      repeat1(choice(token.immediate(/[^?]+/), token.immediate("?"))),
    embedded: ($) =>
      choice(
        seq(
          "<?",
          field(
            "language",
            alias(token.immediate(/[a-zA-Z][\w-]*/), $.language),
          ),
          optional($.content),
          "?>",
        ),
        seq(
          "<??",
          field(
            "language",
            alias(token.immediate(/[a-zA-Z][\w-]*/), $.language),
          ),
          optional($.content),
          "??>",
        ),
      ),
    jsx_element: ($) =>
      choice(
        seq("<", $.path, repeat($.jsx_attribute), "/>"),
        seq(
          choice(seq("<", $.path, repeat($.jsx_attribute), ">"), seq("<", ">")),
          repeat(
            choice(
              $.jsx_element,
              seq("{", $._expr, "}"),
              alias(/[^<>{}]+/, $.jsx_text),
            ),
          ),
          "</",
          optional($.path),
          ">",
        ),
      ),
    _jsx_conditional: ($) => seq("if", $.tuple, $.block),
    jsx_attribute: ($) =>
      choice(
        seq("{", "**", $._expr, "}"),
        seq(
          choice($.identifier, /[A-Za-z][\w]*[-:][\w:-]+/),
          optional(seq("=", choice($.string, seq("{", choice($._expr, alias($._jsx_conditional, $.conditional)), "}")))),
        ),
      ),
  },
});
