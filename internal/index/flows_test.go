package index

import (
	"github.com/SirCoolness/tsp/internal/syntax"
	"path/filepath"
	"strings"
	"testing"
)

func TestSourceSwitch(t *testing.T) {
	const src = `record Order(total: int); record Form; record Fax; record Audit; record Other;
function fromForm(f:Form):Order;
function fromFax(f:Fax):!Order;
function fromAudit(a:Audit):Order;
@sample function sample(o:Other):Order;
private function hidden(o:Other):Order;
flow intake(input) { order = input |> switch { let o:Order => o, let f:Form => fromForm(f) }; order }
flow written(input: Order | Form | Fax) { input |> switch { let o:Order => o } }
flow wildcard(input: Order | Fax) { input |> switch { _ => 1 } }
flow invalid(input) { input }
function consume(x:Fax, f:Form) { intake(x); intake(f); }`
	w := project(t, map[string]string{"child/shop.tsp": src, "scope.tsp": "settings { hints.notSources = [Audit]; }"})
	f := w.Files[filepath.Join(w.Root, "child/shop.tsp")]
	flow := w.ByName["intake"][0]
	for _, s := range []*Symbol{flow, w.ByName["input"][0]} {
		if !strings.Contains(w.Hover(s), "Order | Form") {
			t.Error(w.Hover(s))
		}
	}
	var missing, invalid, rejected int
	for _, d := range f.Diagnostics {
		switch d.Code {
		case "flow-argument":
			rejected++
		case "missing-arm":
			missing++
			if d.Severity != 1 || (!strings.HasSuffix(d.Message, "Form") && !strings.HasSuffix(d.Message, "Fax")) {
				t.Error(d)
			}
		case "flow-input":
			invalid++
		}
	}
	if missing != 2 || invalid != 1 || rejected != 1 {
		t.Error(f.Diagnostics)
	}
	var offers []string
	for _, o := range f.Sources {
		if within(o.Switch, flow.Decl) {
			offers = append(offers, o.Type)
		}
	}
	if strings.Join(offers, ",") != "Fax" {
		t.Error(offers)
	}
	w.Set(filepath.Join(w.Root, "scope.tsp"), "settings { hints.sources = false; }")
	w.Rebuild()
	if len(f.Sources) != 0 {
		t.Fatal(f.Sources)
	}
}

func TestFlowCondition(t *testing.T) {
	w := project(t, map[string]string{"shop.tsp": `record Order(total:int);
function large(value:int):bool;
function large(value:Order):bool;
function review(value:Order):Order;
flow check(order:Order) { held = order |> if (large) { review }; held |> if (_.total > 1) { review } }`})
	f := w.Files[filepath.Join(w.Root, "shop.tsp")]
	for _, id := range f.IDs {
		if id.Text == "large" && id.Parent.Kind == "tuple" {
			if ds := f.Bindings[id]; len(ds) != 1 || !strings.Contains(ds[0].Signature, "value:Order") {
				t.Fatal(ds)
			}
		}
		if id.Text == "total" && id.Parent.Kind == "member" && len(f.Bindings[id]) != 1 {
			t.Fatal("missing placeholder field")
		}
	}
	if len(f.Diagnostics) > 0 {
		t.Fatal(f.Diagnostics)
	}
}

func TestInlayArgumentMapping(t *testing.T) {
	src := `record R(body:str);
function send(to:str, body:str, copies:int=1);
function send(code:int, message:str);
function example(r:R,to:str) {
send(to,r.body);
send(1,"hi");
send("a",body="b");
send("a");
}`
	w := project(t, map[string]string{"calls.tsp": src})
	f := w.Files[filepath.Join(w.Root, "calls.tsp")]
	var got []string
	for _, h := range w.InlayHints(f, syntax.Range{End: f.Doc.Pos(len(src))}) {
		got = append(got, h.Label)
		if h.Kind != 2 || !h.PaddingRight {
			t.Fatal(h)
		}
	}
	if strings.Join(got, ",") != "code:,message:,to:" {
		t.Fatal(got)
	}
}

func TestInlayPipeAndAmbiguity(t *testing.T) {
	src := `function clamp(x:int,min:int,max:int):int;
function choose(x:float,left:int);
function choose(y:float,right:int);
1 |> clamp(0,3);
1 |> clamp(_,0,3);
choose(1.0,2);
unknown(2,3);`
	w := project(t, map[string]string{"args.tsp": src})
	f := w.Files[filepath.Join(w.Root, "args.tsp")]
	rangeFrom := func(line int) syntax.Range {
		return syntax.Range{Start: syntax.Position{Line: line}, End: f.Doc.Pos(len(src))}
	}
	for _, tc := range []struct {
		line int
		want string
	}{{3, "min:,max:,x:,min:,max:"}, {4, "x:,min:,max:"}, {5, ""}} {
		var labels []string
		for _, h := range w.InlayHints(f, rangeFrom(tc.line)) {
			labels = append(labels, h.Label)
		}
		if got := strings.Join(labels, ","); got != tc.want {
			t.Fatalf("line %d: %s", tc.line, got)
		}
	}
}

func TestResolvedSourceContracts(t *testing.T) {
	w := project(t, map[string]string{
		"types.tsp": `record WebForm; record CsvRow; record Other; enum PaidBy { Card, Wallet }
type Source=WebForm | CsvRow; type Input=Source;`,
		"flow.tsp": `flow aliased(input:Input) { input |> switch { let f:global.WebForm => f, let c:CsvRow => c } }
flow byMember(p:PaidBy) { p |> switch { .Card => 1, .Wallet => 2 } }
flow byList(p:list[ WebForm ]) { p |> switch { let f:list[WebForm] => f } }
flow missing(input:Source) { input |> switch { let f:WebForm => f } }
function consume(f:WebForm, row:CsvRow, src:Source, wrong:Other, rows:list[WebForm]) {
    aliased(f); aliased(row); aliased(src); aliased(wrong); byList(rows);
}`})
	f := w.Files[filepath.Join(w.Root, "flow.tsp")]
	var errors []string
	for _, d := range f.Diagnostics {
		if d.Severity == 1 {
			errors = append(errors, d.Message)
		}
	}
	if len(errors) != 2 || !strings.Contains(strings.Join(errors, "\n"), "missing's switch has no arm for CsvRow") || !strings.Contains(strings.Join(errors, "\n"), "aliased does not accept Other") {
		t.Fatal(f.Diagnostics)
	}
}

func TestFlowPredicateParameter(t *testing.T) {
	w := project(t, map[string]string{"f.tsp": `record Order;
function review(o:Order):Order;
function invalid():bool;
flow f(o:Order,keep:(Order) => bool) { x=o |> if (keep) { review }; x |> if (invalid) { review } }`})
	f := w.Files[filepath.Join(w.Root, "f.tsp")]
	var failures []string
	for _, d := range f.Diagnostics {
		if d.Severity == 1 {
			failures = append(failures, f.Doc.Text[f.Doc.Offset(d.Range.Start):f.Doc.Offset(d.Range.End)])
		}
	}
	if strings.Join(failures, ",") != "invalid" {
		t.Fatal(f.Diagnostics)
	}
}

func TestPipeValueAnnotationDepth(t *testing.T) {
	w := project(t, map[string]string{"f.tsp": `enum Mode { On } function mode(n:int):Mode;
flow f(n:int) { x=n |> mode; x }`})
	f := w.Files[filepath.Join(w.Root, "f.tsp")]
	id := f.IDs[len(f.IDs)-1]
	if w.valueAnnotation(f, id, 0).node == nil || w.valueAnnotation(f, id, 100).node != nil {
		t.Fatal("pipe result must respect the remaining inference depth")
	}
}
