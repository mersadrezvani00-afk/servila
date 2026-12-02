import "dotenv/config";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import { reserveOrderInventory, releaseOrderInventory, inventoryAvailability } from "./inventory";
import { inventoryDay } from "./inventory-options";

test("inventory: atomic reservations, tenant boundary, immutable costs, daily reset and safe cancellation", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const url = new URL(process.env.DATABASE_URL!); assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.port, "15432"); assert.match(url.pathname, /test$/);
  const marker = `stock-${randomUUID()}`, ids: string[] = []; let serial = 0;
  const now = new Date("2026-10-18T12:00:00Z"), today = inventoryDay(now, "Asia/Tehran");
  try {
    const a = await prisma.restaurant.create({ data: { name: marker, slug: marker, currency: "TOMAN" } }); ids.push(a.id);
    const b = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-b` } }); ids.push(b.id);
    const category = await prisma.category.create({ data: { restaurantId: a.id, name: "test", slug: "test" } });
    const stock = await prisma.inventoryResource.create({ data: { restaurantId: a.id, name: "شیر", kind: "INGREDIENT", unit: "LITER", currency: a.currency, quantityMilli: 1000, unitCostInCents: 100000 } });
    const optionId = randomUUID();
    const item = await prisma.menuItem.create({ data: { restaurantId: a.id, categoryId: category.id, slug: "milk", name: "لاته", priceInCents: 50000, inventoryRecipe: { base: [{ resourceId: stock.id, quantityMilli: 200 }], options: [{ optionId, entries: [{ resourceId: stock.id, quantityMilli: 100 }] }] } } });
    const createOrder = (qty = 1, selected = false) => prisma.order.create({ data: { restaurantId: a.id, currency: a.currency, orderNumber: ++serial, subtotalInCents: qty * 50000, totalInCents: qty * 50000, items: { create: { menuItemId: item.id, itemNameSnapshot: item.name, quantity: qty, unitPriceInCents: 50000, totalPriceInCents: qty * 50000, modifiersSnapshot: selected ? { options: [{ optionId }] } : undefined } } } });
    const reserve = (id: string, rid = a.id) => prisma.$transaction(tx => reserveOrderInventory(tx, rid, id, now));
    await t.test("stock and option consumption are idempotent; saved costs never change with source cost", async () => {
      const order = await createOrder(2, true); await reserve(order.id); await reserve(order.id);
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: stock.id } })).quantityMilli, 400);
      const allocation = await prisma.inventoryAllocation.findFirstOrThrow({ where: { orderId: order.id } }); assert.equal(allocation.costInCents, BigInt(60000));
      await prisma.inventoryResource.update({ where: { id: stock.id }, data: { unitCostInCents: 200000 } });
      assert.equal((await prisma.inventoryAllocation.findUniqueOrThrow({ where: { id: allocation.id } })).costInCents, BigInt(60000));
      await assert.rejects(() => reserve(order.id, b.id));
      await prisma.$transaction(tx => releaseOrderInventory(tx, a.id, order.id, true, now));
      await prisma.$transaction(tx => releaseOrderInventory(tx, a.id, order.id, true, now));
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: stock.id } })).quantityMilli, 1000);
    });
    await t.test("historical stock costs follow the order unit and an unknown unit cannot create an allocation", async () => {
      const order = await createOrder();
      await prisma.restaurant.update({ where: { id: a.id }, data: { currency: "IRR" } });
      try {
        await reserve(order.id);
        const allocation = await prisma.inventoryAllocation.findFirstOrThrow({ where: { orderId: order.id } });
        assert.equal(allocation.currency, "TOMAN");
        const unknown = await createOrder();
        await prisma.order.update({ where: { id: unknown.id }, data: { currency: null } });
        await assert.rejects(() => reserve(unknown.id), /واحد پول/);
        assert.equal(await prisma.inventoryAllocation.count({ where: { orderId: unknown.id } }), 0);
      } finally {
        await prisma.restaurant.update({ where: { id: a.id }, data: { currency: a.currency } });
      }
    });
    await t.test("two concurrent orders cannot oversell, rejected multi-resource reservation rolls back", async () => {
      await prisma.inventoryResource.update({ where: { id: stock.id }, data: { quantityMilli: 200 } });
      const orders = await Promise.all([createOrder(), createOrder()]);
      const result = await Promise.allSettled(orders.map(order => reserve(order.id)));
      assert.equal(result.filter(row => row.status === "fulfilled").length, 1);
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: stock.id } })).quantityMilli, 0);
      const foreign = await prisma.inventoryResource.create({ data: { restaurantId: b.id, name: "foreign", currency: a.currency, quantityMilli: 1000 } });
      await prisma.menuItem.update({ where: { id: item.id }, data: { inventoryRecipe: { base: [{ resourceId: stock.id, quantityMilli: 1 }, { resourceId: foreign.id, quantityMilli: 1 }], options: [] } } });
      await prisma.inventoryResource.update({ where: { id: stock.id }, data: { quantityMilli: 1000 } }); const order = await createOrder(); await assert.rejects(() => reserve(order.id));
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: stock.id } })).quantityMilli, 1000);
      assert.equal(await prisma.inventoryAllocation.count({ where: { orderId: order.id } }), 0);
    });
    await t.test("daily counts expire; cancellation after preparation/day boundary is waste, not resale", async () => {
      await prisma.menuItem.update({ where: { id: item.id }, data: { inventoryRecipe: { base: [{ resourceId: stock.id, quantityMilli: 200 }], options: [] } } });
      await prisma.inventoryResource.update({ where: { id: stock.id }, data: { daily: true, dayKey: "2026-10-17", quantityMilli: 1000 } });
      const expired = await createOrder(); await assert.rejects(() => reserve(expired.id));
      await prisma.inventoryResource.update({ where: { id: stock.id }, data: { dayKey: today } }); await reserve(expired.id);
      await prisma.$transaction(tx => releaseOrderInventory(tx, a.id, expired.id, false, now));
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: stock.id } })).quantityMilli, 800);
      assert.equal((await prisma.inventoryAllocation.findFirstOrThrow({ where: { orderId: expired.id } })).status, "WASTED");
      const later = await createOrder(); await reserve(later.id);
      await prisma.inventoryResource.update({ where: { id: stock.id }, data: { dayKey: "2026-10-19", quantityMilli: 3000 } });
      await prisma.$transaction(tx => releaseOrderInventory(tx, a.id, later.id, true, new Date("2026-10-19T12:00:00Z")));
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: stock.id } })).quantityMilli, 3000);
    });
    await t.test("legacy recipe-less item remains valid and public projection cannot leak costs or recipe", async () => {
      await prisma.menuItem.update({ where: { id: item.id }, data: { inventoryRecipe: (await import("@prisma/client")).Prisma.DbNull } });
      const order = await createOrder(); await reserve(order.id); assert.equal(await prisma.inventoryAllocation.count({ where: { orderId: order.id } }), 0);
      const view = await inventoryAvailability(a.id, "Asia/Tehran", a.currency, now);
      const result = view({ name: "public", inventoryRecipe: { base: [{ resourceId: stock.id, quantityMilli: 1 }], options: [] }, modifierGroups: [] });
      assert.equal(result.stockAvailable, false); assert.equal("inventoryRecipe" in result, false); assert.equal(JSON.stringify(result).includes(stock.id), false);
    });
  } finally { await prisma.restaurant.deleteMany({ where: { id: { in: ids } } }); await prisma.$disconnect(); }
});
