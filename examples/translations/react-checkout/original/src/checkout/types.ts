export type StepId = "cart" | "shipping" | "payment" | "review" | "done";

export const STEP_ORDER: StepId[] = ["cart", "shipping", "payment", "review", "done"];

export const STEP_TITLES: Record<StepId, string> = {
  cart: "Your cart",
  shipping: "Shipping",
  payment: "Payment",
  review: "Review",
  done: "Thank you",
};

export interface CartLine {
  sku: string;
  name: string;
  qty: number;
  unitPriceCents: number;
}

export interface ShippingAddress {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  postcode: string;
  country: string;
}

export type ShippingSpeed = "standard" | "express";

export interface PaymentDetails {
  kind: "card" | "paypal";
  token: string;
  last4?: string;
}

export interface CheckoutState {
  step: StepId;
  lines: CartLine[];
  address: ShippingAddress | null;
  speed: ShippingSpeed;
  payment: PaymentDetails | null;
  submitting: boolean;
  error: string | null;
  orderId: string | null;
  queuedOffline: boolean;
}

export const initialState: CheckoutState = {
  step: "cart",
  lines: [],
  address: null,
  speed: "standard",
  payment: null,
  submitting: false,
  error: null,
  orderId: null,
  queuedOffline: false,
};

export type CheckoutAction =
  | { type: "line/add"; line: CartLine }
  | { type: "line/setQty"; sku: string; qty: number }
  | { type: "line/remove"; sku: string }
  | { type: "address/set"; address: ShippingAddress }
  | { type: "speed/set"; speed: ShippingSpeed }
  | { type: "payment/set"; payment: PaymentDetails }
  | { type: "step/next" }
  | { type: "step/back" }
  | { type: "submit/start" }
  | { type: "submit/success"; orderId: string }
  | { type: "submit/queued" }
  | { type: "submit/failure"; error: string };
