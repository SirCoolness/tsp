export type Severity = "error" | "warning" | "info";

/** One finding of `tsp check`: `path:line:col: message`, line and column from 1. */
export interface Finding {
    file: string;
    line: number;
    column: number;
    severity: Severity;
    message: string;
}

const LINE = /^(.+?):(\d+):(\d+): (?:(error|warning|info|information|hint): )?(.*)$/;

/**
 * A finding's severity when the line doesn't carry one: `tsp check` 0.0.1 prints the language
 * server's diagnostics without it. Holes are notes, unresolved and ambiguous names and type
 * comparisons warnings (as the server publishes them), and the rest, syntax errors first, errors.
 */
function severityOf(message: string): Severity {
    if (/^hole\b/.test(message)) return "info";
    if (/^(unresolved|ambiguous) name /.test(message) || / can never equal it: /.test(message)) return "warning";
    return "error";
}

/** The findings in `tsp check`'s output. Its last line, the count, matches no finding and is skipped. */
export function parseCheck(output: string): Finding[] {
    const findings: Finding[] = [];
    for (const line of output.split(/\r?\n/)) {
        const m = LINE.exec(line);
        if (!m) continue;
        const given = m[4] === "information" || m[4] === "hint" ? "info" : (m[4] as Severity | undefined);
        findings.push({ file: m[1], line: Number(m[2]), column: Number(m[3]), severity: given ?? severityOf(m[5]), message: m[5] });
    }
    return findings;
}
