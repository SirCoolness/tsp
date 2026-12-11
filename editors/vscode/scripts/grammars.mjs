// Copies the repo's two grammars into syntaxes/, writes one grammar per template output language
// (grammar/README.md, "Templates over their output's language") and the matching
// contributes.languages and contributes.grammars in package.json.
// `node scripts/grammars.mjs --check` exits 1 when package.json is out of date.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, "..");
const grammarDir = join(ext, "..", "..", "grammar");
const syntaxes = join(ext, "syntaxes");

// A template's inner extension, the grammar its text is highlighted with, and the VS Code
// language that grammar belongs to. `.txt.tspx` and anything not listed stay `tspx`.
const OUTPUTS = [
    { id: "html", title: "HTML", exts: ["html", "htm"], scope: "text.html.basic" },
    { id: "markdown", title: "Markdown", exts: ["md", "markdown"], scope: "text.html.markdown" },
    { id: "css", title: "CSS", exts: ["css"], scope: "source.css" },
    { id: "javascript", title: "JavaScript", exts: ["js", "mjs"], scope: "source.js" },
    { id: "typescript", title: "TypeScript", exts: ["ts"], scope: "source.ts" },
    { id: "json", title: "JSON", exts: ["json"], scope: "source.json" },
    { id: "yaml", title: "YAML", exts: ["yaml", "yml"], scope: "source.yaml" },
    { id: "sql", title: "SQL", exts: ["sql"], scope: "source.sql" },
    { id: "xml", title: "XML", exts: ["xml", "svg"], scope: "text.xml" },
    { id: "python", title: "Python", exts: ["py"], scope: "source.python" },
    { id: "shellscript", title: "Shell", exts: ["sh"], scope: "source.shell" },
];

// The VS Code language of each scope a `<?lang ?>` block embeds. Languages VS Code doesn't
// ship (zig, wgsl, glsl, kotlin, haskell, graphql) are left out: their blocks still tokenize.
const LANGUAGE_OF_SCOPE = {
    "source.tsp": "tsp", "source.python": "python", "source.rust": "rust", "source.sql": "sql",
    "source.ts": "typescript", "source.tsx": "typescriptreact", "source.js": "javascript",
    "source.cs": "csharp", "source.cpp": "cpp", "source.c": "c", "source.go": "go",
    "source.hlsl": "hlsl", "source.shell": "shellscript", "source.php": "php", "source.ruby": "ruby",
    "source.java": "java", "source.swift": "swift", "source.json": "json", "source.yaml": "yaml",
    "source.css": "css", "text.html.basic": "html", "text.html.markdown": "markdown",
};

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const tsp = read(join(grammarDir, "tsp.tmLanguage.json"));
const tspx = read(join(grammarDir, "tsp-template.tmLanguage.json"));

const blocks = tsp.repository["embedded-known"].patterns;
const embedded = Object.fromEntries(
    blocks.filter((b) => LANGUAGE_OF_SCOPE[b.contentName]).map((b) => [b.name, LANGUAGE_OF_SCOPE[b.contentName]]),
);
const templateCode = { "meta.embedded.block.tsp": "tsp", "meta.template.expression.tspx": "tsp", ...embedded };
// Where the tags are not injected again: inside TSP code and inside another language's block.
const notInside = ["meta.embedded.block.tsp", "meta.template.expression.tspx", "meta.embedded.block.other.tspx", ...blocks.map((b) => b.name)];

const outputScope = (o) => `${o.scope.replace(/\.basic$/, "")}.tspx`;
const wrapper = (o) => ({
    name: `TSP template (${o.title})`,
    scopeName: outputScope(o),
    patterns: [{ include: o.scope }],
    injections: { [`L:${outputScope(o)} - (${notInside.join(" | ")})`]: { patterns: [{ include: "text.tspx#tags" }] } },
});

const languages = [
    { id: "tsp", aliases: ["TSP", "tsp"], extensions: [".tsp"], configuration: "./language-configuration.json", icon: { light: "./icons/tsp.svg", dark: "./icons/tsp.svg" } },
    { id: "tspx", aliases: ["TSP template", "tspx"], extensions: [".tspx"], configuration: "./template-configuration.json", icon: { light: "./icons/tsp.svg", dark: "./icons/tsp.svg" } },
    ...OUTPUTS.map((o) => ({
        id: `tspx-${o.id}`,
        aliases: [`TSP template (${o.title})`],
        extensions: o.exts.map((e) => `.${e}.tspx`),
        configuration: "./template-configuration.json",
        icon: { light: "./icons/tsp.svg", dark: "./icons/tsp.svg" },
    })),
];
const grammars = [
    { language: "tsp", scopeName: "source.tsp", path: "./syntaxes/tsp.tmLanguage.json", embeddedLanguages: embedded },
    { language: "tspx", scopeName: "text.tspx", path: "./syntaxes/tsp-template.tmLanguage.json", embeddedLanguages: templateCode },
    ...OUTPUTS.map((o) => ({
        language: `tspx-${o.id}`,
        scopeName: outputScope(o),
        path: `./syntaxes/tspx-${o.id}.tmLanguage.json`,
        embeddedLanguages: { [o.scope]: o.id, ...(o.id === "html" ? { "source.css": "css", "source.js": "javascript" } : {}), ...templateCode },
    })),
];

const pkgPath = join(ext, "package.json");
const pkg = read(pkgPath);
const before = JSON.stringify(pkg, null, 4) + "\n";
pkg.contributes.languages = languages;
pkg.contributes.grammars = grammars;
pkg.activationEvents = ["workspaceContains:**/*.{tsp,tspx}", ...languages.map((l) => `onLanguage:${l.id}`)];
const after = JSON.stringify(pkg, null, 4) + "\n";

if (process.argv.includes("--check")) {
    if (before !== after) {
        console.error("package.json is out of date: run node scripts/grammars.mjs");
        process.exit(1);
    }
} else {
    mkdirSync(syntaxes, { recursive: true });
    writeFileSync(join(syntaxes, "tsp.tmLanguage.json"), JSON.stringify(tsp, null, 1));
    writeFileSync(join(syntaxes, "tsp-template.tmLanguage.json"), JSON.stringify(tspx, null, 1));
    for (const o of OUTPUTS) writeFileSync(join(syntaxes, `tspx-${o.id}.tmLanguage.json`), JSON.stringify(wrapper(o), null, 1));
    if (before !== after) writeFileSync(pkgPath, after);
}
