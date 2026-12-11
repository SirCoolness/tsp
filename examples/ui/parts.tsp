/** The steps across the top, the current one lit. */
function StepBar(props: StepBarProps) {
    <ol className="steps">
        {Step.cases |> map(step =>
            <li className={if (step == props.current) { "on" } else { "" }}>
                {step.name}
            </li>
        )}
    </ol>
}

/** The cart's lines and the button to go on. */
function CartPanel(props: CartPanelProps) {
    <section>
        {props.items |> map(line =>
            <Row label={line.name} value={money(line.price * line.qty)} />
        )}
        <Row label="Total" value={money(total(props.items))} />
        <button disabled={!props.items} onClick={props.onNext}>Continue</button>
    </section>
}

/** A label and a value on one line. */
function Row(props: RowProps) {
    <div className="row"><span>{props.label}</span><b>{props.value}</b></div>
}

/** A line of the cart. */
record CartLine(sku: str, name: str, qty: u16, price: decimal(10, 2));

/** Where it ships. */
record Address(line1: str, city: str, postcode: str, country: str);

/** The cart's total. */
function total(items: list[CartLine]): decimal =>
    items |> map(line => line.price * line.qty) |> sum;

/** The address step's form. */
function AddressForm(props: AddressFormProps) { ??? }

/** The payment step: the card form and its errors. */
function PaymentPanel(props: PaymentPanelProps) { ??? }

/* Each component's props are a record: JSX attributes fill its fields. */
record StepBarProps(current: Step);
record CartPanelProps(items: list[CartLine], onNext: () => void);
record RowProps(label: str, value: str);
record AddressFormProps(onSave: (a: Address) => void);
record PaymentPanelProps(total: decimal, onFail: (m: str) => void);
