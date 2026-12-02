import assert from "node:assert/strict";
import test from "node:test";
import { inventoryDay, inventoryRecipeSchema, inventoryUsage, parseInventoryQuantity } from "./inventory-options";
test("inventory quantities are precise, bounded, localized and reject negative/scientific values", () => {
  assert.equal(parseInventoryQuantity("۱٫۲۵۰"), 1250); assert.equal(parseInventoryQuantity("٠٫٠٠١"), 1);
  for (const value of ["-1", "1e3", "1.0001", "NaN", "2147484", ""]) assert.equal(parseInventoryQuantity(value), null);
  assert.equal(inventoryDay(new Date("2026-10-18T21:00:00Z"), "Asia/Tehran"), "2026-10-19");
  assert.equal(inventoryDay(new Date("2026-10-18T21:00:00Z"), "UTC+03:30"), "2026-10-19");
  assert.equal(inventoryDay(new Date("2026-10-18T02:00:00Z"), "GMT-04:30"), "2026-10-17");
});
test("base and selected option consumption sum per unit without duplicating repeated selections", () => {
  const resourceId = "cm111111111111111111111111", optionId = "11111111-1111-4111-8111-111111111111";
  const recipe = inventoryRecipeSchema.parse({ base: [{ resourceId, quantityMilli: 200 }], options: [{ optionId, entries: [{ resourceId, quantityMilli: 50 }] }] });
  assert.equal(inventoryUsage(recipe, [optionId, optionId], 2).get(resourceId), 500);
  assert.throws(() => inventoryUsage(recipe, [], 100));
  assert.equal(inventoryRecipeSchema.safeParse({ ...recipe, base: [...recipe.base, ...recipe.base] }).success, false);
});
