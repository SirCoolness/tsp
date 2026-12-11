import { openDB } from "idb";
import { CheckoutState } from "./types";
import { totalCents } from "./reducer";

interface OrderRequest {
  lines: { sku: string; qty: number }[];
  address: CheckoutState["address"];
  speed: CheckoutState["speed"];
  paymentToken: string;
  expectedTotalCents: number;
  idempotencyKey: string;
}

const dbPromise = openDB("checkout", 1, {
  upgrade(db) {
    db.createObjectStore("outbox", { keyPath: "idempotencyKey" });
  },
});

export type SubmitResult = { kind: "placed"; orderId: string } | { kind: "queued" } | { kind: "failed"; error: string };

export async function submitOrder(state: CheckoutState): Promise<SubmitResult> {
  if (!state.address || !state.payment) {
    return { kind: "failed", error: "Missing address or payment." };
  }
  const request: OrderRequest = {
    lines: state.lines.map((l) => ({ sku: l.sku, qty: l.qty })),
    address: state.address,
    speed: state.speed,
    paymentToken: state.payment.token,
    expectedTotalCents: totalCents(state),
    idempotencyKey: crypto.randomUUID(),
  };

  if (!navigator.onLine) {
    await (await dbPromise).put("outbox", request);
    const reg = await navigator.serviceWorker.ready;
    await (reg as any).sync?.register("send-orders");
    return { kind: "queued" };
  }

  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": request.idempotencyKey },
      body: JSON.stringify(request),
    });
    if (res.status === 409) return { kind: "failed", error: "Prices changed. Please review your cart." };
    if (!res.ok) return { kind: "failed", error: `The order failed (${res.status}).` };
    const body = await res.json();
    return { kind: "placed", orderId: body.id };
  } catch (e) {
    await (await dbPromise).put("outbox", request);
    return { kind: "queued" };
  }
}
