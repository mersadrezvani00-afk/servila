import assert from "node:assert/strict";
import test from "node:test";
import { billSplitSchema, priceBillParts } from "./pos-bill-options";
const a = "cm111111111111111111111111", b = "cm222222222222222222222222";
test("bill splitting keeps exact totals, item quantities and fee/discount proportions", () => {
  const lines = [{ id: a, quantity: 2, totalPriceInCents: 200 }, { id: b, quantity: 1, totalPriceInCents: 100 }];
  const parts = priceBillParts(271, lines, billSplitSchema.parse([{ label: "a", items: [{ id: a, quantity: 1 }] }, { label: "b", items: [{ id: a, quantity: 1 }, { id: b, quantity: 1 }] }]));
  assert.deepEqual(parts.map(part => part.amountInCents), [90, 181]);
  assert.throws(() => priceBillParts(300, lines, [{ label: "a", amountInCents: 200 }, { label: "b", amountInCents: 99 }]));
  assert.throws(() => priceBillParts(300, lines, [{ label: "a", items: [{ id: a, quantity: 2 }] }, { label: "b", items: [{ id: a, quantity: 1 }] }]));
});
