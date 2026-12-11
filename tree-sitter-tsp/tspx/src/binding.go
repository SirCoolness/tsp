package grammar

/*
#cgo CFLAGS: -std=c11 -I.
#include "tree_sitter/parser.h"
extern const TSLanguage *tree_sitter_tspx(void);
*/
import "C"
import "unsafe"

func Language() unsafe.Pointer { return unsafe.Pointer(C.tree_sitter_tspx()) }
