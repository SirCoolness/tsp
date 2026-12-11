// Against the repo's examples with a real tsp binary (TSP_BIN), and screenshots into TSP_SHOTS.
const vscode = require("vscode");
const assert = require("node:assert");
const { execFileSync } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const { ext, until, open } = require("./common");

const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
const shots = process.env.TSP_SHOTS;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** A screenshot of the whole X display (the tests run under Xvfb), when TSP_SHOTS is set. */
async function shot(name) {
    if (!shots) return;
    await vscode.commands.executeCommand("notifications.clearAll");
    await pause(1500);
    mkdirSync(shots, { recursive: true });
    // The display is black around the editor's window: -trim crops to the window.
    execFileSync("import", ["-window", "root", "-trim", "+repage", join(shots, `${name}.png`)]);
}

async function reveal(doc, line, text) {
    const editor = await vscode.window.showTextDocument(doc, { preview: false });
    const lineNo = doc.getText().split("\n").findIndex((l) => l.includes(line));
    const at = new vscode.Position(lineNo, doc.lineAt(lineNo).text.indexOf(text) + 1);
    editor.selection = new vscode.Selection(at, at);
    editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    return at;
}

describe("TSP extension (real server, examples)", () => {
    let api;

    before(async () => {
        await vscode.commands.executeCommand("workbench.action.closeSidebar").then(undefined, () => undefined);
        await vscode.commands.executeCommand("workbench.action.closePanel").then(undefined, () => undefined);
        await vscode.commands.executeCommand("workbench.action.closeAuxiliaryBar").then(undefined, () => undefined);
    });

    it("highlights a .tsp file", async () => {
        const doc = await open(join(root, "languages-and-templates", "health.tsp"));
        await until("activation", () => ext().isActive);
        api = ext().exports;
        await until("the client", () => api.running());
        await shot("tsp-health");
    });

    it("hovers from the server", async () => {
        const doc = await open(join(root, "languages-and-templates", "health.tsp"));
        const at = await reveal(doc, "let days = try await dailyPlayers", "dailyPlayers");
        const hovers = await until("a hover", async () => {
            const hs = await vscode.commands.executeCommand("vscode.executeHoverProvider", doc.uri, at);
            return hs.length && hs;
        });
        const text = hovers.flatMap((h) => h.contents.map((c) => c.value ?? c)).join("\n");
        assert.match(text, /dailyPlayers/);
        await vscode.commands.executeCommand("editor.action.showHover");
        await shot("tsp-hover");
    });

    it("finds a definition", async () => {
        const doc = await open(join(root, "languages-and-templates", "health.tsp"));
        const at = await reveal(doc, "(retention, trend, fingerprint) |> Health", "Health");
        const defs = await vscode.commands.executeCommand("vscode.executeDefinitionProvider", doc.uri, at);
        assert.ok(defs.length > 0);
        const target = defs[0].targetRange ?? defs[0].range;
        assert.strictEqual(target.start.line, 14);
    });

    it("runs tsp check into the Problems panel", async () => {
        const result = await vscode.commands.executeCommand("tsp.checkWorkspace");
        assert.ok(result.findings > 0, JSON.stringify(result));
        const all = vscode.languages.getDiagnostics();
        const ours = all.flatMap(([, ds]) => ds).filter((d) => d.source === "tsp check");
        assert.strictEqual(ours.length, result.published);
        for (const [, ds] of all) {
            const spots = ds.map((d) => `${d.range.start.line}:${d.range.start.character}:${d.message}`);
            assert.strictEqual(new Set(spots).size, spots.length, `a finding shows twice: ${spots}`);
        }
        await vscode.commands.executeCommand("workbench.action.closePanel");
    });

    it("highlights a markdown template", async () => {
        const doc = await open(join(root, "languages-and-templates", "weekly-report.md.tspx"));
        assert.strictEqual(doc.languageId, "tspx-markdown");
        await shot("tspx-weekly-report-md");
    });

    it("highlights an HTML template", async () => {
        const doc = await open(join(root, "languages-and-templates", "leaderboard.html.tspx"));
        assert.strictEqual(doc.languageId, "tspx-html");
        await shot("tspx-leaderboard-html");
    });

    it("offers the Material Deep Ocean theme", async () => {
        await vscode.workspace.getConfiguration("workbench").update("colorTheme", "TSP Material Deep Ocean", vscode.ConfigurationTarget.Global);
        await open(join(root, "languages-and-templates", "health.tsp"));
        await shot("ocean-tsp-health");
        await open(join(root, "languages-and-templates", "weekly-report.md.tspx"));
        await shot("ocean-tspx-weekly-report-md");
        await vscode.workspace.getConfiguration("workbench").update("colorTheme", undefined, vscode.ConfigurationTarget.Global);
    });

    it("opens the code browser", async function () {
        this.timeout(120000);
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
        const result = await vscode.commands.executeCommand("tsp.openBrowser");
        assert.match(result.url ?? result.error, /^http:\/\/127\.0\.0\.1:\d+$/);
        await until("a Simple Browser tab", () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /simple browser|TSP/i.test(t.label)), 60000);
        await pause(4000);
        await shot("code-browser");
    });
});
