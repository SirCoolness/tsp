package syntax

import (
	"fmt"
	"strings"
	"testing"
)

const contextWords = "global ref after const constructor group none protected abstract alias as async await catch class comptime context declare do enum extends fieldof flow from function implements import in init instanceof insteadof interface is keyof labelof lazy let many matching methodof module mut namespace new newtype not operator orelse parallel private public record sampler sequence settings shared spawn static storage struct texture trait try type typeof uniform uses var via when where with workgroup write"

func TestContextualNames(t *testing.T) {
	for _, word := range strings.Fields(contextWords) {
		t.Run(word, func(t *testing.T) {
			src := fmt.Sprintf("record Data(%[1]s: int); function %[1]s(%[1]s: int): int { let local = %[1]s; local } let n = %[1]s(1); %[1]s(1); class C { %[1]s(value: int): int => value; } let v = obj.%[1]s(1);", word)
			d := Parse("a.tsp", src)
			if len(d.Errors) > 0 {
				t.Fatalf("unexpected syntax for %s", word)
			}
			var calls int
			d.Root.Walk(func(n *Node) {
				if n.Kind == "call" && n.Child("function") != nil && n.Child("function").Text == word {
					calls++
				}
			})
			if calls != 2 {
				t.Errorf("got %d direct calls, want 2", calls)
			}
		})
	}
}
func TestReservedNames(t *testing.T) {
	for _, word := range strings.Fields("if else for while switch return break continue goto yield defer errdefer true false None") {
		if len(Parse("a.tsp", "let "+word+" = 1;").Errors) == 0 {
			t.Errorf("accepted reserved binding %s", word)
		}
	}
}
