import assert from "node:assert/strict";
import test from "node:test";
import { customerLoyaltySettings, loyaltySettingsSchema } from "./customer-account-options";
import { accrualAdjustment, currentAccrualRule, earnedForPayment } from "./customer-loyalty-ledger";

const settings = customerLoyaltySettings({ enabled: true, pointsUnit: 10_000 });
const legacy = { points: 10, unitInCents: 10_000, accrualMode: null, minSpendInCents: null };

test("legacy entries retain spend-based rules even when the current program becomes visit-based", () => {
  const changed = customerLoyaltySettings({ enabled: true, accrualMode: "VISIT", pointsUnit: 1, minVisitSpend: 1_000_000 });
  assert.equal(accrualAdjustment(BigInt(100_000), [legacy], changed).points, 0);
  assert.equal(accrualAdjustment(BigInt(50_000), [legacy], changed).points, -5);
});

test("payment reversal and repayment are additive and repeated synchronization is a no-op", () => {
  const reversed = { ...legacy, points: -10 };
  assert.equal(accrualAdjustment(BigInt(0), [legacy], settings).points, -10);
  assert.equal(accrualAdjustment(BigInt(0), [legacy, reversed], settings).points, 0);
  assert.equal(accrualAdjustment(BigInt(100_000), [legacy, reversed], settings).points, 10);
  assert.equal(legacy.points, 10);
});

test("each qualifying paid order earns one visit regardless of quantity or split-payment amount", () => {
  const visit = currentAccrualRule(customerLoyaltySettings({ enabled: true, accrualMode: "VISIT", minVisitSpend: 50_000 }));
  assert.equal(earnedForPayment(BigInt(0), visit), 0);
  assert.equal(earnedForPayment(BigInt(49_999), visit), 0);
  assert.equal(earnedForPayment(BigInt(50_000), visit), 1);
  assert.equal(earnedForPayment(BigInt(1_000_000), visit), 1);
  const recorded = { points: 1, accrualMode: "VISIT", unitInCents: 1, minSpendInCents: 50_000 };
  assert.equal(accrualAdjustment(BigInt(50_000), [recorded], settings).points, 0);
  assert.equal(accrualAdjustment(BigInt(49_999), [recorded], settings).points, -1);
});

test("disabling accrual does not erase existing points but does stop new awards", () => {
  const disabled = customerLoyaltySettings({ enabled: false });
  assert.equal(accrualAdjustment(BigInt(100_000), [], disabled).points, 0);
  assert.equal(accrualAdjustment(BigInt(100_000), [legacy], disabled).points, 0);
  assert.equal(accrualAdjustment(BigInt(0), [legacy], disabled).points, -10);
});

test("percentage program rewards require an explicit ceiling and legacy defaults remain fixed", () => {
  assert.equal(customerLoyaltySettings({ enabled: true }).rewardKind, "FIXED");
  assert.equal(loyaltySettingsSchema.safeParse({ rewardKind: "PERCENT", rewardPercent: 101, rewardMaxDiscount: 1 }).success, false);
  assert.equal(loyaltySettingsSchema.safeParse({ rewardKind: "PERCENT", rewardMaxDiscount: 0 }).success, false);
  assert.equal(loyaltySettingsSchema.safeParse({ rewardKind: "PERCENT", rewardPercent: 20, rewardMaxDiscount: 30_000 }).success, true);
});
