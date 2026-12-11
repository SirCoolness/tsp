/** A checkout screen as JSX in TSP: steps from an enum, a reducer keyed by action, and components. */
enum Step { Cart, Address, Payment, Done }

/** What the screen holds. */
record CheckoutState(step: Step = .Cart, items: list[CartLine] = [], address: ?Address = None, error: ?str = None);

/** Everything the user can do on the screen. */
enum Action {
    Add(line: CartLine)
    Remove(sku: str)
    SetAddress(address: Address)
    Next
    Back
    Failed(message: str)
}

/** One reducer per action: a new action won't compile until it has one. */
const reduce: {[k in Action]: (state: CheckoutState, data: k.Data) => CheckoutState} = {
    Add: (state, data) => state with { items = [*state.items, data.line] },
    Remove: (state, data) => state with {
        items = state.items |> filter(line => line.sku != data.sku),
    },
    SetAddress: (state, data) => state with { address = Some(data.address), step = .Payment },
    Next: (state, _) => state with { step = Step.from(state.step.value + 1), error = None },
    Back: (state, _) => state with { step = Step.tryFrom(state.step.value - 1) orelse .Cart },
    Failed: (state, data) => state with { error = Some(data.message) },
};

/** The screen: a step bar, then the step's own panel. */
function Checkout() {
    let state, dispatch = useReducer(
        (current, action) => reduce[action](current, action.data),
        CheckoutState(),
    );
    <main className="checkout">
        <StepBar current={state.step} />
        {if (state.error is Some(let m)) {
            <p className="error">{m}</p>
        } else { "" }}
        {switch state.step {
            .Cart => <CartPanel
                items={state.items}
                onNext={() => dispatch(Action.Next)}
            />,
            .Address => <AddressForm
                onSave={a => dispatch(Action.SetAddress(a))}
            />,
            .Payment => <PaymentPanel
                total={total(state.items)}
                onFail={m => dispatch(Action.Failed(m))}
            />,
            .Done => <p>Thank you.</p>,
        }}
    </main>
}
