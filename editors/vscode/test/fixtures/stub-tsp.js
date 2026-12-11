#!/usr/bin/env node
// A stand-in for the tsp binary: `--help`, `lsp` (a language server with a hover and one
// diagnostic), `version`, `check <dir>` and `site serve <dir> --port N`. With STUB_TSP_LOG set,
// each run appends its arguments to that file.
const http = require("node:http");
const { appendFileSync } = require("node:fs");
const [cmd, ...rest] = process.argv.slice(2);
if (process.env.STUB_TSP_LOG) appendFileSync(process.env.STUB_TSP_LOG, process.argv.slice(2).join(" ") + "\n");

if (cmd === "--help") {
    console.log("tsp: the Type-Safe Prototyping language (stub)");
} else if (cmd === "version") {
    console.log("tsp 0.0.1-stub");
} else if (cmd === "check") {
    console.log("basics.tsp:6:5: stub finding");
    console.log("basics.tsp:2:1: unresolved name Thing");
    console.log("basics.tsp:3:1: hole : int");
    console.log("basics.tsp:1:1: stub diagnostic");
    console.log("1 files, 0 syntax errors, 0 unresolved names, 0 ambiguous names");
    process.exit(1);
} else if (cmd === "site" && rest[0] === "serve") {
    const port = Number(rest[rest.indexOf("--port") + 1]);
    // As tsp does: build first (a moment), bind, then print the URL it bound.
    setTimeout(() => {
        const server = http.createServer((_, res) => res.end("<!doctype html><title>stub browser</title><h1>stub code browser</h1>"));
        server.once("error", (e) => (console.error(`listen: ${e.message}`), process.exit(1)));
        server.listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}`));
    }, 300);
} else if (cmd === "lsp") {
    serve();
} else {
    console.error("usage: tsp lsp | version | check <dir> | site serve <dir> --port N");
    process.exit(2);
}

function serve() {
    let buf = Buffer.alloc(0);
    const send = (msg) => {
        const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...msg }));
        process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
        process.stdout.write(body);
    };
    const handle = (msg) => {
        if (msg.method === "initialize") {
            send({ id: msg.id, result: { capabilities: { textDocumentSync: 1, hoverProvider: true } } });
        } else if (msg.method === "textDocument/didOpen") {
            send({
                method: "textDocument/publishDiagnostics",
                params: {
                    uri: msg.params.textDocument.uri,
                    diagnostics: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, severity: 2, source: "stub", message: "stub diagnostic" }],
                },
            });
        } else if (msg.method === "textDocument/hover") {
            send({ id: msg.id, result: { contents: { kind: "markdown", value: "**stub hover**" } } });
        } else if (msg.method === "shutdown") {
            send({ id: msg.id, result: null });
        } else if (msg.method === "exit") {
            process.exit(0);
        } else if (msg.id !== undefined && msg.method) {
            send({ id: msg.id, error: { code: -32601, message: "unknown method" } });
        }
    };
    process.stdin.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        for (;;) {
            const end = buf.indexOf("\r\n\r\n");
            if (end < 0) return;
            const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, end).toString())[1]);
            if (buf.length < end + 4 + len) return;
            handle(JSON.parse(buf.subarray(end + 4, end + 4 + len).toString()));
            buf = buf.subarray(end + 4 + len);
        }
    });
}
