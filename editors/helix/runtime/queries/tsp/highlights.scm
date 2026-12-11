(comment) @comment
(string) @string
(template) @string
(number) @constant.numeric
(literal) @constant.builtin
(attribute name: (identifier) @attribute)
(function_declaration name: (identifier) @function)
(call function: (identifier) @function)
(aggregate name: (identifier) @type)
(enum_member name: (identifier) @constant)
(property name: (identifier) @variable.other.member)
(member name: (identifier) @variable.other.member)
(label name: (identifier) @label)
["function" "let" "const" "none" "settings" "namespace" "static" "protected" "group" "after" "constructor" "flow" "return" "try" "if" "else" "for" "in" "switch" "goto" "class" "record" "enum" "import" "from" "comptime"] @keyword
(none_declaration name: (identifier) @constant)
(group_declaration name: (identifier) @variable.other.member)
(object_field name: (identifier) @variable.other.member)
(hole "???" @constant.builtin)
(parameter "ref" @keyword)
(ref_argument "ref" @keyword)
(unary "typeof" @keyword)
