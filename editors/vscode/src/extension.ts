import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import * as vscode from "vscode";
import { LanguageClient, LanguageClientOptions, ServerOptions, State } from "vscode-languageclient/node";
import { findBinary, Found, Missing } from "./binary";
import { Browsers } from "./browser";
import { parseCheck, Severity } from "./check";

const MISSING_NOTICE = "tsp.missingBinaryNoticeShown";
const SEVERITY: Record<Severity, vscode.DiagnosticSeverity> = {
    error: vscode.DiagnosticSeverity.Error,
    warning: vscode.DiagnosticSeverity.Warning,
    info: vscode.DiagnosticSeverity.Information,
};

let client: LanguageClient | undefined;
let binary: Found | Missing = { reason: "none" };
let output: vscode.OutputChannel;
let checks: vscode.DiagnosticCollection;
let browsers: Browsers;
let context: vscode.ExtensionContext;
let starting: Promise<void> = Promise.resolve();

/** What `tsp check` found, and whether it passed. */
export interface CheckResult {
    ok: boolean;
    /** Every finding the check printed, which decides `ok`. */
    findings: number;
    /** Those put in the Problems panel: not in an unsaved file, not already there from the server. */
    published: number;
    /** Unsaved files left to the server. */
    skipped: number;
    error?: string;
}

/** What the tests read. */
export interface Api {
    binary(): string | undefined;
    problem(): string | undefined;
    running(): boolean;
    ready(): Promise<void>;
    browsers(): number;
}

const found = (b: Found | Missing): b is Found => "path" in b && !("reason" in b);

export function activate(ctx: vscode.ExtensionContext): Api {
    context = ctx;
    output = vscode.window.createOutputChannel("TSP");
    checks = vscode.languages.createDiagnosticCollection("tsp-check");
    browsers = new Browsers((text) => output.append(text));
    ctx.subscriptions.push(
        output,
        checks,
        vscode.commands.registerCommand("tsp.restartServer", () => (starting = restart())),
        vscode.commands.registerCommand("tsp.checkWorkspace", checkWorkspace),
        vscode.commands.registerCommand("tsp.openBrowser", openBrowser),
        vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration("tsp.path")) starting = restart();
        }),
        // A finding from `tsp check` is stale once its file changes; the server's own stay live.
        vscode.workspace.onDidChangeTextDocument((e) => e.contentChanges.length && checks.delete(e.document.uri)),
        vscode.workspace.onDidChangeWorkspaceFolders((e) => e.removed.forEach((f) => browsers.stop(f.uri.fsPath))),
    );
    starting = start();
    return {
        binary: () => (found(binary) ? binary.path : undefined),
        problem: () => (found(binary) ? undefined : describe(binary)),
        running: () => client?.state === State.Running,
        ready: () => starting,
        browsers: () => browsers.size,
    };
}

export async function deactivate(): Promise<void> {
    await Promise.all([browsers?.stopAll(), client?.stop().catch(() => undefined)]);
}

async function locate(): Promise<Found | Missing> {
    binary = await findBinary(vscode.workspace.getConfiguration("tsp").get<string>("path", ""));
    return binary;
}

const describe = (m: Missing) =>
    m.reason === "setting" ? `tsp.path is set to ${m.path}, which ${m.why}.` : "the tsp binary isn't installed, so there's highlighting only.";

async function start(): Promise<void> {
    const b = await locate();
    if (!found(b)) {
        output.appendLine(`TSP: ${describe(b)}`);
        void notice(b);
        return;
    }
    output.appendLine(`tsp: ${b.path} (from ${b.from})`);
    const run = { command: b.path, args: ["lsp"] };
    const serverOptions: ServerOptions = { run, debug: run };
    const clientOptions: LanguageClientOptions = {
        documentSelector: [
            { scheme: "file", language: "tsp" },
            { scheme: "file", pattern: "**/*.tspx" },
        ],
        outputChannel: output,
        synchronize: { fileEvents: vscode.workspace.createFileSystemWatcher("**/*.{tsp,tspx}") },
    };
    client = new LanguageClient("tsp", "TSP", serverOptions, clientOptions);
    try {
        await client.start();
    } catch (e) {
        output.appendLine(`the language server didn't start: ${e instanceof Error ? e.message : e}`);
    }
}

async function restart(): Promise<void> {
    await starting.catch(() => undefined);
    const old = client;
    client = undefined;
    await old?.stop().catch(() => undefined);
    await start();
}

/** The extension's README, as packaged (vsce writes readme.md) or from source. */
async function showInstall(): Promise<void> {
    const readme = ["README.md", "readme.md"].map((n) => join(context.extensionPath, n)).find(existsSync);
    if (readme) {
        await vscode.commands.executeCommand("markdown.showPreview", vscode.Uri.file(readme));
    } else {
        await vscode.commands.executeCommand("extension.open", context.extension.id);
    }
}

/**
 * No binary: once per install, how to get one. A `tsp.path` that names something else: every
 * time, with the path, since the user set it.
 */
async function notice(m: Missing): Promise<void> {
    if (m.reason === "none") {
        if (context.globalState.get(MISSING_NOTICE)) return;
        await context.globalState.update(MISSING_NOTICE, true);
    }
    const show = m.reason === "none" ? vscode.window.showInformationMessage : vscode.window.showWarningMessage;
    const pick = await show(`TSP: ${describe(m)} Install it, or set tsp.path.`, "How to install", "Set path");
    if (pick === "How to install") await showInstall();
    else if (pick === "Set path") await vscode.commands.executeCommand("workbench.action.openSettings", "tsp.path");
}

/** The workspace folder of the active file, else the first one. */
function folder(): vscode.WorkspaceFolder | undefined {
    const doc = vscode.window.activeTextEditor?.document;
    return (doc && vscode.workspace.getWorkspaceFolder(doc.uri)) ?? vscode.workspace.workspaceFolders?.[0];
}

async function needBinary(): Promise<string | undefined> {
    if (found(binary) || found(await locate())) return (binary as Found).path;
    const pick = await vscode.window.showErrorMessage(`TSP: ${describe(binary as Missing)}`, "How to install", "Set path");
    if (pick === "How to install") await showInstall();
    else if (pick === "Set path") await vscode.commands.executeCommand("workbench.action.openSettings", "tsp.path");
    return undefined;
}

const isTspFile = (uri: vscode.Uri) => /\.tspx?$/.test(uri.path);
const sameSpot = (a: vscode.Diagnostic, b: vscode.Diagnostic) => a.range.start.isEqual(b.range.start) && a.message === b.message;

/** How Check workspace treats unsaved TSP files: save them, or check what's on disk and leave them be. */
export type Unsaved = "save" | "skip";

/**
 * Runs `tsp check` on the active file's folder into the Problems panel. The server indexes one
 * root, so in a multi-root window this is how another folder gets checked.
 * - `tsp check` reads the disk, so unsaved TSP files of the folder are saved first, or, when the
 *   user declines, keep only the server's live findings
 * - a finding the server already publishes at the same spot isn't published twice
 * - a failed check (findings at error severity, or no check at all) is reported, not just listed
 */
async function checkWorkspace(options?: { unsaved?: Unsaved }): Promise<CheckResult | undefined> {
    const tsp = await needBinary();
    const root = folder();
    if (!tsp || !root) return undefined;
    const dir = root.uri.fsPath;
    const dirty = vscode.workspace.textDocuments.filter(
        (d) => d.isDirty && isTspFile(d.uri) && vscode.workspace.getWorkspaceFolder(d.uri) === root,
    );
    let unsaved = options?.unsaved;
    if (dirty.length && !unsaved) {
        const save = `Save ${plural(dirty.length, "file")}`;
        const pick = await vscode.window.showWarningMessage(
            `TSP: tsp check reads the saved files, and ${root.name} has ${plural(dirty.length, "unsaved TSP file")}.`,
            save,
            "Check saved files",
        );
        if (!pick) return undefined;
        unsaved = pick === save ? "save" : "skip";
    }
    if (dirty.length && unsaved === "save") await Promise.all(dirty.map((d) => d.save()));
    const skip = new Set(unsaved === "skip" ? dirty.map((d) => d.uri.toString()) : []);

    const run = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) =>
        execFile(tsp, ["check", dir], { cwd: dir, maxBuffer: 64 << 20 }, (err, stdout, stderr) =>
            resolve({ code: err ? (typeof err.code === "number" ? err.code : -1) : 0, stdout, stderr }),
        ),
    );
    if (run.stderr) output.appendLine(run.stderr.trimEnd());
    const findings = parseCheck(run.stdout);
    const stale: vscode.Uri[] = [];
    checks.forEach((uri) => vscode.workspace.getWorkspaceFolder(uri) === root && stale.push(uri));
    stale.forEach((uri) => checks.delete(uri));
    const byFile = new Map<string, vscode.Diagnostic[]>();
    for (const f of findings) {
        const at = new vscode.Position(f.line - 1, f.column - 1);
        const d = new vscode.Diagnostic(new vscode.Range(at, at), f.message, SEVERITY[f.severity]);
        d.source = "tsp check";
        const file = vscode.Uri.file(isAbsolute(f.file) ? f.file : join(dir, f.file)).toString();
        byFile.set(file, [...(byFile.get(file) ?? []), d]);
    }
    let published = 0;
    for (const [file, ds] of byFile) {
        if (skip.has(file)) continue;
        const uri = vscode.Uri.parse(file);
        const live = vscode.languages.getDiagnostics(uri);
        const fresh = ds.filter((d) => !live.some((l) => sameSpot(l, d)));
        if (fresh.length) checks.set(uri, fresh);
        published += fresh.length;
    }
    await vscode.commands.executeCommand("workbench.actions.view.problems");
    const result = { findings: findings.length, published, skipped: skip.size };
    if (run.code === 0) return { ok: true, ...result };
    const ran = run.code === 1 && /^\d+ files, /m.test(run.stdout);
    const error = ran
        ? `TSP: the check of ${root.name} failed: ${plural(findings.filter((f) => f.severity === "error").length, "error")}.`
        : `TSP: tsp check didn't run on ${root.name}${run.stderr.trim() ? `: ${run.stderr.trim().split("\n").pop()}` : ` (exit ${run.code})`}.`;
    void vscode.window.showErrorMessage(error);
    return { ok: false, ...result, error };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Runs `tsp site serve` on the active folder and opens the URL it bound in the editor's Simple Browser. */
async function openBrowser(): Promise<{ url?: string; error?: string } | undefined> {
    const tsp = await needBinary();
    const root = folder();
    if (!tsp || !root) return undefined;
    const port = vscode.workspace.getConfiguration("tsp").get<number>("browser.port", 0);
    let bound: string;
    try {
        bound = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "TSP: starting the code browser" }, () =>
            browsers.url(tsp, root.uri.fsPath, port),
        );
    } catch (e) {
        const error = `TSP: the code browser didn't start: ${e instanceof Error ? e.message : e}`;
        output.appendLine(error);
        void vscode.window.showErrorMessage(error);
        return { error };
    }
    // A remote window (code-server, SSH, a container) reaches the port through the editor's forwarding.
    const url = (await vscode.env.asExternalUri(vscode.Uri.parse(bound))).toString(true);
    try {
        await vscode.commands.executeCommand("simpleBrowser.show", url);
    } catch {
        await vscode.env.openExternal(vscode.Uri.parse(url));
    }
    return { url: bound };
}
