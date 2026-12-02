import assert from "node:assert/strict";
import test from "node:test";

import { loyaltyPointsUnit, loyaltyTier, normalizeCustomerPhone } from "./loyalty";

test("normalizes Iranian mobile formats to one customer key", () => {
  assert.equal(normalizeCustomerPhone("09123456789"), "09123456789");
  assert.equal(normalizeCustomerPhone("+989123456789"), "09123456789");
  assert.equal(normalizeCustomerPhone("989123456789"), "09123456789");
  assert.equal(normalizeCustomerPhone("00989123456789"), "09123456789");
  assert.equal(normalizeCustomerPhone("۰۹۱۲۳۴۵۶۷۸۹"), "09123456789");
  assert.equal(normalizeCustomerPhone("123"), null);
});

test("loyalty points use the restaurant currency minor units", () => {
  assert.equal(loyaltyPointsUnit("TOMAN"), 10_000);
  assert.equal(loyaltyPointsUnit("IRR"), 100_000);
  assert.equal(loyaltyPointsUnit("USD"), 1_000);
});

test("loyalty tiers advance only with paid order count", () => {
  assert.equal(loyaltyTier(0), "NEW");
  assert.equal(loyaltyTier(2), "REGULAR");
  assert.equal(loyaltyTier(5), "LOYAL");
  assert.equal(loyaltyTier(10), "VIP");
});
test("read-only historical report tiers accept restaurant thresholds without changing legacy defaults", () => {
  const settings = { regularOrders: 1, loyalOrders: 2, vipOrders: 3 };
  assert.equal(loyaltyTier(0, settings), "NEW"); assert.equal(loyaltyTier(1, settings), "REGULAR");
  assert.equal(loyaltyTier(2, settings), "LOYAL"); assert.equal(loyaltyTier(3, settings), "VIP");
  assert.equal(loyaltyTier(3), "REGULAR");
});
