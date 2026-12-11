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
(property name: (identifier) @variable.member)
(member name: (identifier) @variable.member)
(label name: (identifier) @label)
["function" "let" "const" "none" "settings" "namespace" "static" "protected" "group" "after" "constructor" "flow" "return" "try" "if" "else" "for" "in" "switch" "goto" "class" "record" "enum" "import" "from" "comptime"] @keyword
(none_declaration name: (identifier) @constant)
(group_declaration name: (identifier) @variable.member)
(object_field name: (identifier) @variable.member)
(hole "???" @constant.builtin)
(parameter "ref" @keyword)
(ref_argument "ref" @keyword)
(unary "typeof" @keyword)
