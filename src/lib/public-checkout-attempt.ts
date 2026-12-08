import { z } from "zod";

import { modifierCartLineSchema } from "@/lib/menu-modifiers";

const checkoutContextSchema = z.object({
  idempotencyKey: z.guid(),
  tableCode: z.string(),
  tableSessionId: z.string(),
  fulfillmentType: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]),
  takeawaySlotId: z.string().cuid().optional(),
});

const pendingCheckoutMarkerSchema = checkoutContextSchema.extend({
  status: z.literal("pending"),
  cartStorageKey: z.string().startsWith("menu-cart:"),
  paymentMethod: z.enum(["CASH", "ONLINE", "WALLET"]),
  cart: z.array(modifierCartLineSchema.extend({
    key: z.string(),
    name: z.string(),
    priceInCents: z.number().int().nonnegative(),
    summary: z.string(),
  }).omit({ expectedUnitPriceInCents: true })).min(1).max(50),
});

const checkoutFieldsSchema = z.object({
  customerName: z.string(),
  customerPhone: z.string(),
  customerRewardId: z.string(),
  note: z.string(),
  deliveryAddress: z.string(),
  deliveryZoneId: z.string(),
  deliveryPostalCode: z.string(),
  deliveryPoint: z.string().max(150).optional(),
});

const checkoutRecordSchema = z.discriminatedUnion("status", [
  pendingCheckoutMarkerSchema.extend({ fields: checkoutFieldsSchema.nullable() }),
  checkoutContextSchema.extend({ status: z.literal("confirmed") }),
]);

export type CheckoutFields = z.infer<typeof checkoutFieldsSchema>;
export type CheckoutRecord = z.infer<typeof checkoutRecordSchema>;
export type PendingCheckout = Extract<CheckoutRecord, { status: "pending" }>;
export type CheckoutContext = z.infer<typeof checkoutContextSchema>;

export function newPublicCheckoutKey() {
  const crypto = window.crypto;
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function publicCheckoutGuestId(restaurantId: string) {
  const key = `menu-checkout-guest:${restaurantId}`;
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[name];
      const saved = checkoutContextSchema.shape.idempotencyKey.safeParse(storage.getItem(key));
      if (saved.success) return saved.data;
      const guestId = newPublicCheckoutKey();
      storage.setItem(key, guestId);
      return guestId;
    } catch {
      // The server retains its network fallback when browser storage is unavailable.
    }
  }
}

function readCheckoutCache(storage: "localStorage" | "sessionStorage", key: string): unknown {
  try {
    const saved = window[storage].getItem(key);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export function readPublicCheckout(storageKey: string): CheckoutRecord | null {
  const session = checkoutRecordSchema.safeParse(readCheckoutCache("sessionStorage", storageKey));
  if (session.success && session.data.status === "pending") return session.data;
  const marker = pendingCheckoutMarkerSchema.safeParse(readCheckoutCache("localStorage", storageKey));
  if (marker.success) return { ...marker.data, fields: null };
  return session.success ? session.data : null;
}

export function storePublicCheckout(
  storageKey: string,
  checkout: CheckoutRecord | null,
  idempotencyKey: string,
) {
  let saved = false;
  try {
    if (checkout?.status === "pending") {
      const marker = pendingCheckoutMarkerSchema.safeParse(checkout);
      if (marker.success) {
        window.localStorage.setItem(storageKey, JSON.stringify(marker.data));
        saved = true;
      }
    } else {
      const marker = pendingCheckoutMarkerSchema.safeParse(readCheckoutCache("localStorage", storageKey));
      if (marker.success && marker.data.idempotencyKey === idempotencyKey) window.localStorage.removeItem(storageKey);
    }
  } catch {
    // A reload in the same tab may still recover its attempt via session storage.
  }
  try {
    if (checkout) {
      window.sessionStorage.setItem(storageKey, JSON.stringify(checkout));
      saved = true;
    } else {
      window.sessionStorage.removeItem(storageKey);
    }
  } catch {
    // The open page can still retry with its in-memory attempt.
  }
  return saved;
}

export function publicCheckoutForm(checkout: PendingCheckout, restaurantSlug: string, fields: CheckoutFields) {
  const form = new FormData();
  form.set("restaurantSlug", restaurantSlug);
  form.set("idempotencyKey", checkout.idempotencyKey);
  form.set("tableCode", checkout.tableCode);
  form.set("tableSessionId", checkout.tableSessionId);
  form.set("fulfillmentType", checkout.fulfillmentType);
  if (checkout.takeawaySlotId) form.set("takeawaySlotId", checkout.takeawaySlotId);
  form.set("paymentMethod", checkout.paymentMethod);
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) form.set(name, value);
  form.set("cart", JSON.stringify(checkout.cart.map(line => ({
    id: line.id,
    quantity: line.quantity,
    selections: line.selections,
    expectedUnitPriceInCents: line.priceInCents,
  }))));
  return form;
}

export function clearSubmittedCart(checkout: PendingCheckout) {
  try {
    const stored = window.localStorage.getItem(checkout.cartStorageKey);
    const cart = stored ? JSON.parse(stored) : null;
    if (Array.isArray(cart) && cart.length === checkout.cart.length && checkout.cart.every((line, index) =>
      cart[index]?.key === line.key && cart[index]?.quantity === line.quantity &&
      cart[index]?.priceInCents === line.priceInCents,
    )) {
      window.localStorage.removeItem(checkout.cartStorageKey);
    }
  } catch {
    // The completed attempt still clears the cart in this view.
  }
}
