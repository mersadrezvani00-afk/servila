import assert from "node:assert/strict";
import test from "node:test";
import { loyaltySettingsSchema, rewardDiscount, rewardDescription } from "./customer-account-options";

const reward = { kind: "FREE_ITEM", value: 0, freeItemId: "drink", minSpendInCents: 0, maxDiscountInCents: null };
const plain = { menuItemId: "drink", quantity: 1, basePriceInCents: 100_000, unitPriceInCents: 100_000 };
test("free item requires an explicit configured item and preserves old defaults", () => {
  assert.equal(loyaltySettingsSchema.parse({}).rewardKind, "FIXED");
  assert.equal(loyaltySettingsSchema.safeParse({ rewardKind: "FREE_ITEM" }).success, false);
  assert.equal(loyaltySettingsSchema.safeParse({ rewardKind: "FREE_ITEM", rewardMenuItemId: "cloyaltyitem00000000000001" }).success, true);
});
test("a single plain eligible unit is fully free; variants/add-ons/extra units are not", () => {
  assert.equal(rewardDiscount(reward, 100_000, [plain]), 100_000);
  assert.equal(rewardDiscount(reward, 340_000, [{ ...plain, quantity: 2, unitPriceInCents: 170_000 }]), 100_000);
  assert.equal(rewardDiscount(reward, 270_000, [plain, { ...plain, unitPriceInCents: 170_000 }]), 100_000);
  assert.equal(rewardDiscount(reward, 250_000, [plain, { ...plain, menuItemId: "food", unitPriceInCents: 150_000 }]), 100_000);
});
test("free-item minimum, cap, missing item, invalid quantities and inconsistent pricing fail closed", () => {
  assert.equal(rewardDiscount({ ...reward, minSpendInCents: 100_001 }, 100_000, [plain]), 0);
  assert.equal(rewardDiscount({ ...reward, maxDiscountInCents: 50_000 }, 100_000, [plain]), 50_000);
  assert.equal(rewardDiscount({ ...reward, freeItemId: "other" }, 100_000, [plain]), 0);
  assert.equal(rewardDiscount(reward, 100_000), 0);
  for (const quantity of [0, -1, 0.5, Number.NaN]) assert.equal(rewardDiscount(reward, 100_000, [{ ...plain, quantity }]), 0);
  assert.equal(rewardDiscount(reward, 100_001, [plain]), 0);
  assert.equal(rewardDiscount(reward, 100_000, [{ ...plain, basePriceInCents: 200_000 }]), 0);
  assert.equal(rewardDiscount({ ...reward, kind: "UNKNOWN", value: 100_000 }, 100_000), 0);
  assert.equal(rewardDiscount({ ...reward, kind: "PERCENT", value: 101 }, 100_000), 0);
  assert.equal(rewardDiscount({ ...reward, maxDiscountInCents: -1 }, 100_000, [plain]), 0);
});
test("reward copy explains one base unit, paid additions and optional cap", () => {
  const description = rewardDescription({ ...reward, freeItemNameSnapshot: "قهوه", maxDiscountInCents: 90_000 }, String);
  assert.match(description, /یک عدد قهوه/);
  assert.match(description, /افزودنی‌ها جدا/);
  assert.match(description, /90000/);
});
