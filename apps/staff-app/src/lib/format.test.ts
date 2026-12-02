import assert from "node:assert/strict";
import test from "node:test";
import type { MenuItem } from "../types";
import { modifierKey, modifierPrice, numericInput, requestId } from "./format";
import { normalizeServer } from "./api";

test("connection accepts only an origin, with HTTP limited to local builds", () => {
  assert.equal(normalizeServer(" https://api.example.com/ ", false), "https://api.example.com");
  assert.equal(normalizeServer("http://192.168.1.5:3000", true), "http://192.168.1.5:3000");
  for (const value of ["http://server.test", "javascript:alert(1)", "https://user:pass@api.test", "https://api.test/app", "https://api.test/?token=x", "https://api.test/#x"]) assert.throws(() => normalizeServer(value, false));
});
test("Persian and Arabic numeric input and UUIDs work on local LAN browsers", () => {
  assert.equal(numericInput("۲۵۰٬۰۰۰"), "250000");
  assert.equal(numericInput(" ١٢,٣٤٥ "), "12345");
  const ids = Array.from({ length: 50 }, requestId);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
test("modifier prices respect required/available options and cart grouping is independent of selection order", () => {
  const item: MenuItem = { id: "item", categoryId: "category", name: "غذا", description: null, imageUrl: null, isAvailable: true, isOrderable: true, updatedAt: "", priceInCents: 1000,
    modifierGroups: [{ id: "size", name: "سایز", minSelections: 1, maxSelections: 1, options: [{ id: "large", name: "بزرگ", priceInCents: 200, isAvailable: true }, { id: "small", name: "کوچک", priceInCents: 0, isAvailable: false }] }] };
  assert.equal(modifierPrice(item, [{ groupId: "size", optionId: "large" }]).price, 1200);
  assert.throws(() => modifierPrice(item, []));
  assert.throws(() => modifierPrice(item, [{ groupId: "size", optionId: "small" }]));
  assert.throws(() => modifierPrice(item, [{ groupId: "other", optionId: "large" }]));
  assert.throws(() => modifierPrice(item, [{ groupId: "size", optionId: "large" }, { groupId: "size", optionId: "large" }]));
  const a = [{ groupId: "size", optionId: "large" }, { groupId: "extra", optionId: "cheese" }];
  assert.equal(modifierKey("item", a), modifierKey("item", [...a].reverse()));
});
