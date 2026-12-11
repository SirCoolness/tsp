package site

import (
	"regexp"
	"strings"
	"unicode"
)

var languages = map[string]string{
	".cs": "C#", ".cpp": "C++", ".cc": "C++", ".h": "C++", ".hpp": "C++", ".c": "C", ".hlsl": "HLSL",
	".glsl": "GLSL", ".vert": "GLSL", ".frag": "GLSL", ".wgsl": "WGSL", ".php": "PHP", ".ts": "TypeScript", ".tsx": "TypeScript",
	".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".go": "Go", ".py": "Python", ".rs": "Rust",
	".sql": "SQL", ".sh": "Shell", ".html": "HTML", ".css": "CSS", ".tsp": "TSP", ".tspx": "TSP",
}
var foreign = regexp.MustCompile(`<([?]+)([a-z][a-z0-9]*)\s`)
var goEnd = regexp.MustCompile(`([\pL\pN_"'\x60)\]}]|\+\+|--)$`)
var pythonClause = regexp.MustCompile(`^(else|elif|except|finally|try)\b.*:$`)
var blockWord = regexp.MustCompile(`[a-zA-Z_][\pL\pN_]*$`)

// Blank comments and literals before counting delimiters. Preserve line boundaries.
func stripCode(s, lang string) string {
	var out strings.Builder
	for len(s) > 0 {
		c := s[0]
		switch {
		case strings.HasPrefix(s, "/*") && lang != "Python":
			end := strings.Index(s[2:], "*/")
			n := len(s)
			if end >= 0 {
				n = end + 4
			}
			out.WriteString(strings.Repeat("\n", strings.Count(s[:n], "\n")))
			s = s[n:]
		case strings.HasPrefix(s, "//") && lang != "Python" && lang != "TSP" || c == '#' && (lang == "Python" || lang == "PHP" || lang == "Shell"):
			i := strings.IndexByte(s, '\n')
			if i < 0 {
				return out.String()
			}
			s = s[i:]
		case lang == "Python" && (strings.HasPrefix(s, "\"\"\"") || strings.HasPrefix(s, "'''")):
			end := strings.Index(s[3:], s[:3])
			n := len(s)
			if end >= 0 {
				n = end + 6
			}
			out.WriteString("\"\"" + strings.Repeat("\n", strings.Count(s[:n], "\n")))
			s = s[n:]
		case c == '"' || c == '`' || c == '\'' && lang != "Rust":
			j := 1
			for j < len(s) && s[j] != c && (c == '`' || s[j] != '\n') {
				if s[j] == '\\' {
					j++
				}
				j++
			}
			j = min(len(s), j)
			out.WriteByte(c)
			out.WriteByte(c)
			out.WriteString(strings.Repeat("\n", strings.Count(s[:j], "\n")))
			s = s[min(len(s), j+1):]
		default:
			out.WriteByte(c)
			s = s[1:]
		}
	}
	return out.String()
}

func statements(text, lang string) int {
	count := 0
	if lang == "TSP" {
		var code strings.Builder
		for {
			m := foreign.FindStringSubmatchIndex(text)
			if m == nil {
				break
			}
			endTag := text[m[2]:m[3]] + ">"
			end := strings.Index(text[m[1]:], endTag)
			if end < 0 {
				code.WriteString(text[:m[1]])
				text = text[m[1]:]
				continue
			}
			sub := text[m[4]:m[5]]
			body := text[m[1] : m[1]+end]
			n := m[1] + end + len(endTag)
			if sub == "tsp" {
				code.WriteString(text[:n])
			} else {
				code.WriteString(text[:m[0]] + "x")
				language := map[string]string{"go": "Go", "python": "Python", "py": "Python"}[sub]
				if language == "" {
					language = "C"
				}
				count += statements(body, language)
			}
			text = text[n:]
		}
		code.WriteString(text)
		text = code.String()
	}
	lines := strings.Split(stripCode(text, lang), "\n")
	switch lang {
	case "", "HTML":
		return 0
	case "Go":
		for _, line := range lines {
			t := strings.TrimSpace(line)
			if !strings.HasPrefix(t, "for ") {
				count += strings.Count(t, ";")
			}
			if goEnd.MatchString(t) {
				count++
			}
		}
	case "Python":
		depth := 0
		joined := ""
		for _, line := range lines {
			t := strings.TrimSpace(line)
			joined = strings.TrimSpace(joined + " " + t)
			for _, c := range t {
				if strings.ContainsRune("([{", c) {
					depth++
				}
				if strings.ContainsRune(")]}", c) {
					depth--
				}
			}
			if depth > 0 || strings.HasSuffix(t, "\\") {
				continue
			}
			if joined != "" && !strings.HasPrefix(joined, "@") && joined != "\"\"" && joined != "''" && !pythonClause.MatchString(joined) {
				count++
			}
			depth = 0
			joined = ""
		}
	default:
		count += countBlocks(lines, lang == "TSP")
	}
	return count
}

func countBlocks(lines []string, values bool) int {
	type frame struct {
		block, content bool
		parens         int
	}
	stack := []frame{{block: true}}
	count := 0
	previous := ""
	for n, line := range lines {
		for i, c := range line {
			f := &stack[len(stack)-1]
			switch c {
			case '(', '[':
				f.parens++
				f.content = true
			case ')', ']':
				f.parens = max(0, f.parens-1)
			case ';':
				if f.parens == 0 {
					count++
					f.content = false
				}
			case '{':
				before := strings.TrimRightFunc(line[:i], unicode.IsSpace)
				if before == "" {
					before = previous
				}
				word := blockWord.FindString(before)
				block := word != "" && word != "return" && word != "with" && word != "in"
				for _, suffix := range []string{"=>", ")", "]", "?"} {
					block = block || strings.HasSuffix(before, suffix)
				}
				f.content = true
				stack = append(stack, frame{block: block})
			case '}':
				inner := frame{}
				if len(stack) > 1 {
					inner = *f
					stack = stack[:len(stack)-1]
					f = &stack[len(stack)-1]
				}
				if values && inner.block && inner.content {
					count++
				}
				rest := strings.TrimSpace(line[i+1:])
				after := rest
				for j := n + 1; after == "" && j < len(lines); j++ {
					after = strings.TrimSpace(lines[j])
				}
				ends := rest == "" && f.parens == 0
				for _, clause := range []string{"else", "catch", "finally", "orelse", "elif", "except"} {
					if strings.HasPrefix(after, clause) {
						ends = false
						break
					}
				}
				f.content = true
				if inner.block && ends {
					count++
					f.content = false
				}
			default:
				if !unicode.IsSpace(c) {
					f.content = true
				}
			}
		}
		if t := strings.TrimSpace(line); t != "" {
			previous = t
		}
	}
	return count
}
