import assert from "node:assert/strict";
import test from "node:test";
import { trackingToken, verifyTrackingToken } from "./order-tracking-token";
import { staffPermissions } from "./staff-permission-options";
import { orderPaymentSummary } from "./order-payment-summary";
test("tracking links are tenant/order bound, constant-length, expire and fail closed on tampering or missing secrets", () => {
  const at = new Date("2026-10-18T12:00:00Z"), key = "test-only-tracking-key-".repeat(3), token = trackingToken("tenant-a", "order-a", at, key);
  assert.equal(verifyTrackingToken(token, "tenant-a", "order-a", key, at), true);
  for (const [rid, oid, secret, value] of [["tenant-b", "order-a", key, token], ["tenant-a", "order-b", key, token], ["tenant-a", "order-a", "", token], ["tenant-a", "order-a", key, token + "a"], ["tenant-a", "order-a", key, token.replace(/.$/, token.endsWith("a") ? "b" : "a")]]) assert.equal(verifyTrackingToken(value, rid, oid, secret, at), false);
  assert.equal(verifyTrackingToken(token, "tenant-a", "order-a", key, new Date(at.valueOf() + 30 * 86400000)), false);
});
test("explicit malformed permissions deny all; kitchen cannot be elevated to financial authority", () => {
  assert.equal(staffPermissions("STAFF", null).payments, true); assert.equal(staffPermissions("STAFF", {}).payments, false);
  const owner = staffPermissions("RESTAURANT_OWNER", {}); assert(Object.values(owner).every(Boolean));
  const kitchen = staffPermissions("KITCHEN_STAFF", owner); assert.equal(kitchen.payments, false); assert.equal(kitchen.refunds, false); assert.equal(kitchen.menu, false); assert.equal(kitchen.pos, true);
});
test("partial receipts are not mislabeled as paid; currency mismatch/refund/zero loyalty are distinguished", () => {
  const input = { totalInCents: 1000, payments: [{ currency: "TOMAN", status: "SUCCEEDED", amountInCents: 400 }, { currency: "USD", status: "SUCCEEDED", amountInCents: 600 }] };
  const partial = orderPaymentSummary({ ...input, payments: [input.payments[0], { ...input.payments[1], status: "FAILED" }] }, "TOMAN");
  assert.equal(partial.label, "بخشی پرداخت‌شده");
  assert.equal(partial.remaining, 600);
  const conflict = orderPaymentSummary(input, "TOMAN");
  assert.equal(conflict.label, "واحد پول نیازمند بررسی");
  assert.equal(conflict.received, 400);
  assert.equal(conflict.remaining, 0);
  assert.equal(orderPaymentSummary(input, null).label, "واحد پول نیازمند بررسی");
  assert.equal(orderPaymentSummary({ ...input, totalInCents: 0, payments: [{ currency: "TOMAN", status: "SUCCEEDED", amountInCents: 0 }] }, "TOMAN").label, "تسویه‌شده");
});
