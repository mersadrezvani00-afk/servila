import assert from "node:assert/strict";
import test from "node:test";
import { formatReceiptLine, formatReceiptTotals, summarizeOrderReceipt, type ReceiptPayment } from "./order-payment-summary";

const createdAt = "2026-11-21T16:55:00.000Z";
const cash: ReceiptPayment = { id: "cash", provider: "CASH", status: "SUCCEEDED", amountInCents: 100_000, currency: "TOMAN", createdAt };
const card: ReceiptPayment = { id: "card", provider: "CARD", status: "SUCCEEDED", amountInCents: 200_000, currency: "TOMAN", createdAt, paidAt: "2026-11-21T17:00:00.000Z" };
const invoice = { currency: "TOMAN", totalInCents: 300_000, status: "NEW" };

test("cash and card installments settle the original balance and failed attempts contribute no money", () => {
  const attempts = ["FAILED", "CANCELED", "EXPIRED", "PENDING"].map(status => ({ ...cash, id: status, status, amountInCents: 999_999 }));
  const partial = summarizeOrderReceipt({ ...invoice, payments: [cash, ...attempts] });
  assert.equal(partial.remaining, 200_000);
  assert.deepEqual(partial.totals, [{ currency: "TOMAN", received: 100_000, refunded: 0, net: 100_000 }]);
  assert.equal(partial.lines.length, 1);

  const settled = summarizeOrderReceipt({ ...invoice, payments: [card, cash, ...attempts] });
  assert.deepEqual(settled.lines.map(({ payment }) => payment.id), [cash.id, card.id]);
  assert.equal(settled.remaining, 0);
  assert.deepEqual(settled.totals, [{ currency: "TOMAN", received: 300_000, refunded: 0, net: 300_000 }]);
  assert.equal(formatReceiptLine(settled.lines[1], "fa-IR", "Asia/Tehran")[0].label, "دریافت · کارتخوان");
});

test("a recorded refund preserves gross receipts and uses the recorded method and amount exactly once", () => {
  const refunded = { ...cash, status: "REFUNDED", posRefund: { amountInCents: 100_000, currency: "TOMAN", provider: "CASH", refundMethod: "BANK_TRANSFER" as const, createdAt } };
  const receipt = summarizeOrderReceipt({ ...invoice, payments: [refunded, card] });
  assert.deepEqual(receipt.totals, [{ currency: "TOMAN", received: 300_000, refunded: 100_000, net: 200_000 }]);
  assert.equal(receipt.remaining, 100_000);
  assert.deepEqual(formatReceiptLine(receipt.lines[0], "fa-IR", "UTC").map(row => row.label), ["دریافت · نقدی", "برگشت · انتقال بانکی"]);
  assert.equal(summarizeOrderReceipt({ ...invoice, status: "CANCELLED", payments: [refunded, card] }).remaining, 0);
});

test("old refund statuses remain visible without inventing a missing method or date", () => {
  const historical = { ...cash, status: "REFUNDED" };
  const receipt = summarizeOrderReceipt({ ...invoice, payments: [historical, card] });
  assert.deepEqual(receipt.totals, [{ currency: "TOMAN", received: 300_000, refunded: 100_000, net: 200_000 }]);
  assert.equal(receipt.lines[0].refund?.occurredAt, null);
  assert.equal(formatReceiptLine(receipt.lines[0], "fa-IR", "UTC")[1].label, "برگشت · روش ثبت نشده");

  const zero = summarizeOrderReceipt({ ...invoice, totalInCents: 0, payments: [{ ...cash, provider: "MANUAL", amountInCents: 0 }] });
  assert.equal(zero.remaining, 0);
  assert.equal(zero.totals[0].received, 0);
  assert.equal(formatReceiptLine(zero.lines[0], "fa-IR", "UTC")[0].label, "تسویه بدون دریافت وجه");
});

test("conflicting currencies retain separate totals and suppress an unverified balance", () => {
  const mixed = summarizeOrderReceipt({ ...invoice, payments: [cash, { ...card, currency: "IRR" }] });
  assert.deepEqual(mixed.totals, [
    { currency: "TOMAN", received: 100_000, refunded: 0, net: 100_000 },
    { currency: "IRR", received: 200_000, refunded: 0, net: 200_000 },
  ]);
  assert.equal(mixed.remaining, null);
  assert.equal(formatReceiptTotals(mixed, "fa-IR").at(-1)?.value, "واحد پول نیازمند بررسی");
  assert.equal(summarizeOrderReceipt({ ...invoice, currency: null, payments: [cash] }).remaining, null);
  assert.equal(summarizeOrderReceipt({ ...invoice, payments: [cash, { ...card, currency: "USD", status: "FAILED" }] }).remaining, 200_000);
  const mismatchedRefund = summarizeOrderReceipt({ ...invoice, payments: [{ ...cash, status: "REFUNDED", posRefund: {
    amountInCents: 100_000, currency: "IRR", provider: "CASH", refundMethod: "CASH", createdAt,
  } }] });
  assert.equal(mismatchedRefund.remaining, null);
  assert.deepEqual(mismatchedRefund.totals, [
    { currency: "TOMAN", received: 100_000, refunded: 0, net: 100_000 },
    { currency: "IRR", received: 0, refunded: 100_000, net: -100_000 },
  ]);
});
