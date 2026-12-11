(comment) @comment
(string) @string
(template) @string
(number) @number
(literal) @constant.builtin
(attribute name: (identifier) @attribute)
(function_declaration name: (identifier) @function)
(call function: (identifier) @function.call)
(aggregate name: (identifier) @type)
(enum_member name: (identifier) @constant)
(property name: (identifier) @property)
(member name: (identifier) @property)
(label name: (identifier) @label)
["function" "let" "const" "none" "settings" "namespace" "static" "protected" "group" "after" "constructor" "flow" "return" "try" "if" "else" "for" "in" "switch" "goto" "class" "record" "enum" "import" "from" "comptime"] @keyword
(none_declaration name: (identifier) @constant)
(group_declaration name: (identifier) @property)
(object_field name: (identifier) @property)
(hole "???" @constant.builtin)
(parameter "ref" @keyword)
(ref_argument "ref" @keyword)
(unary "typeof" @keyword)
