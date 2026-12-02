import assert from "node:assert/strict";
import test from "node:test";

import { normalizeMenuSearch } from "./public-menu";

test("Persian search treats Arabic letter variants, space and half-space equally", () => {
  const name = normalizeMenuSearch("چلو کبابِ کوبیده");
  for (const query of ["چلو کباب کوبیده", "چلو‌كباب  كوبيده", "چلوكبابكوبيده", "چلو\u00a0کباب\u200dکوبیده"]) {
    assert.equal(normalizeMenuSearch(query), name);
  }
  assert.equal(normalizeMenuSearch("  \u200c\t\u200d "), "");
  assert.equal(normalizeMenuSearch("COFFEE"), "coffee");
  assert.equal(name.includes(normalizeMenuSearch("كباب  كوبيده")), true);
  assert.equal(name.includes(normalizeMenuSearch("ماهی")), false);
});
