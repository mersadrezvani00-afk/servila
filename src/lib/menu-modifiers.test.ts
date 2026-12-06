import assert from "node:assert/strict";
import test from "node:test";
import {
  makeModifierCartLine, mergeModifierCartLine, modifierCartSchema, modifierGroupsSchema, modifierLineKey,
  modifierStartingPrice, readModifierGroups, resolveModifiers, restoreModifierCart, reviewModifierCart,
  validateModifierPrices, type ModifierGroup,
} from "./menu-modifiers";

const size = "11111111-1111-4111-8111-111111111111";
const extras = "22222222-2222-4222-8222-222222222222";
const small = "33333333-3333-4333-8333-333333333333";
const large = "44444444-4444-4444-8444-444444444444";
const milk = "55555555-5555-4555-8555-555555555555";
const cheese = "66666666-6666-4666-8666-666666666666";
const itemId = "cmexample00000000000000001";
const groups: ModifierGroup[] = [
  { id: size, name: "سایز", minSelections: 1, maxSelections: 1, options: [
    { id: small, name: "کوچک", priceInCents: 0, isAvailable: true },
    { id: large, name: "بزرگ", priceInCents: 50_000, isAvailable: true },
  ] },
  { id: extras, name: "افزودنی", minSelections: 0, maxSelections: 2, options: [
    { id: milk, name: "شیر", priceInCents: 20_000, isAvailable: true },
    { id: cheese, name: "پنیر", priceInCents: 30_000, isAvailable: false },
  ] },
];
const choose = (groupId: string, optionId: string) => ({ groupId, optionId });

test("legacy items and old cart contract retain base price and no notes", () => {
  assert.deepEqual(readModifierGroups(null), []);
  assert.equal(resolveModifiers(100_000, null).unitPriceInCents, 100_000);
  assert.equal(resolveModifiers(100_000, null).summary, "");
  assert.deepEqual(modifierCartSchema.parse([{ id: itemId, quantity: 2 }])[0].selections, []);
});
test("saved modifier identifiers in the legacy GUID format still resolve", () => {
  const groupId = "11111111-1111-1111-1111-111111111111";
  const optionId = "22222222-2222-2222-2222-222222222222";
  const group = { ...groups[0], id: groupId, options: [{ ...groups[0].options[1], id: optionId }] };
  const result = resolveModifiers(100_000, [group], [choose(groupId, optionId)]);
  assert.equal(result.unitPriceInCents, 150_000);
});
test("required size cannot be bypassed and optional additions can be omitted", () => {
  assert.throws(() => resolveModifiers(100_000, groups, []), /سایز/);
  assert.equal(resolveModifiers(100_000, groups, [choose(size, small)]).unitPriceInCents, 100_000);
});
test("unit price adds size and add-ons once, with stable kitchen snapshot", () => {
  const result = resolveModifiers(100_000, groups, [choose(extras, milk), choose(size, large)]);
  assert.equal(result.unitPriceInCents, 170_000);
  assert.equal(result.summary, "سایز: بزرگ · افزودنی: شیر");
  assert.equal(result.snapshot.basePriceInCents, 100_000);
  assert.deepEqual(result.snapshot.options.map((option) => option.priceInCents), [50_000, 20_000]);
  assert.equal(result.snapshot.options[0].groupName, "سایز");
});
test("unavailable, foreign group/option, extra selections and duplicate selections are rejected", () => {
  assert.throws(() => resolveModifiers(100_000, groups, [choose(size, small), choose(extras, cheese)]), /ناموجود/);
  assert.throws(() => resolveModifiers(100_000, groups, [choose(extras, small)]), /ناموجود/);
  assert.throws(() => resolveModifiers(100_000, groups, [choose(large, small)]), /ناموجود/);
  assert.throws(() => resolveModifiers(100_000, groups, [choose(size, small), choose(size, large)]), /دقیقاً/);
  assert.throws(() => resolveModifiers(100_000, groups, [choose(size, small), choose(size, small)]), /دوبار/);
});
test("group configuration validates bounds, required inventory, duplicate IDs and prices", () => {
  assert.ok(modifierGroupsSchema.safeParse(groups).success);
  for (const change of [
    { minSelections: 2 }, { maxSelections: 3 }, { maxSelections: 0 },
    { options: groups[0].options.map((option) => ({ ...option, isAvailable: false })) },
    { options: [groups[0].options[0], groups[0].options[0]] },
    { options: [{ ...groups[0].options[0], priceInCents: -1 }] },
    { options: [{ ...groups[0].options[0], priceInCents: 1.5 }] },
  ]) assert.equal(modifierGroupsSchema.safeParse([{ ...groups[0], ...change }]).success, false);
  assert.equal(modifierGroupsSchema.safeParse([groups[0], groups[0]]).success, false);
  assert.throws(() => readModifierGroups({ bad: true }), /تنظیمات/);
  assert.throws(() => validateModifierPrices(100_000_000, groups), /سقف/);
});
test("a multi-select group enforces both minimum and maximum", () => {
  const multi = [{ ...groups[1], minSelections: 2, options: groups[1].options.map((option) => ({ ...option, isAvailable: true })) }];
  assert.throws(() => resolveModifiers(100_000, multi, [choose(extras, milk)]), /دقیقاً/);
  assert.equal(resolveModifiers(100_000, multi, [choose(extras, milk), choose(extras, cheese)]).unitPriceInCents, 150_000);
});
test("optional single-choice supports no choice", () => {
  assert.equal(resolveModifiers(100, [{ ...groups[0], minSelections: 0 }], []).unitPriceInCents, 100);
});
test("cart identity separates variants but ignores selection order", () => {
  const a = [choose(size, large), choose(extras, milk)];
  assert.equal(modifierLineKey(itemId, a), modifierLineKey(itemId, [...a].reverse()));
  assert.notEqual(modifierLineKey(itemId, a), modifierLineKey(itemId, [choose(size, small)]));
  assert.equal(modifierLineKey(itemId), itemId);
});
test("starting price includes required choices, not optional additions", () => {
  assert.equal(modifierStartingPrice(100_000, groups), 100_000);
  assert.equal(modifierStartingPrice(100_000, [{ ...groups[0], options: [{ ...groups[0].options[1] }] }]), 150_000);
});
test("local storage restores IDs from current menu, not supplied price/name/key", () => {
  const item = { id: itemId, name: "آبمیوه", priceInCents: 100_000, modifierGroups: groups };
  const line = makeModifierCartLine(item, [choose(size, large)]);
  const restored = restoreModifierCart([{ ...line, name: "forged", priceInCents: 1, key: "forged", expectedUnitPriceInCents: undefined }], new Map([[item.id, item]]));
  assert.equal(restored[0].priceInCents, 150_000);
  assert.equal(restored[0].name, "آبمیوه");
  assert.notEqual(restored[0].key, "forged");
});
test("stale required selections and unknown items are dropped, duplicates merged", () => {
  const item = { id: itemId, name: "آبمیوه", priceInCents: 100_000, modifierGroups: groups };
  const items = new Map([[item.id, item]]);
  const line = makeModifierCartLine(item, [choose(size, small)], 2);
  assert.equal(restoreModifierCart([line, line], items)[0].quantity, 4);
  assert.equal(restoreModifierCart([{ id: itemId, quantity: 1 }], items).length, 0);
  assert.equal(restoreModifierCart([null, {}, { ...line, selections: [choose(size, cheese)] }], items).length, 0);
  assert.equal(restoreModifierCart([line], new Map()).length, 0);
});
test("cart and selection payload are bounded and negative quantities rejected", () => {
  assert.equal(modifierCartSchema.safeParse([{ id: itemId, quantity: 0 }]).success, false);
  assert.equal(modifierCartSchema.safeParse(Array.from({ length: 51 }, () => ({ id: itemId, quantity: 1 }))).success, false);
  assert.throws(() => resolveModifiers(100, null, [{ groupId: size, optionId: small, priceInCents: -999 }]), /معتبر/);
});

test("reviewing a draft preserves valid legacy rows and explains adjusted or removed choices", () => {
  const plain = { id: "cmexample00000000000000002", name: "غذای ساده", priceInCents: 100_000 };
  const item = { id: itemId, name: "آبمیوه", priceInCents: 110_000, modifierGroups: groups };
  const saved = makeModifierCartLine({ ...item, priceInCents: 100_000 }, [choose(size, small), choose(extras, milk)]);
  const disabledMilk = { ...groups[1], options: groups[1].options.map(option => ({ ...option, isAvailable: false })) };
  const current = { ...item, modifierGroups: [groups[0], disabledMilk] };
  const review = reviewModifierCart([saved, { id: plain.id, quantity: 2 }], new Map([[item.id, current], [plain.id, { ...plain, modifierGroups: [] }]]));
  assert.deepEqual(review.lines.map(line => [line.id, line.quantity, line.priceInCents]), [[item.id, 1, 110_000], [plain.id, 2, 100_000]]);
  assert.deepEqual(review.changes, [{
    kind: "updated", sourceKey: saved.key, lineKey: review.lines[0].key, previousPrice: 120_000, currentPrice: 110_000,
    previousSummary: saved.summary, optionsRemoved: true,
  }]);
  const required = { ...item, modifierGroups: [{ ...groups[0], options: [groups[0].options[1]] }] };
  assert.equal(reviewModifierCart([saved], new Map([[item.id, required]])).changes[0]?.kind, "removed");
  assert.equal(reviewModifierCart([saved], new Map()).lines.length, 0);
});

test("cart merges identical selections and edits preserve quantity without losing overflow", () => {
  const item = { id: itemId, name: "آبمیوه", priceInCents: 100_000, modifierGroups: groups };
  const smallLine = makeModifierCartLine(item, [choose(size, small)], 2);
  const largeLine = makeModifierCartLine(item, [choose(size, large)], 3);
  assert.equal(mergeModifierCartLine([smallLine], smallLine)[0].quantity, 3);
  assert.equal(mergeModifierCartLine([smallLine], largeLine, smallLine.key)[0].quantity, 2);
  assert.equal(mergeModifierCartLine([smallLine, largeLine], smallLine, largeLine.key)[0].quantity, 5);
  assert.throws(() => mergeModifierCartLine([{ ...smallLine, quantity: 99 }], smallLine), /۹۹/);
  assert.throws(() => mergeModifierCartLine(Array.from({ length: 50 }, (_, i) => ({ ...smallLine, key: String(i) })), largeLine), /۵۰/);
});
