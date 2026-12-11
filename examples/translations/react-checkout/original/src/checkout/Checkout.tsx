import React, { useReducer } from "react";
import { checkoutReducer, shippingCents, subtotalCents, totalCents } from "./reducer";
import { submitOrder } from "./submit";
import { initialState, STEP_ORDER, STEP_TITLES } from "./types";
import { CartStep } from "./steps/CartStep";
import { ShippingStep } from "./steps/ShippingStep";
import { PaymentStep } from "./steps/PaymentStep";

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function Checkout() {
  const [state, dispatch] = useReducer(checkoutReducer, initialState);

  async function placeOrder() {
    dispatch({ type: "submit/start" });
    const result = await submitOrder(state);
    switch (result.kind) {
      case "placed":
        dispatch({ type: "submit/success", orderId: result.orderId });
        break;
      case "queued":
        dispatch({ type: "submit/queued" });
        break;
      case "failed":
        dispatch({ type: "submit/failure", error: result.error });
        break;
    }
  }

  return (
    <main className="checkout">
      <ol className="steps">
        {STEP_ORDER.filter((s) => s !== "done").map((s) => (
          <li key={s} className={s === state.step ? "current" : ""}>
            {STEP_TITLES[s]}
          </li>
        ))}
      </ol>
      {state.error && <p className="error">{state.error}</p>}
      {state.step === "cart" && <CartStep lines={state.lines} dispatch={dispatch} />}
      {state.step === "shipping" && (
        <ShippingStep address={state.address} speed={state.speed} dispatch={dispatch} />
      )}
      {state.step === "payment" && <PaymentStep dispatch={dispatch} />}
      {state.step === "review" && (
        <section>
          <p>Subtotal {money(subtotalCents(state))}</p>
          <p>Shipping {shippingCents(state) === 0 ? "free" : money(shippingCents(state))}</p>
          <p className="total">Total {money(totalCents(state))}</p>
          <button disabled={state.submitting} onClick={placeOrder}>
            {state.submitting ? "Placing…" : "Place order"}
          </button>
        </section>
      )}
      {state.step === "done" && (
        <p>{state.queuedOffline ? "You're offline. We'll send your order when you're back." : `Order ${state.orderId} placed.`}</p>
      )}
      {state.step !== "cart" && state.step !== "done" && (
        <button onClick={() => dispatch({ type: "step/back" })}>Back</button>
      )}
      {state.step !== "review" && state.step !== "done" && (
        <button onClick={() => dispatch({ type: "step/next" })}>Continue</button>
      )}
    </main>
  );
}
