import { CheckoutAction, CheckoutState, STEP_ORDER, StepId } from "./types";

const SHIPPING_CENTS = { standard: 499, express: 1299 } as const;
const FREE_SHIPPING_OVER_CENTS = 5000;

export function subtotalCents(state: CheckoutState): number {
  return state.lines.reduce((sum, l) => sum + l.qty * l.unitPriceCents, 0);
}

export function shippingCents(state: CheckoutState): number {
  if (state.speed === "standard" && subtotalCents(state) >= FREE_SHIPPING_OVER_CENTS) return 0;
  return SHIPPING_CENTS[state.speed];
}

export function totalCents(state: CheckoutState): number {
  return subtotalCents(state) + shippingCents(state);
}

function canLeave(state: CheckoutState, step: StepId): string | null {
  switch (step) {
    case "cart":
      return state.lines.length === 0 ? "Your cart is empty." : null;
    case "shipping":
      return state.address === null ? "Add a shipping address." : null;
    case "payment":
      return state.payment === null ? "Add a payment method." : null;
    default:
      return null;
  }
}

function move(state: CheckoutState, by: 1 | -1): CheckoutState {
  const i = STEP_ORDER.indexOf(state.step);
  const next = STEP_ORDER[Math.min(Math.max(i + by, 0), STEP_ORDER.length - 1)];
  return { ...state, step: next, error: null };
}

export function checkoutReducer(state: CheckoutState, action: CheckoutAction): CheckoutState {
  switch (action.type) {
    case "line/add": {
      const existing = state.lines.find((l) => l.sku === action.line.sku);
      if (existing) {
        return {
          ...state,
          lines: state.lines.map((l) => (l.sku === action.line.sku ? { ...l, qty: l.qty + action.line.qty } : l)),
        };
      }
      return { ...state, lines: [...state.lines, action.line] };
    }
    case "line/setQty":
      return {
        ...state,
        lines: state.lines
          .map((l) => (l.sku === action.sku ? { ...l, qty: action.qty } : l))
          .filter((l) => l.qty > 0),
      };
    case "line/remove":
      return { ...state, lines: state.lines.filter((l) => l.sku !== action.sku) };
    case "address/set":
      return { ...state, address: action.address };
    case "speed/set":
      return { ...state, speed: action.speed };
    case "payment/set":
      return { ...state, payment: action.payment };
    case "step/next": {
      const problem = canLeave(state, state.step);
      if (problem) return { ...state, error: problem };
      return move(state, 1);
    }
    case "step/back":
      return move(state, -1);
    case "submit/start":
      return { ...state, submitting: true, error: null };
    case "submit/success":
      return { ...state, submitting: false, orderId: action.orderId, step: "done" };
    case "submit/queued":
      return { ...state, submitting: false, queuedOffline: true, step: "done" };
    case "submit/failure":
      return { ...state, submitting: false, error: action.error };
    default: {
      const never: never = action;
      return never;
    }
  }
}
