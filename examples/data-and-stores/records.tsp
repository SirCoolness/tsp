/** Records: immutable values, defaults, deep merge of layered settings, lazy fields and versions. */

/** How a client retries a call. */
record RetryPolicy(tries: u8 = 3, wait: duration = duration.seconds(2), backoff: float = 2.0);

/** The service's settings: defaults here, then a file, then the environment. */
record Settings {
    region: Region;
    retry: RetryPolicy = RetryPolicy();
    labels: dict[str, str] = {};
}

/** Where the service runs. */
enum Region { US, EU, APAC }

/** Defaults, then the file, then the environment: later layers win, field by field. */
function loadSettings(): !Settings {
    let defaults = Settings(region = .US);
    let file = try patch<Settings>.parse(read("settings.json"));
    let env = try patch<Settings>.parse(envSettings());
    merge(defaults, file, env)
}

/** A user's preferences, version 2: version 1 stored a dark-mode flag. */
@version(2)
record Prefs {
    theme: Theme;
    locale: str = "en";

    @version(1) record V1(darkMode: bool);
    static migrate(old: V1): Prefs =>
        Prefs(theme = if (old.darkMode) { .Dark } else { .Light });
}

/** The two themes. */
enum Theme { Light, Dark }

/** A cart and its total, worked out on first read. */
record Cart {
    items: list[CartItem];
    lazy total: decimal => this.items
        |> map(item => item.price * item.qty)
        |> sum;
}

/** One line of a cart. */
record CartItem(sku: str, qty: u16, price: decimal(10, 2));

/** A cart with one more of an item: a copy, the old one unchanged. */
function addOne(cart: Cart, sku: str): Cart {
    let items: list[CartItem] = cart.items |> map(item =>
        if (item.sku == sku) { item with { qty = item.qty + 1 } } else { item }
    );
    cart with { items = items }
}

/** The settings the environment sets, as JSON: `APP_REGION` and friends. */
function envSettings(): str { ??? }
