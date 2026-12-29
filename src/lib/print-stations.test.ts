import test from "node:test";
import assert from "node:assert/strict";
import { stationTickets } from "./print-stations";
test("100 mixed orders: separate tickets for bar, kitchen and removed products", () => {
  for (let n = 0; n < 100; n++) {
    const items = Array.from({ length: 3 + (n % 9) }, (_, i) => ({
      id: n + "-" + i,
      menuItem: i === 2 ? null : { category: { id: i % 2 ? "bar" : "grill", name: i % 2 ? "بار" : "آشپزخانه" } },
    }));
    const grouped = stationTickets(items);
    assert.equal(grouped.length, 3);
    assert.deepEqual(grouped, stationTickets(items));
    assert.deepEqual(grouped.flatMap((g) => g.items.map((i) => i.id)).sort(), items.map((i) => i.id).sort());
    for (const group of grouped)
      assert.ok(group.items.every((i) => (i.menuItem?.category.id ?? "unknown") === group.id));
  }
});
