const tsp = require("../grammar");

const openTag = () => token(/<\?[+-]?\s+/);
const closeTag = () => choice("?>", "+?>", "-?>");

module.exports = grammar(tsp, {
  name: "tspx",
  externals: ($) => [$.text, $.foreign_content, $.long_content],
  conflicts: ($, previous) => [
    ...previous,
    [$._expr, $.print_statement],
    [$.tag, $.template_gap],
  ],
  rules: {
    source_file: ($) => repeat($._template_item),
    _template_item: ($) => choice($.text, $.tag, $.output, alias($._foreign_tag, $.embedded)),
    tag: ($) => choice(
      seq(openTag(), optional($.code), closeTag()),
      seq(choice("<?+", "<?-"), optional($.missing_space_code), closeTag()),
      seq("<?", closeTag()),
    ),
    missing_space_code: (_) => /[^?]+/,
    code: ($) => choice(
      seq("params", $.parameter, repeat(seq(",", $.parameter))),
      seq("template", $.identifier, $.parameters),
      seq(repeat1($._statement), optional($._expr)),
      $._expr,
    ),
    output: ($) => seq("${", $.expression, "}"),
    expression: ($) => $._expr,
    _statement: ($, previous) => choice(previous, $.print_statement),
    print_statement: ($) => prec.dynamic(1, $.jsx_element),
    // A TSP block may suspend at a closing tag and resume in another tag.
    // Keep intervening output in the tree, including expressions and JSX.
    block: ($) => seq("{", repeat(choice($._statement, $.template_gap)), optional($._expr), "}"),
    template_gap: ($) => seq(closeTag(), repeat($._template_item), openTag()),
    _foreign_tag: ($) => choice(
      seq("<?", field("language", $.language), optional($.foreign_content), "?>"),
      seq("<??", field("language", $.language), optional($.long_content), "??>"),
    ),
    language: (_) => token.immediate(/[A-Za-z][A-Za-z_0-9-]*/),
  },
});
