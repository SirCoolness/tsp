/** The screen: a step bar, the step's panel, and Back and Continue where they apply. */
function Checkout() {
    let state, dispatch = useReducer(
        (current, action) => reduce[action](current, action.data),
        CheckoutState(),
    );
    <main className="checkout">
        <ol className="steps">
            {Step.cases
                |> filter(step => step != .Done)
                |> map(step =>
                    <li className={if (step == state.step) { "current" } else { "" }}>
                        {step.value}
                    </li>
                )}
        </ol>
        {if (state.error is Some(let e)) {
            <p className="error">{e}</p>
        } else { "" }}
        {switch state.step {
            .Cart => <CartStep lines={state.lines} dispatch={dispatch} />,
            .Shipping => <ShippingStep
                address={state.address}
                speed={state.speed}
                dispatch={dispatch}
            />,
            .Payment => <PaymentStep dispatch={dispatch} />,
            .Review => <Review
                state={state}
                onPlace={() => placeOrder(state, dispatch)}
            />,
            .Done => <p>{switch state.outcome {
                Some(Outcome.Queued) => "You're offline. We'll send your order when you're back.",
                Some(Outcome.Placed(let id)) => `Order ${id} placed.`,
                _ => "",
            }}</p>,
        }}
        {if (state.step not in [.Cart, .Done]) {
            <button onClick={() => dispatch(Action.Back)}>Back</button>
        } else { "" }}
        {if (state.step not in [.Review, .Done]) {
            <button onClick={() => dispatch(Action.Next)}>Continue</button>
        } else { "" }}
    </main>
}

/** The totals and the button that places the order. */
function Review(props: ReviewProps) {
    <section>
        <p>Subtotal {money(subtotal(props.state))}</p>
        <p>Shipping {if (shipping(props.state) == 0) {
            "free"
        } else {
            money(shipping(props.state))
        }}</p>
        <p className="total">Total {money(total(props.state))}</p>
        <button disabled={props.state.submitting} onClick={props.onPlace}>
            {if (props.state.submitting) { "Placing…" } else { "Place order" }}
        </button>
    </section>
}

record ReviewProps(state: CheckoutState, onPlace: () => void);

/** Submits, then reports how it ended. */
async function placeOrder(state: CheckoutState, dispatch: (a: Action) => void) {
    dispatch(Action.Submit);
    dispatch(Action.Finished(await submitOrder(state)));
}
