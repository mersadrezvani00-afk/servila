import assert from "node:assert/strict";
import test from "node:test";
import { customerLoyaltySettings, customerTier, rewardDiscount, validBirthday } from "./customer-account-options";

test("loyalty defaults preserve each restaurant currency", () => {
  assert.equal(customerLoyaltySettings(null, "IRR").pointsUnit, 100_000);
  assert.equal(customerLoyaltySettings(null, "USD").pointsUnit, 1_000);
  assert.equal(customerLoyaltySettings({ pointsUnit: 25000 }, "TOMAN").pointsUnit, 25000);
  assert.equal(customerTier(8, customerLoyaltySettings({ regularOrders: 3, loyalOrders: 7, vipOrders: 12 })), "وفادار");
});

test("discounts enforce minimum spend, ceiling and may cover the full balance", () => {
  const reward = { kind: "PERCENT", value: 20, minSpendInCents: 100000, maxDiscountInCents: 25000 };
  assert.equal(rewardDiscount(reward, 99000), 0);
  assert.equal(rewardDiscount(reward, 200000), 25000);
  assert.equal(rewardDiscount({ ...reward, kind: "FIXED", value: 300000 }, 200000), 25000);
  assert.equal(rewardDiscount({ ...reward, kind: "FIXED", value: 300000, maxDiscountInCents: null }, 200000), 200000);
  assert.equal(rewardDiscount({ ...reward, value: 100, maxDiscountInCents: null }, 200000), 200000);
});

test("birthday validation rejects impossible and future dates", () => {
  assert.equal(validBirthday("2000-02-29"), true);
  assert.equal(validBirthday("2001-02-29"), false);
  assert.equal(validBirthday("2999-01-01"), false);
  assert.equal(validBirthday("2026-10-02", new Date("2026-10-01T21:00:00Z")), true);
  assert.equal(validBirthday("2026-10-03", new Date("2026-10-01T21:00:00Z")), false);
});
