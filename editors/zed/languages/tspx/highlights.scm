; Zed: a later pattern wins over an earlier one on the same node.

(identifier) @variable

((identifier) @type
  (#match? @type "^[A-Z]"))

((identifier) @constant
  (#match? @constant "^[A-Z][A-Z0-9_]+$"))

; Declarations

(function_declaration name: (identifier) @function)
(method name: (identifier) @function.method)
(method "operator" name: _ @operator)

(aggregate name: (identifier) @type)
(enum_declaration name: (identifier) @type)
(alias_declaration name: (identifier) @type)
(generics name: (identifier) @type)
(type_expression (identifier) @type)

(enum_member name: (identifier) @variant)
(none_declaration name: (identifier) @variant)
(shorthand name: (identifier) @variant)

(property name: (identifier) @property)
(static_field name: (identifier) @property)
(group_declaration name: (identifier) @property)
(object_field name: (identifier) @property)
(member name: (identifier) @property)

(parameter name: (identifier) @variable.parameter)

(label name: (identifier) @label)
(pipe_branch name: (identifier) @label)

(namespace_path (identifier) @namespace)

; Calls

(call function: (identifier) @function)
(call function: (member name: (identifier) @function.method))

(attribute "@" @attribute name: (identifier) @attribute)

; Literals

(comment) @comment
((comment) @comment.doc
  (#match? @comment.doc "^/\\*\\*[^*]"))

(string) @string
(template) @string
(template ["${" "}"] @punctuation.special)
(number) @number
(literal ["true" "false"] @boolean)
(literal "None" @constant.builtin)
(type_expression "None" @constant.builtin)
(hole "???" @constant.builtin)

; Keywords

[
  "function" "flow" "record" "class" "trait" "interface" "module" "struct"
  "enum" "alias" "newtype" "type" "none" "sequence" "group" "operator"
  "let" "const" "var" "import" "from" "namespace" "settings"
  "extends" "implements" "uses" "insteadof"
  "init" "constructor" "after"
  "declare" "spawn" "abstract" "static" "public" "private" "protected"
  "async" "shared" "comptime" "lazy" "workgroup" "context"
  "uniform" "storage" "mut" "texture" "sampler" "write" "ref"
  "many" "methodof" "typeof" "keyof" "fieldof" "labelof" "matching" "via"
  "new" "await" "with" "where" "do" "parallel"
] @keyword

[
  "if" "else" "for" "while" "switch" "when"
  "return" "break" "continue" "goto" "yield"
  "defer" "errdefer" "try" "catch"
] @keyword.control

["in" "not" "instanceof" "orelse" "is" "as"] @keyword.operator

; A contextual keyword used as a name is a name.

(identifier _ @variable)
(parameter name: (identifier _ @variable.parameter))
(property name: (identifier _ @property))
(object_field name: (identifier _ @property))
(member name: (identifier _ @property))
(call function: (identifier _ @function))

; Punctuation, then the operators that reuse it

["(" ")" "[" "]" "{" "}"] @punctuation.bracket
["," ";" "." ":"] @punctuation.delimiter

["=>" "="] @operator
(binary operator: _ @operator)
(unary ["!" "~" "-" "+" "*" "**" "&"] @operator)
(type_expression ["?" "!" "*" "**" "[*]" "|" "=>"] @operator)
(member "?." @operator)
(subscript "?." @operator)
(shorthand ["." ".." "..."] @operator)

; Embedded languages and markup

(embedded ["<?" "<??" "?>" "??>"] @punctuation.special)
(embedded language: (language) @tag)

(jsx_element (path (identifier) @tag))
(jsx_element ["<" ">" "</" "/>"] @punctuation.bracket)
(jsx_attribute (identifier) @attribute)

; TSPX: everything above is languages/tsp/highlights.scm up to its "TSP only" part (build.sh checks it).

(tag ["<?" "<?+" "<?-" "?>" "+?>" "-?>"] @punctuation.special)
(template_gap ["?>" "+?>" "-?>"] @punctuation.special)
(output ["${" "}"] @punctuation.special)
(code ["params" "template"] @keyword)
(code "template" (identifier) @function)
