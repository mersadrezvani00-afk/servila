import assert from "node:assert/strict";
import test from "node:test";

import { foodInfoSchema, foodInfoTerms, matchesFoodInfo, readFoodInfo } from "./menu-food-info";

test("unrecorded, declared present and declared absent are distinct filter inputs", () => {
  const base = readFoodInfo({ ingredients: ["برنج"], labels: ["بدون گوشت"], doesNotContain: ["شير"] });
  assert.equal(matchesFoodInfo(base, "بدونگوشت", "شیر"), true);
  assert.equal(matchesFoodInfo(undefined, "", "شیر"), false);
  assert.equal(matchesFoodInfo(readFoodInfo({ contains: ["شیر"] }), "", "شیر"), false);
  assert.equal(matchesFoodInfo(readFoodInfo({ labels: ["بدون گوشت"] }), "", "شیر"), false);
  assert.equal(readFoodInfo({ contains: [], doesNotContain: [] }), undefined);
  assert.equal(foodInfoSchema.safeParse({ contains: ["شير"], doesNotContain: ["شیر"] }).success, false);
  assert.equal(foodInfoSchema.safeParse({ ingredients: ["شير"], doesNotContain: ["شیر"] }).success, false);
  assert.deepEqual(foodInfoTerms("برنج،  شیر, شير,کره"), ["برنج", "شیر", "کره"]);
});
