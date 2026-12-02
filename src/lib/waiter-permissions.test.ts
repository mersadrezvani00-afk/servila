import assert from "node:assert/strict";
import test from "node:test";
import { waiterPermissions } from "./waiter-permissions";
import { staffPermissions, STAFF_PERMISSIONS } from "./staff-permission-options";

test("a new waiter can place orders without receiving financial or management grants", () => {
  const rights = waiterPermissions();
  assert.deepEqual(Object.keys(rights).sort(), Object.keys(STAFF_PERMISSIONS).sort());
  assert.deepEqual(Object.entries(rights).filter(([, granted]) => granted).map(([permission]) => permission), ["pos"]);
  assert.deepEqual(staffPermissions("STAFF", rights), rights);
});

test("new waiter presets do not mutate existing staff or owner permissions", () => {
  const existing = staffPermissions("STAFF", null);
  const preset = waiterPermissions();
  preset.payments = true;
  assert.equal(waiterPermissions().payments, false);
  assert.deepEqual(staffPermissions("STAFF", null), existing);
  assert.ok(Object.values(staffPermissions("RESTAURANT_OWNER", waiterPermissions())).every(Boolean));
});
