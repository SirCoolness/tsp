/** Report exporters as a registry: each format registers itself, and the config picks one by name. */
abstract class Exporter {
    abstract write(rows: list[Row]): bytes;
    abstract contentType(): str;
}

/** One row of a report: column name to value. */
type Row = dict[str, json];

/** Comma-separated, a header row first. */
@register("csv")
class CsvExporter extends Exporter {
    write(rows: list[Row]): bytes { ??? }
    contentType(): str => "text/csv";
}

/** One JSON array. */
@register("json")
class JsonExporter extends Exporter {
    write(rows: list[Row]): bytes => json.dumps(rows).encode();
    contentType(): str => "application/json";
}

/** A spreadsheet, with a sheet name. */
@register("xlsx")
class XlsxExporter extends Exporter {
    sheet: str = "Report";
    write(rows: list[Row]): bytes { ??? }
    contentType(): str => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
}

/** How an exporter is written, and the one the tests use. */
@sample @register("fake")
class FakeExporter extends Exporter {
    write(rows: list[Row]): bytes => `${len(rows)} rows`.encode();
    contentType(): str => "text/plain";
}

const exporters = registry<Exporter>;

/** The exporter a config names; an unknown name is an error, not a crash. */
function exporterFor(format: str): !Exporter {
    let entry = exporters.get(format) orelse return Err(`no exporter "${format}": ${exporters.keys}`);
    entry.T()
}

/** A spreadsheet export with its sheet named: the key is written here, so the type is XlsxExporter. */
function sheetExport(name: str): XlsxExporter {
    let x = exporters["xlsx"].T();
    x.sheet = name;
    x
}

/** Loads typed rows from lines: `T` is a value here, so its own `parse` runs. */
function load<T extends Parsable>(lines: list[str]): !list[T] {
    log(`loading ${len(lines)} ${reflect<T>().name} rows`);
    lines |> map(T.parse)
}

/** A type that can be read from one line of text. */
interface Parsable {
    static parse(s: str): !Self;
}
