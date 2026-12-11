const vscode = require("vscode");
const assert = require("node:assert");

exports.ext = () => vscode.extensions.getExtension("sircoolness.tsp");

exports.until = async (what, test, ms = 20000) => {
    const end = Date.now() + ms;
    for (;;) {
        const v = await test();
        if (v) return v;
        if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
        await new Promise((r) => setTimeout(r, 100));
    }
};

exports.open = async (path) => {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path));
    await vscode.window.showTextDocument(doc, { preview: false });
    return doc;
};

/** The scopes of the first token whose text is `text` on a line containing `line`. */
exports.scopesOf = async (uri, line, text) => {
    const tokens = await vscode.commands.executeCommand("_workbench.captureSyntaxTokens", uri);
    const doc = await vscode.workspace.openTextDocument(uri);
    const lineNo = doc.getText().split("\n").findIndex((l) => l.includes(line));
    assert.ok(lineNo >= 0, `no line with ${line}`);
    // captureSyntaxTokens returns the tokens in order, one array for the file; `r` is absent, so walk lines by text.
    let at = 0;
    const offsetOfLine = doc.offsetAt(new vscode.Position(lineNo, 0));
    const want = doc.getText().indexOf(text, offsetOfLine);
    for (const t of tokens) {
        const start = doc.getText().indexOf(t.c, at);
        if (start < 0) continue;
        at = start + t.c.length;
        if (start <= want && want < at) return t.t;
    }
    assert.fail(`no token for ${text} on ${line}`);
};
