/** The only events that cross between the modules and the page, each typed, in one place for both sides. */
@user /* original: bridge.js and preload.js, TO_PAGE and FROM_PAGE, kept in sync by hand there */
enum KioskEvent {
    enum ToPage {
        PrinterStatus(ready: bool)
        ScannerRead(code: str)
        IdleReset
        ModuleFailed(name: str, error: str)
        UpdateReady(version: str)
    }
    enum FromPage {
        Print(receipt: Receipt)
        Activity
        InstallUpdate
    }
}

/** The bridge: modules hear every event; the page hears ToPage only and may send FromPage only. */
class Bridge {
    emit(e: KioskEvent) {
        this.bus.emit(e);
        if (e is KioskEvent.ToPage) window?.send(e);
    }
    on<E extends KioskEvent>(handler: (e: E) => void): () => void =>
        this.bus.on<E>(handler);
    fromPage(e: KioskEvent.FromPage) { this.bus.emit(e); }
}

let bridge = Bridge();

/** A receipt to print: a title and label-amount lines. */
record Receipt(title: str, lines: list[(str, str)]);
