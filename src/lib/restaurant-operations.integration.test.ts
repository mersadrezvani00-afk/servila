import "dotenv/config";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import { assertOrderOperations } from "./restaurant-operations";
import { defaultRestaurantOperations } from "./restaurant-operation-options";
import { customerOrderHistory, orderTrackingHref, prepareCustomerReorder, readTrackedOrder } from "./customer-orders";
import { getRestaurantAnalytics } from "./restaurant-analytics";

test("operations: concurrent capacity, scoped private tracking/reorder and correct partial/refund analytics", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const url = new URL(process.env.DATABASE_URL!); assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.port, "15432"); assert.match(url.pathname, /test$/);
  const marker = `ops-flow-${randomUUID()}`, ids: string[] = [], oldKey = process.env.ORDER_TRACKING_SECRET;
  process.env.ORDER_TRACKING_SECRET = "isolated-tracking-test-secret-".repeat(3);
  const now = new Date(), at = new Date(now.valueOf() - 86400000); let seq = 0;
  try {
    const a = await prisma.restaurant.create({ data: { name: marker, slug: marker, currency: "TOMAN", timezone: "Asia/Tehran", customerAccountEnabled: true } }); ids.push(a.id);
    const b = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-b`, currency: "TOMAN", customerAccountEnabled: true } }); ids.push(b.id);
    const category = await prisma.category.create({ data: { restaurantId: a.id, name: "test", slug: "test" } });
    const item = await prisma.menuItem.create({ data: { restaurantId: a.id, categoryId: category.id, name: "test", slug: "test", priceInCents: 2000 } });
    const owner = await prisma.customerAccount.create({ data: { restaurantId: a.id, phone: "09120000001" } }), other = await prisma.customerAccount.create({ data: { restaurantId: a.id, phone: "09120000002" } }), foreign = await prisma.customerAccount.create({ data: { restaurantId: b.id, phone: owner.phone } });
    await t.test("capacity serializes online acceptance; manual POS bypasses global hours but not item windows", async () => {
      await prisma.restaurant.update({ where: { id: a.id }, data: { operationsSettings: { ...defaultRestaurantOperations(), maxActiveOrders: 1 } } });
      const results = await Promise.allSettled([1, 2].map(() => prisma.$transaction(async tx => { await assertOrderOperations(tx, a.id, [item.id]); return tx.order.create({ data: { restaurantId: a.id, orderNumber: ++seq } }); })));
      assert.equal(results.filter(row => row.status === "fulfilled").length, 1); assert.equal(await prisma.order.count({ where: { restaurantId: a.id } }), 1);
      await prisma.restaurant.update({ where: { id: a.id }, data: { operationsSettings: { ...defaultRestaurantOperations(), hoursEnabled: true, weekly: [] } } });
      await assert.rejects(() => prisma.$transaction(tx => assertOrderOperations(tx, a.id, [item.id], now)));
      await prisma.$transaction(tx => assertOrderOperations(tx, a.id, [item.id], now, false));
      await prisma.restaurant.update({ where: { id: a.id }, data: { operationsSettings: defaultRestaurantOperations() } });
    });
    const order = await prisma.order.create({ data: { restaurantId: a.id, orderNumber: ++seq, customerAccountId: owner.id, customerName: "DO-NOT-EXPOSE-NAME", customerPhone: owner.phone, deliveryAddress: "DO-NOT-EXPOSE-ADDRESS", note: "DO-NOT-EXPOSE-NOTE", currency: "TOMAN", subtotalInCents: 3000, totalInCents: 3000, createdAt: at, items: { create: { menuItemId: item.id, quantity: 3, itemNameSnapshot: "old", unitPriceInCents: 1000, totalPriceInCents: 3000 } }, payments: { create: { restaurantId: a.id, currency: "TOMAN", provider: "CASH", status: "SUCCEEDED", amountInCents: 1000, paidAt: at } } } });
    await t.test("history is account-ID scoped, guest links are private and projection excludes PII/provider data", async () => {
      const history = await customerOrderHistory(a, owner.id); assert.deepEqual(history.orders.map(order => order.id), [order.id]);
      assert.equal((await customerOrderHistory(a, other.id)).orders.length, 0); assert.equal((await customerOrderHistory(b, foreign.id)).orders.length, 0);
      const href = orderTrackingHref(a, order)!; assert(href); const token = new URL(href, "http://localhost").searchParams.get("token")!;
      const view = await readTrackedOrder(a.slug, order.id, token); assert.equal(view.total, 3000); assert.equal(view.paid, 1000);
      const json = JSON.stringify(view); for (const text of [owner.phone, "DO-NOT-EXPOSE", owner.id, "providerPaymentId", "customerAccountId"]) assert.equal(json.includes(text), false);
      await assert.rejects(() => readTrackedOrder(b.slug, order.id, token));
    });
    await t.test("reorder uses current prices and availability, never another customer or stale discounts", async () => {
      const result = await prepareCustomerReorder(a.slug, owner.id, order.id); assert.equal(result.subtotal, 6000); assert.equal(result.cart[0].priceInCents, 2000); assert.equal(result.warnings.length, 1);
      await assert.rejects(() => prepareCustomerReorder(a.slug, other.id, order.id)); await assert.rejects(() => prepareCustomerReorder(b.slug, foreign.id, order.id));
      await prisma.menuItem.update({ where: { id: item.id }, data: { isAvailable: false } });
      assert.equal((await prepareCustomerReorder(a.slug, owner.id, order.id)).cart.length, 0);
      await prisma.menuItem.update({ where: { id: item.id }, data: { isAvailable: true } });
    });
    await t.test("partial receipt is pending, refunds affect actual refund date rather than rewriting previous cashflow", async () => {
      const report = await getRestaurantAnalytics(a.id, "week", now); assert.equal(report.orders.byPaymentState.paid, 0); assert.equal(report.revenue.week, 1000);
      const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } });
      await prisma.posRefund.create({ data: { restaurantId: a.id, paymentId: payment.id, actorUserId: "synthetic-actor", reason: "test refund", amountInCents: 1000, currency: "TOMAN", provider: "CASH", createdAt: now } });
      const refunded = await getRestaurantAnalytics(a.id, "today", new Date(now.valueOf() + 1000)); assert.equal(refunded.revenue.today, -1000); assert.equal(refunded.revenue.week, 0);
    });
  } finally {
    if (oldKey === undefined) delete process.env.ORDER_TRACKING_SECRET; else process.env.ORDER_TRACKING_SECRET = oldKey;
    await prisma.posRefund.deleteMany({ where: { restaurantId: { in: ids } } }); await prisma.restaurant.deleteMany({ where: { id: { in: ids } } }); await prisma.$disconnect();
  }
});
