import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Prisma, type OrderStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { collectPosBill, withPosCollectionTransaction } from "./pos-bills";
import { getPosShiftTotals } from "./pos-shifts";
import { qrCashIntentKey, qrCashReceiptPrefix } from "./qr-cash-bill";
import { summarizeOrderReceipt } from "./order-payment-summary";
import { orderTrackingHref, readTrackedOrder } from "./customer-orders";
import { startOrderPayment } from "./payments/service";
import { handleStaffApi } from "./staff-app/router";
import { issueStaffToken } from "./staff-app/tokens";
import { staffPermissions } from "./staff-permission-options";

test("Public pay-at-restaurant orders clear the same bill with one shift-linked receipt", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "15432");
  assert.match(url.pathname, /test$/);
  const secret = "qr-cash-fixture-only-token-key-for-local-tests";
  const env = { REDIS_URL: "", STAFF_APP_TOKEN_SECRET: secret, ORDER_TRACKING_SECRET: secret };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const marker = `qr-cash-${randomUUID()}`;
  const restaurantIds: string[] = [];
  let planId = "", actorId = "", number = 0;

  try {
    const restaurant = await prisma.restaurant.create({ data: { name: marker, slug: marker, currency: "TOMAN", status: "ACTIVE", orderingMode: "ORDER_ACTIVE", paymentMode: "BOTH" } });
    restaurantIds.push(restaurant.id);
    const other = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-other`, currency: "TOMAN" } });
    restaurantIds.push(other.id);
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    await prisma.subscription.create({ data: { restaurantId: restaurant.id, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 60_000), currentPeriodEnd: new Date(Date.now() + 60_000) } });
    const actor = await prisma.user.create({ data: { name: "Cashier fixture", email: `${marker}@example.invalid`, passwordHash: "fixture-password-hash" } });
    actorId = actor.id;
    const rights = { ...staffPermissions("STAFF", null), pos: false };
    const member = await prisma.restaurantUser.create({ data: { restaurantId: restaurant.id, userId: actor.id, role: "STAFF", permissions: rights } });
    const { accessToken } = issueStaffToken(actor.id, restaurant.id, actor.passwordHash!);

    function create(amount: number, options: { legacy?: boolean; online?: boolean; status?: OrderStatus; currency?: string } = {}) {
      const idempotencyKey = randomUUID();
      return prisma.order.create({ data: {
        restaurantId: restaurant.id, orderNumber: ++number, fulfillmentType: "TAKEAWAY", idempotencyKey, status: options.status ?? "NEW",
        totalInCents: amount, subtotalInCents: amount, currency: restaurant.currency,
        payments: { create: {
          restaurantId: restaurant.id, provider: options.online ? "ZARINPAL" : "CASH", currency: options.currency ?? restaurant.currency,
          providerPaymentId: options.online ? `fixture-online:${idempotencyKey}` : options.legacy ? null : qrCashIntentKey(restaurant.id, idempotencyKey),
          amountInCents: amount, status: "PENDING",
        } },
      } });
    }
    const collect = (orderId: string, method: "CASH" | "CARD", amountInCents?: number, rid = restaurant.id) => withPosCollectionTransaction(tx => collectPosBill(tx, {
      restaurantId: rid, orderId, actorUserId: actor.id, requestId: randomUUID(), method, amountInCents,
    }));
    const api = (segments: string[], body?: Record<string, unknown>) => handleStaffApi(new Request(`http://127.0.0.1:3101/api/staff-app/v1/${segments.join("/")}`, {
      method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }), segments);
    const appCollect = (orderId: string, method: "CASH" | "CARD", amountInCents?: number) => api(["orders", orderId, "payments"], { idempotencyKey: randomUUID(), method, amountInCents });
    const paymentsFor = (id: string) => prisma.payment.findMany({ where: { restaurantId: restaurant.id, orderId: id } });
    const tracking = async (order: { id: string; createdAt: Date }) => {
      const link = new URL(orderTrackingHref(restaurant, order)!, "http://localhost");
      return readTrackedOrder(restaurant.slug, order.id, link.searchParams.get("token")!);
    };

    const cash = await create(185_000, { legacy: true });
    await t.test("an open shift is required and the legacy cash intent still blocks online payment", async () => {
      await assert.rejects(() => collect(cash.id, "CASH"), /شیفت صندوق/);
      await assert.rejects(() => startOrderPayment({ restaurantSlug: restaurant.slug, orderId: cash.id }), { code: "ORDER_PAYMENT_METHOD_CASH" });
      assert.deepEqual((await paymentsFor(cash.id)).map(payment => payment.status), ["PENDING"]);
      assert.equal((await tracking(cash)).paid, 0);
    });

    const shift = await prisma.posShift.create({ data: { restaurantId: restaurant.id, currency: restaurant.currency, openedByUserId: actor.id, openingCashInCents: 50_000 } });
    const legacyPos = await prisma.order.create({ data: { restaurantId: restaurant.id, orderNumber: ++number, totalInCents: 3_400 } });
    const legacyReceipt = await prisma.payment.create({ data: { restaurantId: restaurant.id, orderId: legacyPos.id, provider: "CASH", status: "SUCCEEDED", providerPaymentId: `pos:${legacyPos.id}`, currency: restaurant.currency, amountInCents: 3_400, paidAt: new Date() } });
    const before = await getPosShiftTotals(prisma, shift, new Date());
    assert.equal(before.expectedCash, 53_400);

    await t.test("cash collection closes a legacy QR balance and records the actual cashier and shift", async () => {
      const result = await collect(cash.id, "CASH", 185_000);
      assert.equal(result.changed, true);
      assert.equal(result.remaining, 0);
      const replay = await collect(cash.id, "CARD", 185_000);
      assert.equal(replay.changed, false);
      assert.ok("paymentMethod" in result && "paymentMethod" in replay);
      assert.equal(replay.paymentMethod, "CASH");
      assert.equal(replay.receiptId, result.receiptId);
      const payments = await paymentsFor(cash.id);
      assert.equal(payments.length, 2);
      assert.equal(payments.find(payment => !payment.providerPaymentId)?.status, "CANCELED");
      const receipt = payments.find(payment => payment.status === "SUCCEEDED")!;
      assert.equal(receipt.id, result.receiptId);
      assert.equal(receipt.provider, "CASH");
      assert.equal(receipt.posShiftId, shift.id);
      assert.equal(receipt.receivedByUserId, actor.id);
      assert.equal(receipt.amountInCents, 185_000);
      assert.equal((await tracking(cash)).paid, 185_000);
      assert.equal(await prisma.auditLog.count({ where: { restaurantId: restaurant.id, actorUserId: actor.id, action: "pos.qr_receipt_recorded", entityId: cash.id } }), 1);
      const totals = await getPosShiftTotals(prisma, shift, new Date());
      assert.equal(totals.expectedCash - before.expectedCash, 185_000);
      assert.equal(totals.paymentCount - before.paymentCount, 1);
    });

    await t.test("the authorized staff API lists a QR takeaway bill and records a card receipt", async () => {
      const card = await create(62_000);
      const listed = await api(["orders"]);
      assert.equal(listed.status, 200);
      assert.equal((await listed.json()).orders.find((order: { id: string }) => order.id === card.id).canCollect, true);
      const response = await appCollect(card.id, "CARD", 62_000);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).data.paymentMethod, "CARD");
      const replay = await appCollect(card.id, "CASH", 62_000);
      assert.equal(replay.status, 200);
      const replayBody = await replay.json();
      assert.equal(replayBody.data.changed, false);
      assert.match(replayBody.message, /قبلاً با کارتخوان/);
      const refreshed = await api(["orders"]);
      const order = (await refreshed.json()).orders.find((row: { id: string }) => row.id === card.id);
      assert.equal(order.remainingInCents, 0);
      assert.equal(order.canCollect, false);
      assert.deepEqual(order.qrReceipt, { method: "CARD", currency: "TOMAN", amountInCents: 62_000 });
      const receipt = summarizeOrderReceipt({ ...card, payments: await paymentsFor(card.id) });
      assert.equal(receipt.remaining, 0);
      assert.deepEqual(receipt.totals, [{ currency: "TOMAN", received: 62_000, refunded: 0, net: 62_000 }]);
      assert.deepEqual(receipt.lines.map(line => line.payment.provider), ["CARD"]);
      await assert.rejects(() => startOrderPayment({ restaurantSlug: restaurant.slug, orderId: card.id }), { code: "ORDER_ALREADY_PAID" });
      const totals = await getPosShiftTotals(prisma, shift, new Date());
      assert.equal(totals.expectedCard, 62_000);
      assert.equal(totals.paymentCount - before.paymentCount, 2);
    });

    await t.test("parallel submissions with different methods resolve to one receipt and its recorded method", async () => {
      const order = await create(25_000);
      const results = await Promise.all([collect(order.id, "CASH"), collect(order.id, "CARD")]);
      const [first, second] = results;
      assert.ok("receiptId" in first && "receiptId" in second);
      assert.equal(results.filter(result => result.changed).length, 1);
      assert.equal(first.receiptId, second.receiptId);
      assert.equal(first.paymentMethod, second.paymentMethod);
      assert.equal((await paymentsFor(order.id)).filter(payment => payment.status === "SUCCEEDED").length, 1);
      await assert.rejects(() => prisma.payment.create({ data: {
        restaurantId: restaurant.id, orderId: order.id, provider: first.paymentMethod === "CASH" ? "CARD" : "CASH",
        providerPaymentId: `${qrCashReceiptPrefix}${order.id}`, currency: restaurant.currency, amountInCents: 25_000, status: "SUCCEEDED",
      } }), { code: "P2002" });
      const totals = await getPosShiftTotals(prisma, shift, new Date());
      assert.equal(totals.cashSales + totals.cardSales - before.cashSales, 272_000);
      assert.equal(totals.paymentCount - before.paymentCount, 3);
      const unrelatedShift = await getPosShiftTotals(prisma, { ...shift, id: other.id }, new Date());
      assert.equal(unrelatedShift.paymentCount, 1);
      assert.equal(unrelatedShift.cashSales, legacyReceipt.amountInCents);
    });

    await t.test("a retried serialization failure rolls back the first receipt and its audit record", async () => {
      const order = await create(20_000);
      const input = { restaurantId: restaurant.id, orderId: order.id, actorUserId: actor.id, requestId: randomUUID(), method: "CARD" as const };
      let attempts = 0;
      await withPosCollectionTransaction(async tx => {
        const result = await collectPosBill(tx, input);
        attempts += 1;
        if (attempts === 1) throw new Prisma.PrismaClientKnownRequestError("Fixture serialization conflict", { code: "P2034", clientVersion: Prisma.prismaVersion.client });
        return result;
      });
      assert.equal(attempts, 2);
      assert.equal((await paymentsFor(order.id)).filter(payment => payment.status === "SUCCEEDED").length, 1);
      assert.equal(await prisma.auditLog.count({ where: { restaurantId: restaurant.id, entityId: order.id, action: "pos.qr_receipt_recorded" } }), 1);
    });

    await t.test("partial, canceled, online, cross-tenant and unauthorized submissions make no receipts", async () => {
      const pending = await create(10_000);
      const online = await create(10_000, { online: true });
      const canceled = await create(10_000, { status: "CANCELLED" });
      const differentCurrency = await create(10_000, { currency: "IRR" });
      await assert.rejects(() => collect(pending.id, "CASH", 100));
      await assert.rejects(() => collect(pending.id, "CARD", undefined, other.id));
      await assert.rejects(() => collect(canceled.id, "CASH"));
      await assert.rejects(() => collect(online.id, "CASH"));
      await assert.rejects(() => collect(differentCurrency.id, "CASH"));
      await prisma.restaurantUser.update({ where: { id: member.id }, data: { permissions: { ...rights, payments: false } } });
      assert.equal((await appCollect(pending.id, "CASH")).status, 403);
      for (const order of [pending, online, canceled, differentCurrency]) {
        assert.deepEqual((await paymentsFor(order.id)).map(payment => payment.status), ["PENDING"]);
      }
    });
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.payment.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    if (actorId) await prisma.user.deleteMany({ where: { id: actorId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    await prisma.$disconnect();
  }
});
