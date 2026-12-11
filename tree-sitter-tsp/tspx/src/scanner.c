#include "tree_sitter/parser.h"
#include <stdlib.h>
#include <wctype.h>
enum Token { TEXT, FOREIGN, LONG };
void *tree_sitter_tspx_external_scanner_create(void) { return NULL; }
void tree_sitter_tspx_external_scanner_destroy(void *p) {}
unsigned tree_sitter_tspx_external_scanner_serialize(void *p, char *s) { return 0; }
void tree_sitter_tspx_external_scanner_deserialize(void *p, const char *s, unsigned n) {}
static void advance(TSLexer *l) { l->advance(l,false); }
bool tree_sitter_tspx_external_scanner_scan(void *p, TSLexer *l, const bool *valid) {
  enum Token mode = valid[TEXT] ? TEXT : valid[LONG] ? LONG : FOREIGN;
  if (!valid[mode]) return false;
  bool any = false;
  l->result_symbol = mode;
  while (!l->eof(l)) {
    l->mark_end(l);
    int c=l->lookahead;
    advance(l);
    if (mode==TEXT) {
      if ((c=='<' && l->lookahead=='?') || (c=='$' && l->lookahead=='{')) return any;
      if (c=='\\' && !l->eof(l)) advance(l);
    } else {
      if(c=='?' && mode==LONG && l->lookahead=='?') { advance(l); if(l->lookahead=='>') return any; }
      else if(c=='?' && mode!=LONG && l->lookahead=='>') return any;
    }
    any=true;
  }
  l->mark_end(l);
  return any;
}
