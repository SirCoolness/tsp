(namespace_block
  "namespace" @context
  path: (_) @name) @item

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

(source_file
  (binding
    kind: _ @context
    (names (pattern name: (_) @name))) @item)

(namespace_block
  (binding
    kind: _ @context
    (names (pattern name: (_) @name))) @item)
