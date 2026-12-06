import assert from "node:assert/strict";
import test from "node:test";

import { adminPaymentFormSchema } from "./admin/schemas";
import { paymentGatewayCallbackUrl, paymentResultAccessToken, verifyPaymentResultAccess, verifyPaymentReturn } from "./payments/payment-links";
import { clientIpFromHeaders } from "./rate-limit";
import { staffPermissions } from "./staff-permission-options";
import { credentialStamp } from "./staff-app/tokens";

test("payment result and return links expire and remain limited to their purpose and payment", () => {
  const old = process.env.PAYMENT_LINK_SECRET;
  process.env.PAYMENT_LINK_SECRET = "payment-links-test-fixture-only-key";
  try {
    const now = new Date("2026-12-06T12:00:00Z");
    const result = paymentResultAccessToken("payment-a", now);
    const callback = new URL(paymentGatewayCallbackUrl("https://example.test/api/payments/webhook", "payment-a", now));
    const proof = callback.searchParams.get("returnProof");
    assert.equal(callback.pathname, "/api/payments/webhook");
    assert.equal(verifyPaymentResultAccess("payment-a", result, now), true);
    assert.equal(verifyPaymentResultAccess("payment-b", result, now), false);
    assert.equal(verifyPaymentResultAccess("payment-a", proof, now), false);
    assert.equal(verifyPaymentReturn("payment-a", result, now), null);
    assert.equal(verifyPaymentReturn("payment-b", proof, now), null);
    assert.equal(verifyPaymentResultAccess("payment-a", result, new Date(now.valueOf() + 30 * 60_000)), false);
    assert.ok(verifyPaymentReturn("payment-a", proof, now));
    assert.equal(verifyPaymentReturn("payment-a", proof, new Date(now.valueOf() + 60 * 60_000)), null);
  } finally {
    if (old === undefined) delete process.env.PAYMENT_LINK_SECRET;
    else process.env.PAYMENT_LINK_SECRET = old;
  }
});

test("the client IP is accepted only with the trusted proxy proof", () => {
  const old = process.env.TRUSTED_PROXY_SECRET;
  const proof = "proxy-proof-unit-test-only-8ab632943";
  process.env.TRUSTED_PROXY_SECRET = proof;
  try {
    const request = new Headers({ "x-forwarded-for": "192.0.2.10", "x-servila-client-ip": "192.0.2.11" });
    assert.equal(clientIpFromHeaders(request), "unknown");
    request.set("x-servila-proxy-proof", proof);
    assert.equal(clientIpFromHeaders(request), "192.0.2.11");
    request.set("x-servila-client-ip", "192.0.2.11, 192.0.2.12");
    assert.equal(clientIpFromHeaders(request), "unknown");
  } finally {
    if (old === undefined) delete process.env.TRUSTED_PROXY_SECRET;
    else process.env.TRUSTED_PROXY_SECRET = old;
  }
});

test("legacy staff permissions do not grant customer contact export and kitchen staff cannot opt in", () => {
  const { exportCustomerContact, ...legacy } = staffPermissions("STAFF", null);
  assert.equal(exportCustomerContact, false);
  assert.equal(legacy.exports, false);
  assert.equal(staffPermissions("STAFF", { ...legacy, exports: true }).exports, true);
  assert.equal(staffPermissions("STAFF", legacy).exportCustomerContact, false);
  assert.equal(staffPermissions("STAFF", { ...legacy, exportCustomerContact: true }).exportCustomerContact, true);
  assert.equal(staffPermissions("KITCHEN_STAFF", { ...legacy, exportCustomerContact: true }).exportCustomerContact, false);
});

test("changing the session version invalidates old staff-app credentials", () => {
  assert.equal(credentialStamp("fixture-hash"), credentialStamp("fixture-hash", 0));
  assert.notEqual(credentialStamp("fixture-hash", 0), credentialStamp("fixture-hash", 1));
});

test("manually recording a payment always requires a restaurant", () => {
  const payment = { currency: "TOMAN", status: "SUCCEEDED", provider: "CASH", amountInCents: 80_000 };
  assert.equal(adminPaymentFormSchema.safeParse(payment).success, false);
  assert.equal(adminPaymentFormSchema.safeParse({ ...payment, restaurantId: " " }).success, false);
  assert.equal(adminPaymentFormSchema.parse({ ...payment, restaurantId: " restaurant-id " }).restaurantId, "restaurant-id");
});
