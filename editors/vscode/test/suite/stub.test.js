// Against the fixture workspace: no tsp at startup, then other programs named tsp, then the stub.
const vscode = require("vscode");
const assert = require("node:assert");
const { existsSync, readFileSync, rmSync } = require("node:fs");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const { delimiter, join } = require("node:path");
const { ext, until, open, scopesOf } = require("./common");

const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
const fixtures = join(root, "..");
const file = (name) => join(root, name);
const stub = join(fixtures, "stub-tsp.js");
const foreign = join(fixtures, "path-foreign", "tsp");
const foreignRan = join(process.env.TMPDIR || tmpdir(), "tsp-foreign-ran");
const spawns = join(process.env.TMPDIR || tmpdir(), "tsp-stub-runs");
const setPath = (v) => vscode.workspace.getConfiguration("tsp").update("path", v, vscode.ConfigurationTarget.Global);
const setPort = (v) => vscode.workspace.getConfiguration("tsp").update("browser.port", v, vscode.ConfigurationTarget.Global);
const browserTabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => /simple browser|stub/i.test(t.label) || t.input?.viewType?.includes("simpleBrowser")).length;

describe("TSP extension (stub server)", () => {
    let api;

    it("activates on a .tsp file, with highlighting only while tsp is missing", async () => {
        const doc = await open(file("basics.tsp"));
        assert.strictEqual(doc.languageId, "tsp");
        await until("activation", () => ext().isActive);
        api = ext().exports;
        await api.ready();
        assert.strictEqual(api.binary(), undefined);
        assert.match(api.problem(), /isn't installed/);
        assert.strictEqual(api.running(), false);
        assert.match(await scopesOf(doc.uri, "record Player", "record"), /storage\.type|keyword/);
    });

    it("maps a template's inner extension to its output language", async () => {
        assert.strictEqual((await open(file("report.md.tspx"))).languageId, "tspx-markdown");
        assert.strictEqual((await open(file("page.html.tspx"))).languageId, "tspx-html");
        assert.strictEqual((await open(file("banner.tspx"))).languageId, "tspx");
    });

    it("scopes TSP lines", async () => {
        const uri = vscode.Uri.file(file("basics.tsp"));
        assert.match(await scopesOf(uri, "/** A player", "A player"), /comment\.block\.documentation\.tsp/);
        assert.match(await scopesOf(uri, "/* the top", "the top"), /comment\.block\.tsp/);
        assert.match(await scopesOf(uri, "record Player", "Player"), /entity\.name\.type/);
        assert.match(await scopesOf(uri, "let top", "|>"), /keyword\.operator\.pipe\.tsp/);
        assert.match(await scopesOf(uri, "let greeting", "hello"), /string\.quoted\.double\.tsp/);
    });

    it("scopes a markdown template: the text as markdown, the tags as TSP", async () => {
        const uri = vscode.Uri.file(file("report.md.tspx"));
        assert.match(await scopesOf(uri, "# ${title}", "#"), /markup\.heading/);
        assert.match(await scopesOf(uri, "# ${title}", "title"), /meta\.template\.expression\.tspx/);
        assert.match(await scopesOf(uri, "<? for player", "for"), /meta\.embedded\.block\.tsp.*keyword|keyword.*meta\.embedded\.block\.tsp/);
        assert.match(await scopesOf(uri, "**${player.name}**", "player"), /meta\.template\.expression\.tspx/);
    });

    it("scopes an HTML template, tags inside attribute strings too", async () => {
        const uri = vscode.Uri.file(file("page.html.tspx"));
        assert.match(await scopesOf(uri, "<p class", "p"), /entity\.name\.tag/);
        assert.match(await scopesOf(uri, "<p class", "cls"), /meta\.template\.expression\.tspx/);
    });

    it("skips another program named tsp on PATH, running nothing but --help on it", async () => {
        rmSync(foreignRan, { force: true });
        const before = process.env.PATH;
        process.env.PATH = [join(fixtures, "path-foreign"), join(fixtures, "path-ours"), before].join(delimiter);
        try {
            await vscode.commands.executeCommand("tsp.restartServer");
            await api.ready();
            assert.strictEqual(api.binary(), join(fixtures, "path-ours", "tsp"));
            await until("the client", () => api.running());
        } finally {
            process.env.PATH = before;
        }
        assert.ok(!existsSync(foreignRan), `the foreign tsp ran: ${existsSync(foreignRan) && readFileSync(foreignRan, "utf8")}`);
    });

    it("gives up on a tsp that never answers --help at 3 seconds, and moves on", async function () {
        this.timeout(20000);
        const before = process.env.PATH;
        process.env.PATH = [join(fixtures, "path-slow"), join(fixtures, "path-ours"), before].join(delimiter);
        const t0 = Date.now();
        try {
            await vscode.commands.executeCommand("tsp.restartServer");
            await api.ready();
        } finally {
            process.env.PATH = before;
        }
        assert.strictEqual(api.binary(), join(fixtures, "path-ours", "tsp"));
        assert.ok(Date.now() - t0 < 4200, `discovery took ${Date.now() - t0} ms`);
    });

    it("names a tsp.path that isn't TSP's binary, and runs nothing else on it", async () => {
        await setPath(foreign);
        await until("the restart", async () => (await api.ready(), api.problem()?.includes(foreign)));
        assert.match(api.problem(), /isn't TSP's binary/);
        assert.strictEqual(api.running(), false);
        assert.ok(!existsSync(foreignRan));
    });

    it("starts the client against the stub server: diagnostics and hover", async () => {
        await setPath(stub);
        await until("the client", async () => (await api.ready(), api.running()));
        assert.strictEqual(api.binary(), stub);
        const doc = await open(file("basics.tsp"));
        await until("the stub's diagnostic", () => vscode.languages.getDiagnostics(doc.uri).some((d) => d.message === "stub diagnostic"));
        const hovers = await vscode.commands.executeCommand("vscode.executeHoverProvider", doc.uri, new vscode.Position(1, 8));
        const text = hovers.flatMap((h) => h.contents.map((c) => c.value ?? c)).join("\n");
        assert.match(text, /stub hover/);
    });

    it("restarts the server", async () => {
        await vscode.commands.executeCommand("tsp.restartServer");
        await api.ready();
        assert.ok(api.running());
    });

    it("reports a busy port as a failed start, and opens nothing", async () => {
        const busy = createServer();
        await new Promise((r) => busy.listen(0, "127.0.0.1", r));
        await setPort(busy.address().port);
        try {
            const tabs = browserTabs();
            const result = await vscode.commands.executeCommand("tsp.openBrowser");
            assert.match(result.error, /didn't start: it exited with code 1: listen: .*EADDRINUSE/);
            assert.strictEqual(api.browsers(), 0);
            assert.strictEqual(browserTabs(), tabs);
        } finally {
            busy.close();
            await setPort(undefined);
        }
    });

    it("opens the code browser once for two opens at once, at the URL the server printed", async () => {
        rmSync(spawns, { force: true });
        process.env.STUB_TSP_LOG = spawns;
        try {
            const [a, b] = await Promise.all([vscode.commands.executeCommand("tsp.openBrowser"), vscode.commands.executeCommand("tsp.openBrowser")]);
            assert.match(a.url, /^http:\/\/127\.0\.0\.1:\d+$/);
            assert.strictEqual(b.url, a.url);
            assert.strictEqual(readFileSync(spawns, "utf8").split("\n").filter((l) => l.startsWith("site serve")).length, 1);
            assert.strictEqual(api.browsers(), 1);
            await until("a Simple Browser tab", () => browserTabs() > 0);
        } finally {
            delete process.env.STUB_TSP_LOG;
        }
    });

    it("checks the active folder with tsp check, at each finding's severity, and keeps its failure", async () => {
        await open(file("basics.tsp"));
        const result = await vscode.commands.executeCommand("tsp.checkWorkspace");
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.findings, 4);
        assert.match(result.error, /failed: 2 errors\./);
        const ds = vscode.languages.getDiagnostics(vscode.Uri.file(file("basics.tsp"))).filter((d) => d.source === "tsp check");
        const of = (m) => ds.find((d) => d.message === m);
        assert.strictEqual(of("stub finding").severity, vscode.DiagnosticSeverity.Error);
        assert.strictEqual(of("stub finding").range.start.line, 5);
        assert.strictEqual(of("stub finding").range.start.character, 4);
        assert.strictEqual(of("unresolved name Thing").severity, vscode.DiagnosticSeverity.Warning);
        assert.strictEqual(of("hole : int").severity, vscode.DiagnosticSeverity.Information);
    });

    it("doesn't publish a finding the server already shows at the same spot", async () => {
        const result = await vscode.commands.executeCommand("tsp.checkWorkspace");
        assert.strictEqual(result.published, 3);
        const all = vscode.languages.getDiagnostics(vscode.Uri.file(file("basics.tsp")));
        assert.strictEqual(all.filter((d) => d.message === "stub diagnostic").length, 1);
    });

    /** basics.tsp, dirty with the same text as on disk. */
    async function dirty() {
        const doc = await open(file("basics.tsp"));
        const editor = vscode.window.activeTextEditor;
        const end = doc.lineAt(doc.lineCount - 1).range.end;
        await editor.edit((e) => e.insert(end, " "));
        await editor.edit((e) => e.delete(new vscode.Range(end, end.translate(0, 1))));
        assert.ok(doc.isDirty);
        return doc;
    }

    it("leaves an unsaved file to the server when the user checks saved files only", async () => {
        const doc = await dirty();
        const result = await vscode.commands.executeCommand("tsp.checkWorkspace", { unsaved: "skip" });
        assert.strictEqual(result.skipped, 1);
        assert.strictEqual(result.published, 0);
        assert.strictEqual(vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === "tsp check").length, 0);
        assert.ok(doc.isDirty);
    });

    it("saves unsaved files first when the user says so", async () => {
        const doc = await dirty();
        const result = await vscode.commands.executeCommand("tsp.checkWorkspace", { unsaved: "save" });
        assert.ok(!doc.isDirty);
        assert.strictEqual(result.skipped, 0);
        assert.strictEqual(result.published, 3);
    });
});
