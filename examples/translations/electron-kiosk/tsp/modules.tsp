/** The modules, one per piece of hardware or chore. In the real layout each is a file in modules/. */

/** The receipt printer on USB: 24 columns of label, 8 of amount. */
@register("printer")
class Printer implements KioskModule {
    device: ?UsbPrinter = None;
    start(b: Bridge, cfg: ModuleConfig): !void {
        let d = try UsbPrinter.open(
            cfg.settings["vendorId"],
            cfg.settings["productId"],
        );
        this.device = Some(d);
        b.emit(.ToPage.PrinterStatus(true));
        b.on<KioskEvent.FromPage.Print>(event => d.print(
            event.receipt.title,
            event.receipt.lines |> map(receiptLine),
        ));
    }
    stop(): !void { this.device?.close(); }
}

/** One receipt line: the label padded to 24 columns, the amount right-aligned in 8. */
function receiptLine(label: str, amount: str): str => `${label.ljust(24)}${amount.rjust(8)}`;

/** The barcode scanner on serial: one code per carriage return. */
@register("scanner")
class Scanner implements KioskModule {
    start(b: Bridge, cfg: ModuleConfig): !void {
        Serial.open(cfg.settings.get("path") orelse "/dev/ttyACM0", baud = 9600)
            |> splitOn("\r")
            |> map(line => b.emit(.ToPage.ScannerRead(line.strip())));
    }
    stop(): !void {}
}

/** Back to the start screen after the idle time with no touch and no scan. */
@register("idle", after = ["scanner"])
@order(10)
class Idle implements KioskModule {
    timer: ?Timer = None;
    start(b: Bridge, cfg: ModuleConfig): !void {
        let arm = () => {
            this.timer?.cancel();
            this.timer = Some(after(
                config.idle,
                () => b.emit(.ToPage.IdleReset),
            ));
        };
        b.on<KioskEvent.FromPage.Activity>(_ => arm());
        b.on<KioskEvent.ToPage.ScannerRead>(_ => arm());
        arm();
    }
    stop(): !void { this.timer?.cancel(); }
}

/** Checks every 6 hours; installs only when the page asks, which it does on its idle screen, never mid-sale. */
@user /* original: modules/updates.js, the comment on install */
@register("updates", after = ["idle"])
@order(100)
class Updates implements KioskModule {
    start(b: Bridge, cfg: ModuleConfig): !void {
        Updater.onDownloaded(version => b.emit(.ToPage.UpdateReady(version)));
        b.on<KioskEvent.FromPage.InstallUpdate>(_ => Updater.quitAndInstall());
        every(duration.hours(6), Updater.check);
    }
    stop(): !void {}
}
