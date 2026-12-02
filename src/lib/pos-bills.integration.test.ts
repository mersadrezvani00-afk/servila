import "dotenv/config";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import { collectPosBill, splitPosBill, movePosBill, editPosBill, voidPosBill, refundPosReceipt } from "./pos-bills";
import { getPosShiftTotals } from "./pos-shifts";
import { assertStaffPermission } from "./staff-permissions";
import { staffPermissions } from "./staff-permission-options";
import { summarizeOrderReceipt } from "./order-payment-summary";

test("POS bills: receipts/splits/concurrent collection, manager refunds, edits and tenant-safe permissions", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const url = new URL(process.env.DATABASE_URL!); assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.port, "15432"); assert.match(url.pathname, /test$/);
  const marker = `bills-${randomUUID()}`, restaurants: string[] = []; let actorId = "", number = 0;
  try {
    const a = await prisma.restaurant.create({ data: { name: marker, slug: marker, currency: "TOMAN" } }); restaurants.push(a.id);
    const b = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-b` } }); restaurants.push(b.id);
    const actor = await prisma.user.create({ data: { email: `${marker}@example.invalid` } }); actorId = actor.id;
    const membership = await prisma.restaurantUser.create({ data: { restaurantId: a.id, userId: actor.id, role: "STAFF" } });
    const category = await prisma.category.create({ data: { restaurantId: a.id, name: "test", slug: "test" } });
    const item = await prisma.menuItem.create({ data: { restaurantId: a.id, categoryId: category.id, name: "test", slug: "test", priceInCents: 1000 } });
    const table = await prisma.table.create({ data: { restaurantId: a.id, name: "میز ۲", code: "2" } });
    const create = () => prisma.order.create({ data: { restaurantId: a.id, orderNumber: ++number, fulfillmentType: "DINE_IN", subtotalInCents: 3000, totalInCents: 3000, currency: a.currency, items: { create: { menuItemId: item.id, itemNameSnapshot: "test", quantity: 3, unitPriceInCents: 1000, totalPriceInCents: 3000 } } } });
    const pending = (id: string) => prisma.payment.create({ data: { restaurantId: a.id, orderId: id, currency: a.currency, provider: "MANUAL", providerPaymentId: `pos:${id}`, amountInCents: 3000 } });
    const tx = <T,>(fn: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(fn);
    const common = (id: string) => ({ restaurantId: a.id, orderId: id, actorUserId: actor.id, reason: "آزمون تغییر" });
    const shift = await prisma.posShift.create({ data: { restaurantId: a.id, openedByUserId: actor.id, currency: a.currency, openingCashInCents: 1000 } });
    await t.test("partial cash/card receipts sum once and do not overcollect concurrently or by retries", async () => {
      const order = await create(); await pending(order.id); const input = { ...common(order.id), method: "CASH" as const, requestId: randomUUID(), amountInCents: 1000 };
      await tx(db => collectPosBill(db, input)); await tx(db => collectPosBill(db, input));
      const results = await Promise.allSettled([0, 1].map(() => tx(db => collectPosBill(db, { ...input, method: "CARD", amountInCents: 2000, requestId: randomUUID() }))));
      assert.equal(results.filter(result => result.status === "fulfilled").length, 2); // Second full replay is a no-op, not another receipt.
      const receipts = await prisma.payment.findMany({ where: { orderId: order.id, status: "SUCCEEDED" } }); assert.equal(receipts.length, 2); assert.equal(receipts.reduce((sum, payment) => sum + payment.amountInCents, 0), 3000);
      await assert.rejects(() => tx(db => collectPosBill(db, { ...input, restaurantId: b.id })));
      await assert.rejects(() => tx(db => collectPosBill(db, { ...input, amountInCents: 1 })));
    });
    await t.test("item split validates complete ownership and disallows unassigned or excess part collection", async () => {
      const order = await create(); await pending(order.id); const line = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
      await tx(db => splitPosBill(db, { ...common(order.id), parts: [{ label: "اول", items: [{ id: line.id, quantity: 1 }] }, { label: "دوم", items: [{ id: line.id, quantity: 2 }] }] }));
      const parts = await prisma.posBillPart.findMany({ where: { orderId: order.id }, orderBy: { amountInCents: "asc" } }); assert.deepEqual(parts.map(part => part.amountInCents), [1000, 2000]);
      await assert.rejects(() => tx(db => collectPosBill(db, { ...common(order.id), method: "CASH", requestId: randomUUID(), amountInCents: 1000 })));
      await assert.rejects(() => tx(db => collectPosBill(db, { ...common(order.id), method: "CASH", requestId: randomUUID(), amountInCents: 1001, partId: parts[0].id })));
      await tx(db => collectPosBill(db, { ...common(order.id), method: "CASH", requestId: randomUUID(), amountInCents: 1000, partId: parts[0].id }));
      await assert.rejects(() => tx(db => splitPosBill(db, { ...common(order.id), parts: [{ label: "a", amountInCents: 1 }, { label: "b", amountInCents: 2999 }] })));
    });
    await t.test("the shared receipt reflects each POS installment and the actual refund without rewriting gross", async () => {
      const order = await create();
      await prisma.order.update({ where: { id: order.id }, data: { subtotalInCents: 300_000, totalInCents: 300_000 } });
      await prisma.payment.createMany({ data: [
        { restaurantId: a.id, orderId: order.id, currency: a.currency, provider: "MANUAL", status: "PENDING", providerPaymentId: `pos:${order.id}`, amountInCents: 300_000 },
        { restaurantId: a.id, orderId: order.id, currency: "IRR", provider: "CARD", status: "FAILED", amountInCents: 500_000 },
      ] });
      const collect = (method: "CASH" | "CARD", amountInCents: number) => tx(db => collectPosBill(db, { ...common(order.id), method, amountInCents, requestId: randomUUID() }));
      const receipt = async () => summarizeOrderReceipt(await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: { where: { restaurantId: a.id }, include: { posRefund: true } } } }));

      await collect("CASH", 100_000);
      const partial = await receipt();
      assert.equal(partial.remaining, 200_000);
      assert.deepEqual(partial.totals, [{ currency: "TOMAN", received: 100_000, refunded: 0, net: 100_000 }]);
      assert.equal(partial.lines[0].payment.provider, "CASH");

      await collect("CARD", 200_000);
      const settled = await receipt();
      assert.equal(settled.remaining, 0);
      assert.equal(settled.totals[0].net, 300_000);
      assert.deepEqual(settled.lines.map(({ payment }) => payment.provider).sort(), ["CARD", "CASH"]);

      await tx(db => refundPosReceipt(db, { ...common(order.id), paymentId: partial.lines[0].payment.id, confirmed: true, refundMethod: "BANK_TRANSFER" }));
      const refunded = await receipt();
      assert.deepEqual(refunded.totals, [{ currency: "TOMAN", received: 300_000, refunded: 100_000, net: 200_000 }]);
      assert.equal(refunded.remaining, 100_000);
      assert.equal(refunded.lines.find(line => line.payment.id === partial.lines[0].payment.id)?.refund?.method, "انتقال بانکی");
      await assert.rejects(() => collect("CARD", 100_000));
    });
    await t.test("open order edits reprice, stale/paid edits fail, table move is scoped and void is idempotent", async () => {
      const order = await create(); await pending(order.id);
      await tx(db => movePosBill(db, { ...common(order.id), tableId: table.id }));
      const current = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      await tx(db => editPosBill(db, { ...common(order.id), version: current.updatedAt.toISOString(), cart: [{ id: item.id, quantity: 2, selections: [] }] }));
      assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).totalInCents, 2000);
      await assert.rejects(() => tx(db => editPosBill(db, { ...common(order.id), version: current.updatedAt.toISOString(), cart: [{ id: item.id, quantity: 1, selections: [] }] })));
      await tx(db => voidPosBill(db, common(order.id))); await tx(db => voidPosBill(db, common(order.id)));
      await assert.rejects(() => tx(db => collectPosBill(db, { ...common(order.id), method: "CASH", requestId: randomUUID() })));
    });
    await t.test("refund requires actual confirmation and stays idempotent; same and later shift balances reconcile", async () => {
      const order = await create(); await pending(order.id);
      await tx(db => collectPosBill(db, { ...common(order.id), method: "CASH", requestId: randomUUID() }));
      const receipt = await prisma.payment.findFirstOrThrow({ where: { orderId: order.id, status: "SUCCEEDED" } });
      const before = await getPosShiftTotals(prisma, shift, new Date());
      await assert.rejects(() => tx(db => refundPosReceipt(db, { ...common(order.id), paymentId: receipt.id, confirmed: false })));
      await tx(db => refundPosReceipt(db, { ...common(order.id), paymentId: receipt.id, confirmed: true }));
      await tx(db => refundPosReceipt(db, { ...common(order.id), paymentId: receipt.id, confirmed: true }));
      const after = await getPosShiftTotals(prisma, shift, new Date()); assert.equal(before.expectedCash - after.expectedCash, 3000);
      assert.equal(await prisma.posRefund.count({ where: { paymentId: receipt.id } }), 1);
      await assert.rejects(() => tx(db => collectPosBill(db, { ...common(order.id), method: "CARD", requestId: randomUUID() })));
      const refund = await prisma.posRefund.findUniqueOrThrow({ where: { paymentId: receipt.id } });
      const later = await getPosShiftTotals(prisma, { ...shift, openedAt: new Date(refund.createdAt.valueOf() - 1) }, new Date());
      assert.equal(later.expectedCash, -2000); // opening 1000 minus the previous shift's 3000 refund.
    });
    await t.test("cashier collects using the original unit after settings change and refuses conflicting or unknown bills", async () => {
      const historical = await create();
      await pending(historical.id);
      await prisma.restaurant.update({ where: { id: a.id }, data: { currency: "IRR" } });
      try {
        const result = await tx(db => collectPosBill(db, { ...common(historical.id), method: "CASH", requestId: randomUUID() }));
        assert.equal(result.remaining, 0);
        const receipt = await prisma.payment.findFirstOrThrow({ where: { orderId: historical.id, status: "SUCCEEDED" } });
        assert.deepEqual([receipt.currency, receipt.amountInCents], ["TOMAN", 3000]);
        const conflict = await create();
        await pending(conflict.id);
        await prisma.payment.create({ data: { restaurantId: a.id, orderId: conflict.id, currency: "IRR", provider: "CARD", providerPaymentId: `pos:receipt:${conflict.id}:${randomUUID()}`, amountInCents: 2000, status: "SUCCEEDED" } });
        const conflictInput = { ...common(conflict.id), method: "CARD" as const, requestId: randomUUID(), amountInCents: 1000 };
        await assert.rejects(() => tx(db => collectPosBill(db, conflictInput)), /واحد پول/);
        await prisma.order.update({ where: { id: conflict.id }, data: { currency: null } });
        await assert.rejects(() => tx(db => collectPosBill(db, conflictInput)), /واحد پول/);
        assert.equal(await prisma.payment.count({ where: { orderId: conflict.id, status: "SUCCEEDED" } }), 1);
      } finally {
        await prisma.restaurant.update({ where: { id: a.id }, data: { currency: a.currency } });
      }
    });
    await t.test("permissions are fresh, tenant-bound and deny explicit staff restrictions and inactive access", async () => {
      const access = { restaurant: { id: a.id, slug: a.slug, name: a.name }, user: { id: actor.id, role: "USER" as const }, isSuperAdmin: false };
      await assertStaffPermission(access, "payments"); await assert.rejects(() => assertStaffPermission(access, "refunds"));
      const rights = staffPermissions("STAFF", null); rights.payments = false;
      await prisma.restaurantUser.update({ where: { id: membership.id }, data: { permissions: rights } });
      await assert.rejects(() => assertStaffPermission(access, "payments")); await assert.rejects(() => assertStaffPermission({ ...access, restaurant: { id: b.id, slug: b.slug, name: b.name } }, "payments"));
      await prisma.restaurantUser.update({ where: { id: membership.id }, data: { role: "RESTAURANT_OWNER" } }); await assertStaffPermission(access, "refunds");
      await prisma.restaurantUser.update({ where: { id: membership.id }, data: { isActive: false } }); await assert.rejects(() => assertStaffPermission(access, "payments"));
    });
  } finally {
    await prisma.posRefund.deleteMany({ where: { restaurantId: { in: restaurants } } });
    await prisma.payment.deleteMany({ where: { restaurantId: { in: restaurants } } });
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurants } } });
    if (actorId) await prisma.user.deleteMany({ where: { id: actorId } }); await prisma.$disconnect();
  }
});
