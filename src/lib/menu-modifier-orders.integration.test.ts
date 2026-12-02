import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { priceModifierOrder } from "./menu-modifier-orders";
import type { ModifierCartEntry, ModifierGroup } from "./menu-modifiers";

test("modifier pricing: tenant isolation, immutable orders and legacy compatibility", { skip: process.env.MENU_MODIFIER_DB_TESTS !== "1" }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname), "Fixtures only on a local database");
  const marker = `modifier-test-${randomUUID()}`;
  const restaurants: string[] = [];
  try {
    const a = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-a`, currency: "TOMAN" } });
    restaurants.push(a.id);
    const b = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-b`, currency: "TOMAN" } });
    restaurants.push(b.id);
    const categoryA = await prisma.category.create({ data: { restaurantId: a.id, name: "منو", slug: "menu" } });
    const categoryB = await prisma.category.create({ data: { restaurantId: b.id, name: "منو", slug: "menu" } });
    const groupId = randomUUID(), small = randomUUID(), large = randomUUID();
    const extrasId = randomUUID(), milk = randomUUID(), cheese = randomUUID();
    const groups: ModifierGroup[] = [{ id: groupId, name: "سایز", minSelections: 1, maxSelections: 1, options: [
      { id: small, name: "کوچک", priceInCents: 0, isAvailable: true },
      { id: large, name: "بزرگ", priceInCents: 50_000, isAvailable: true },
    ] }, { id: extrasId, name: "افزودنی", minSelections: 0, maxSelections: 2, options: [
      { id: milk, name: "شیر", priceInCents: 20_000, isAvailable: true },
      { id: cheese, name: "پنیر", priceInCents: 30_000, isAvailable: false },
    ] }];
    const item = await prisma.menuItem.create({ data: { restaurantId: a.id, categoryId: categoryA.id, name: "آبمیوه", slug: "juice", priceInCents: 100_000, modifierGroups: groups } });
    const foreign = await prisma.menuItem.create({ data: { restaurantId: b.id, categoryId: categoryB.id, name: "foreign", slug: "juice", priceInCents: 1, modifierGroups: groups } });
    const plain = await prisma.menuItem.create({ data: { restaurantId: a.id, categoryId: categoryA.id, name: "ساده", slug: "plain", priceInCents: 10_000 } });
    const line = (id = item.id, optionId = small, quantity = 1): ModifierCartEntry => ({ id, quantity, selections: [{ groupId, optionId }] });
    const withMilk = (entry: ModifierCartEntry): ModifierCartEntry => ({ ...entry, selections: [...entry.selections, { groupId: extrasId, optionId: milk }] });
    const price = (cart: ModifierCartEntry[]) => prisma.$transaction((tx) => priceModifierOrder(tx, a.id, cart));
    await t.test("different sizes of the same item form separate correctly priced lines", async () => {
      const result = await price([line(item.id, small, 2), line(item.id, large)]);
      assert.equal(result.subtotalInCents, 350_000);
      assert.equal(result.orderItems.length, 2);
      assert.equal(result.orderItems[0].itemNotes, "سایز: کوچک");
      assert.equal(result.orderItems[1].unitPriceInCents, 150_000);
    });
    await t.test("optional add-ons price each unit and preserve independent kitchen lines", async () => {
      const result = await price([withMilk(line(item.id, small, 2)), line(item.id, large), withMilk(line(item.id, large, 3))]);
      assert.equal(result.subtotalInCents, 900_000);
      assert.deepEqual(result.orderItems.map((entry) => entry.unitPriceInCents), [120_000, 150_000, 170_000]);
      assert.deepEqual(result.orderItems.map((entry) => entry.totalPriceInCents), [240_000, 150_000, 510_000]);
      assert.equal(result.orderItems[2].itemNotes, "سایز: بزرگ · افزودنی: شیر");
      await assert.rejects(() => price([{ ...line(), selections: [...line().selections, { groupId: extrasId, optionId: cheese }] }]), /ناموجود/);
      const milkLine = withMilk(line());
      await assert.rejects(() => price([milkLine, { ...milkLine, selections: [...milkLine.selections].reverse() }]), /یک ردیف/);
    });
    await t.test("cross tenant item and unknown/disabled/omitted selections cannot bypass", async () => {
      await assert.rejects(() => price([line(foreign.id)]), /در دسترس/);
      await assert.rejects(() => price([{ id: item.id, quantity: 1, selections: [] }]), /سایز/);
      await assert.rejects(() => price([line(item.id, randomUUID())]), /ناموجود/);
      await assert.rejects(() => price([line(), line()]), /یک ردیف/);
      await prisma.menuItem.update({ where: { id: item.id }, data: { modifierGroups: [{ ...groups[0], options: groups[0].options.map((option) => ({ ...option, isAvailable: option.id === small })) }] } });
      await assert.rejects(() => price([line(item.id, large)]), /ناموجود/);
      await prisma.menuItem.update({ where: { id: item.id }, data: { modifierGroups: groups } });
    });
    await t.test("prices are from DB; stale expected price is a safe error", async () => {
      await assert.rejects(() => price([{ ...line(item.id, large), expectedUnitPriceInCents: 1 }]), /قیمت آیتم تغییر/);
      assert.equal((await price([{ ...line(item.id, large), expectedUnitPriceInCents: 150_000 }])).subtotalInCents, 150_000);
    });
    await t.test("saved snapshots survive renaming, repricing and deleting the menu item", async () => {
      const result = await price([withMilk(line(item.id, large, 2))]);
      const order = await prisma.order.create({ data: { restaurantId: a.id, orderNumber: 1, subtotalInCents: result.subtotalInCents, totalInCents: result.subtotalInCents, items: { create: result.orderItems } }, include: { items: true } });
      await prisma.menuItem.update({ where: { id: item.id }, data: { name: "changed", priceInCents: 110_000, modifierGroups: [{ ...groups[0], name: "changed", options: groups[0].options.map((option) => ({ ...option, name: "changed", priceInCents: 90_000 })) }] } });
      await prisma.menuItem.deleteMany({ where: { id: item.id, restaurantId: a.id } });
      const stored = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
      assert.equal(stored.menuItemId, null);
      assert.equal(stored.unitPriceInCents, 170_000);
      assert.equal(stored.itemNameSnapshot, "آبمیوه");
      assert.equal(stored.itemNotes, "سایز: بزرگ · افزودنی: شیر");
      assert.deepEqual(stored.modifiersSnapshot, order.items[0].modifiersSnapshot);
      assert.equal(stored.totalPriceInCents, 340_000);
    });
    await t.test("plain legacy cart remains valid; hidden category and unavailable item rejected", async () => {
      const result = await price([{ id: plain.id, quantity: 2 } as ModifierCartEntry]);
      assert.equal(result.subtotalInCents, 20_000);
      assert.equal(result.orderItems[0].itemNotes, null);
      assert.equal(result.orderItems[0].modifiersSnapshot, undefined);
      await prisma.menuItem.update({ where: { id: plain.id }, data: { isAvailable: false } });
      await assert.rejects(() => price([{ id: plain.id, quantity: 1, selections: [] }]), /در دسترس/);
      await prisma.menuItem.update({ where: { id: plain.id }, data: { isAvailable: true } });
      await prisma.category.update({ where: { id: categoryA.id }, data: { isActive: false } });
      await assert.rejects(() => price([{ id: plain.id, quantity: 1, selections: [] }]), /در دسترس/);
      await prisma.category.update({ where: { id: categoryA.id }, data: { isActive: true } });
    });
    await t.test("integer storage overflow is rejected before an order write", async () => {
      await prisma.menuItem.update({ where: { id: plain.id }, data: { priceInCents: 100_000_000 } });
      await assert.rejects(() => price([{ id: plain.id, quantity: 99, selections: [] }]), /سقف/);
    });
  } finally {
    if (restaurants.length) {
      await prisma.order.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.restaurant.deleteMany({ where: { id: { in: restaurants }, name: marker } });
    }
    await prisma.$disconnect();
  }
});
