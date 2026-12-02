import assert from "node:assert/strict";
import test from "node:test";
import { customerPaymentErrorMessage, customerPaymentMessages, customerPaymentStatusMessage, displayCustomerPaymentMessage } from "./customer-messages";

test("guest gateway wording distinguishes mismatches, expiry, in-person payments and review", () => {
  assert.match(customerPaymentErrorMessage("ORDER_PAYMENT_UNAVAILABLE"), /پیگیری سفارش/);
  assert.match(customerPaymentErrorMessage("ORDER_PAYMENT_EXPIRED"), /به منو برگردید/);
  assert.match(customerPaymentErrorMessage("ORDER_PAYMENT_METHOD_CASH"), /صندوق مراجعه/);
  assert.match(customerPaymentErrorMessage("PAYMENT_CURRENCY_UNSUPPORTED"), /واحد پول/);
  assert.match(customerPaymentStatusMessage("PENDING"), /بررسی دوباره پرداخت/);
  assert.match(customerPaymentStatusMessage("REFUNDED"), /وجه برگشت/);
});

test("guest messages fall back to Persian when a previous server or an unknown response omits them", () => {
  assert.equal(displayCustomerPaymentMessage(undefined, customerPaymentMessages.startFailed), customerPaymentMessages.startFailed);
  assert.equal(displayCustomerPaymentMessage("Provider error 302", customerPaymentMessages.verifyFailed), customerPaymentMessages.verifyFailed);
  assert.equal(displayCustomerPaymentMessage("به منو برگردید.", "fallback"), "به منو برگردید.");
  assert.equal(customerPaymentErrorMessage("__proto__"), customerPaymentMessages.startFailed);
});
