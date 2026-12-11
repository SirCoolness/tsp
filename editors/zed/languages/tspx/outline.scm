(function_declaration
  kind: _ @context
  name: (_) @name) @item

(aggregate
  kind: _ @context
  name: (_) @name) @item

(enum_declaration
  "enum" @context
  name: (_) @name) @item

(enum_member
  name: (_) @name) @item

(alias_declaration
  kind: _ @context
  name: (_) @name) @item

(sequence_declaration
  "sequence" @context
  name: (_) @name) @item

(none_declaration
  "none" @context
  name: (_) @name) @item

(method
  "operator"? @context
  name: _ @name) @item

(property
  name: (_) @name) @item

(code
  (binding
    kind: _ @context
    (names (pattern name: (_) @name))) @item)
