import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { OrderStatus } from "@prisma/client";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { prisma } from "./prisma";

test("Order cancellation and actual refunds through management, kitchen, staff app and cashier", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);

  const secret = "cancellation-billing-fixture-secret-not-for-use-outside-tests";
  const env = {
    AUTH_URL: "http://127.0.0.1:3101", AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", STAFF_APP_TOKEN_SECRET: secret,
    ORDER_TRACKING_SECRET: secret, OBSERVABILITY_STORAGE: "memory", REDIS_URL: "", ZARINPAL_MODE: "sandbox", ZARINPAL_MERCHANT_ID: "fixture-refund-only",
  };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const originalFetch = globalThis.fetch;
  const gatewayReceipts = new Map<string, { amount: number; reference: number; checks: number }>();
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://sandbox.zarinpal.com");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.merchant_id, env.ZARINPAL_MERCHANT_ID);
    if (url.pathname.endsWith("/request.json")) {
      const authority = `fixture-order-cancellation-${gatewayReceipts.size + 1}`;
      gatewayReceipts.set(authority, { amount: body.amount, reference: 180_000 + gatewayReceipts.size, checks: 0 });
      return Response.json({ data: { code: 100, authority } });
    }
    assert.ok(url.pathname.endsWith("/verify.json"));
    const receipt = gatewayReceipts.get(body.authority);
    assert.ok(receipt);
    assert.equal(body.amount, receipt.amount);
    return Response.json({ data: { code: ++receipt.checks === 1 ? 100 : 101, ref_id: receipt.reference } });
  };

  const marker = `cancel-qa-${randomUUID()}`;
  const restaurantIds: string[] = [], userIds: string[] = [];
  let planId = "", number = 0;
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, { AfterContext }, { managePosBill }, kitchen, app, tokens, payments, tracking, summary, qr, { getPosShiftTotals }, { staffPermissions }] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("next/dist/server/after/after-context"), import("@/app/dashboard/[restaurantSlug]/pos/bills/actions"), import("@/app/kitchen/actions"),
      import("./staff-app/router"), import("./staff-app/tokens"), import("./payments/service"), import("./customer-orders"),
      import("./order-payment-summary"), import("./qr-cash-bill"), import("./pos-shifts"), import("./staff-permission-options"),
    ]);

    async function request<T>(path: string, fn: () => T | Promise<T>, cookie?: string) {
      const req = new web.NextRequest(`${env.AUTH_URL}${path}`, { method: "POST", headers: cookie ? { cookie } : undefined });
      const reqStore = requestRuntime.createRequestStoreForAPI(req, { pathname: path }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const onClose: (() => void)[] = [], pending: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: task => { pending.push(task); }, onClose: callback => { onClose.push(callback); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: path, route: path, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => workUnit.workUnitAsyncStorage.run(reqStore, fn));
      onClose.forEach(callback => callback());
      await Promise.all(pending);
      return result;
    }

    async function createRestaurant(slug: string) {
      const restaurant = await prisma.restaurant.create({ data: { slug, name: slug, currency: "TOMAN", status: "ACTIVE", orderingMode: "ORDER_ACTIVE", paymentMode: "BOTH" } });
      restaurantIds.push(restaurant.id);
      return restaurant;
    }

    const restaurant = await createRestaurant(marker), other = await createRestaurant(`${marker}-other`);
    const { id: restaurantId, currency, slug } = restaurant;
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 3600_000), currentPeriodEnd: new Date(Date.now() + 3600_000) } });

    async function member(label: string, role: "RESTAURANT_OWNER" | "KITCHEN_STAFF" | "STAFF", refunds?: boolean) {
      const user = await prisma.user.create({ data: { name: label, email: `${marker}-${label}@example.invalid`, passwordHash: "fixture-password-hash" } });
      userIds.push(user.id);
      await prisma.restaurantUser.create({ data: { restaurantId, userId: user.id, role, permissions: refunds ? { ...staffPermissions(role, null), refunds } : undefined } });
      const token = await jwt.encode({ secret, salt: "authjs.session-token", token: { id: user.id } });
      return { user, cookie: `authjs.session-token=${token}`, accessToken: tokens.issueStaffToken(user.id, restaurantId, user.passwordHash!).accessToken };
    }

    const owner = await member("owner", "RESTAURANT_OWNER"), cook = await member("kitchen", "KITCHEN_STAFF");
    const cashier = await member("cashier", "STAFF", true), noRefund = await member("limited", "STAFF");
    const shift = await prisma.posShift.create({ data: { restaurantId, currency, openedByUserId: cashier.user.id, openingCashInCents: 100_000 } });

    async function createBill(type: "POS" | "QR" | "ONLINE", status: OrderStatus = "NEW", amount = 60_000, tenant = restaurantId) {
      const order = await prisma.order.create({ data: {
        restaurantId: tenant, orderNumber: ++number, status, fulfillmentType: "TAKEAWAY", totalInCents: amount, subtotalInCents: amount, currency, idempotencyKey: randomUUID(),
        ...(status === "AWAITING_PAYMENT" ? { onlinePaymentExpiresAt: new Date(Date.now() + 900_000) } : {}),
      } });
      if (type !== "ONLINE") {
        await prisma.payment.create({ data: { restaurantId: tenant, orderId: order.id, currency, amountInCents: amount, status: "PENDING",
          provider: type === "POS" ? "MANUAL" : "CASH", providerPaymentId: type === "POS" ? `pos:${order.id}` : qr.qrCashIntentKey(tenant, order.idempotencyKey!),
        } });
      }
      return order;
    }

    async function reservedStock(orderId: string) {
      const resource = await prisma.inventoryResource.create({ data: { name: "Fixture reservation", restaurantId, currency, quantityMilli: 0 } });
      await prisma.inventoryAllocation.create({ data: { restaurantId, orderId, resourceId: resource.id, quantityMilli: 1_000,
        unitCostInCents: 1_000, costInCents: BigInt(1_000), currency, resourceName: resource.name, unit: resource.unit,
      } });
      return resource.id;
    }

    const form = (orderId: string, fields: Record<string, string>) => {
      const data = new FormData();
      for (const [key, value] of Object.entries({ restaurantSlug: slug, orderId, ...fields })) data.set(key, value);
      return data;
    };
    const management = `/dashboard/${slug}/orders`, board = `/kitchen/${slug}`, bills = `/dashboard/${slug}/pos/bills`;
    const cancel = (path: string, cookie: string, orderId: string, status = "CANCELLED") => request(path, () => kitchen.updateOrderStatus(form(orderId, { status })), cookie);
    const manage = (orderId: string, fields: Record<string, string>, cookie = cashier.cookie) => request(bills, () => managePosBill(form(orderId, fields)), cookie);
    const collect = (orderId: string, method: "CASH" | "CARD", amount: number, partId?: string) => manage(orderId, { operation: "collect", requestId: randomUUID(), method, amount: String(amount), confirmed: "on", ...(partId ? { partId } : {}) });
    const refund = (orderId: string, paymentId: string, fields: Record<string, string>, cookie = cashier.cookie) => manage(orderId, { operation: "refund", paymentId, reason: "fixture transfer confirmed", ...fields }, cookie);
    const appRequest = (segments: string[], method = "GET", body?: unknown) => {
      const path = `/api/staff-app/v1/${segments.join("/")}`;
      return request(path, () => app.handleStaffApi(new Request(`${env.AUTH_URL}${path}${method === "GET" ? "?status=all" : ""}`, {
        method, headers: { Authorization: `Bearer ${owner.accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }), segments));
    };
    const getBill = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { payments: { include: { posRefund: true } } } });
    const queueHas = async (id: string) => Boolean(await prisma.order.findFirst({ where: { id, restaurantId, ...summary.orderRefundReviewFilter(restaurantId) } }));
    const auditCount = (entityId: string, action: string) => prisma.auditLog.count({ where: { restaurantId, entityId, action } });
    const trackingView = async (order: { id: string; createdAt: Date }) => {
      const url = new URL(tracking.orderTrackingHref(restaurant, order)!, env.AUTH_URL);
      return tracking.readTrackedOrder(slug, order.id, url.searchParams.get("token")!);
    };

    await t.test("voiding an unpaid bill restores stock once and never opens a refund", async () => {
      const bill = await createBill("POS", "ACCEPTED");
      const resourceId = await reservedStock(bill.id);
      const fields = { operation: "void", reason: "fixture unpaid cancellation" };
      assert.equal((await manage(bill.id, fields)).success, true);
      assert.equal((await manage(bill.id, fields)).success, true);
      const current = await getBill(bill.id);
      assert.equal(current.status, "CANCELLED");
      assert.equal(current.refundFollowupUserId, null);
      assert.deepEqual(current.payments.map(payment => payment.status), ["CANCELED"]);
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: resourceId } })).quantityMilli, 1_000);
      assert.equal(await prisma.inventoryMovement.count({ where: { orderId: bill.id, kind: "RESTORE" } }), 1);
      assert.equal(await auditCount(bill.id, "pos.bill_voided"), 1);
      assert.equal(await queueHas(bill.id), false);
      assert.equal((await collect(bill.id, "CASH", 60_000)).success, false);

      const otherBill = await createBill("POS", "NEW", 60_000, other.id);
      assert.equal((await manage(otherBill.id, fields)).success, false);
      assert.equal((await cancel(management, owner.cookie, otherBill.id)).errorCode, "NOT_FOUND");
      assert.equal((await getBill(otherBill.id)).status, "NEW");

      const served = await createBill("POS", "SERVED");
      const completed = await createBill("POS", "COMPLETED");
      assert.equal((await manage(served.id, fields)).success, true);
      assert.equal((await manage(completed.id, fields)).success, false);
      assert.equal((await getBill(served.id)).status, "CANCELLED");
      assert.equal((await getBill(completed.id)).status, "COMPLETED");
    });

    await t.test("cash through management and card through the kitchen preserve receipts and one cutoff", async () => {
      const cash = await createBill("POS", "ACCEPTED"), card = await createBill("POS", "PREPARING", 72_000);
      const ingredient = await reservedStock(card.id);
      assert.equal((await collect(cash.id, "CASH", 60_000)).success, true);
      assert.equal((await collect(card.id, "CARD", 72_000)).success, true);
      assert.equal((await cancel(management, owner.cookie, cash.id)).success, true);
      assert.equal((await cancel(board, cook.cookie, card.id)).success, true);
      assert.equal((await cancel(board, cook.cookie, card.id)).success, true);
      for (const [billId, provider] of [[cash.id, "CASH"], [card.id, "CARD"]]) {
        const current = await getBill(billId);
        assert.equal(current.status, "CANCELLED");
        assert.equal(current.refundFollowupUserId, cashier.user.id);
        const receipt = current.payments.find(payment => payment.provider === provider)!;
        assert.equal(receipt.status, "SUCCEEDED");
        assert.equal(receipt.orderReviewReason, "ORDER_CANCELED");
        assert.equal(await queueHas(billId), true);
        assert.equal(await auditCount(billId, "order.status_changed"), 1);
        assert.equal((await collect(billId, "CASH", receipt.amountInCents)).success, false);
      }
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: ingredient } })).quantityMilli, 0);
      assert.equal(await prisma.inventoryMovement.count({ where: { orderId: card.id, kind: "WASTE" } }), 1);
    });

    await t.test("the staff API closes a partly paid split and every collected part stays in the queue", async () => {
      const bill = await createBill("POS", "ACCEPTED", 130_000);
      const parts = [{ label: "First", amountInCents: 40_000 }, { label: "Second", amountInCents: 60_000 }, { label: "Unpaid", amountInCents: 30_000 }];
      assert.equal((await manage(bill.id, { operation: "split", parts: JSON.stringify(parts) })).success, true);
      const saved = await prisma.posBillPart.findMany({ where: { restaurantId, orderId: bill.id } });
      assert.equal((await collect(bill.id, "CASH", 40_000, saved.find(part => part.label === "First")!.id)).success, true);
      assert.equal((await collect(bill.id, "CARD", 60_000, saved.find(part => part.label === "Second")!.id)).success, true);
      assert.equal((await appRequest(["orders", bill.id, "status"], "PATCH", { status: "CANCELLED" })).status, 200);
      const current = await getBill(bill.id);
      assert.equal(current.status, "CANCELLED");
      assert.deepEqual(current.payments.filter(payment => payment.orderReviewReason === "ORDER_CANCELED").map(payment => payment.amountInCents).sort(), [40_000, 60_000]);
      assert.equal(current.payments.find(payment => payment.provider === "MANUAL")?.status, "CANCELED");
      assert.equal(await queueHas(bill.id), true);
      const result = await appRequest(["orders"]);
      assert.equal(result.status, 200);
      const visible = (await result.json()).orders.find((order: { id: string }) => order.id === bill.id);
      assert.equal(visible.refundPending, true);
      assert.equal(visible.canCollect, false);
      assert.equal(visible.receivedInCents, 100_000);
      assert.equal(visible.remainingInCents, 0);
      assert.equal((await appRequest(["orders", bill.id, "payments"], "POST", { idempotencyKey: randomUUID(), method: "CARD", amountInCents: 30_000 })).status, 409);
    });

    await t.test("a QR card receipt can be repaid in cash exactly once and the right drawer changes", async () => {
      const bill = await createBill("QR", "NEW", 35_000);
      assert.equal((await collect(bill.id, "CARD", 35_000)).success, true);
      assert.equal((await cancel(board, cook.cookie, bill.id, "REJECTED")).success, true);
      const receipt = (await getBill(bill.id)).payments.find(payment => payment.provider === "CARD")!;
      assert.equal(receipt.posShiftId, shift.id);
      assert.equal((await collect(bill.id, "CASH", 35_000)).success, false);
      assert.equal((await trackingView(bill)).paymentReviewRequired, true);
      const before = await getPosShiftTotals(prisma, shift, new Date());
      const attempts = await Promise.all([
        refund(bill.id, receipt.id, { refundMethod: "CASH", confirmed: "on" }),
        refund(bill.id, receipt.id, { refundMethod: "CASH", confirmed: "on" }),
      ]);
      assert.ok(attempts.every(response => response.success), attempts.map(response => response.message).join(" | "));
      const after = await getPosShiftTotals(prisma, shift, new Date());
      assert.equal(after.expectedCash - before.expectedCash, -35_000);
      assert.equal(after.expectedCard, before.expectedCard);
      assert.equal(await auditCount(bill.id, "pos.receipt_refunded"), 1);
      assert.equal(await prisma.posRefund.count({ where: { restaurantId, paymentId: receipt.id } }), 1);
      assert.equal(await queueHas(bill.id), false);
      const guest = await trackingView(bill);
      assert.equal(guest.refunded, 35_000);
      assert.equal(guest.paymentReviewRequired, false);
    });

    await t.test("a verified online receipt needs an authorized affirmative manual return and keeps both methods", async () => {
      const bill = await createBill("ONLINE", "AWAITING_PAYMENT", 85_000);
      const bank = await payments.startOrderPayment({ orderId: bill.id, restaurantSlug: slug });
      assert.equal((await request("/api/payments/webhook", () => payments.verifyAndFinalizePayment(bank.authority))).success, true);
      assert.equal((await getBill(bill.id)).status, "NEW");
      assert.equal((await cancel(management, owner.cookie, bill.id)).success, true);
      assert.equal(await queueHas(bill.id), true);
      assert.equal((await trackingView(bill)).paid, 85_000);
      const fields = { refundMethod: "BANK_TRANSFER" };
      assert.equal((await refund(bill.id, bank.paymentId, fields)).success, false);
      assert.equal((await refund(bill.id, bank.paymentId, { confirmed: "on" })).success, false);
      assert.equal((await refund(bill.id, bank.paymentId, { ...fields, confirmed: "on" }, noRefund.cookie)).success, false);
      assert.equal((await getBill(bill.id)).payments[0].status, "SUCCEEDED");
      const before = await getPosShiftTotals(prisma, shift, new Date());
      const result = await refund(bill.id, bank.paymentId, { ...fields, confirmed: "on" });
      assert.equal(result.success, true, result.message);
      const repeat = await refund(bill.id, bank.paymentId, { refundMethod: "CASH", confirmed: "on" });
      assert.equal(repeat.success, true);
      assert.match(repeat.message, /انتقال بانکی/);
      const entry = (await getBill(bill.id)).payments[0];
      assert.equal(entry.status, "REFUNDED");
      assert.equal(entry.orderReviewReason, "ORDER_CANCELED");
      assert.equal(entry.provider, "ZARINPAL");
      assert.equal(entry.providerTransactionId, String(gatewayReceipts.get(bank.authority)!.reference));
      assert.deepEqual(entry.posRefund && { actor: entry.posRefund.actorUserId, method: entry.posRefund.refundMethod, provider: entry.posRefund.provider, amount: entry.posRefund.amountInCents, currency: entry.posRefund.currency },
        { actor: cashier.user.id, method: "BANK_TRANSFER", provider: "ZARINPAL", amount: 85_000, currency });
      const checks = gatewayReceipts.get(bank.authority)!.checks;
      const secondBankReturn = await request("/api/payments/webhook", () => payments.verifyAndFinalizePayment(bank.authority));
      assert.equal(secondBankReturn.paymentId, bank.paymentId);
      assert.equal(gatewayReceipts.get(bank.authority)!.checks, checks);
      assert.equal((await getBill(bill.id)).payments[0].status, "REFUNDED");
      assert.equal(await auditCount(bill.id, "pos.receipt_refunded"), 1);
      const after = await getPosShiftTotals(prisma, shift, new Date());
      assert.equal(after.expectedCash, before.expectedCash);
      assert.equal(after.expectedCard, before.expectedCard);
    });

    await t.test("a held legacy bank attempt and a legacy paid canceled order both reach cashier follow-up", async () => {
      const bill = await createBill("ONLINE", "NEW", 95_000);
      const bank = await payments.startOrderPayment({ orderId: bill.id, restaurantSlug: slug });
      assert.equal((await cancel(board, cook.cookie, bill.id, "REJECTED")).success, true);
      assert.equal((await getBill(bill.id)).payments[0].status, "CANCELED");
      assert.equal(await queueHas(bill.id), false);
      const reconciliation = await request("/api/payments/reconcile", () => payments.reconcilePaymentById(bank.paymentId, payments.paymentResultAccessToken(bank.paymentId)));
      assert.equal(reconciliation.status, "SUCCEEDED");
      const current = await getBill(bill.id);
      assert.equal(current.status, "REJECTED");
      assert.equal(current.payments[0].orderReviewReason, "ORDER_CANCELED");
      assert.equal(current.refundFollowupUserId, cashier.user.id);
      assert.equal(await queueHas(bill.id), true);

      const legacy = await createBill("ONLINE", "CANCELLED", 42_000);
      await prisma.payment.create({ data: { restaurantId, orderId: legacy.id, currency, amountInCents: 42_000, status: "SUCCEEDED", provider: "ZARINPAL" } });
      assert.equal(await queueHas(legacy.id), true);
      assert.equal((await trackingView(legacy)).paymentReviewRequired, true);
    });

    await t.test("overlapping collection and cancellation leave a closed order with either one recorded receipt to refund or none", async () => {
      const bill = await createBill("POS", "ACCEPTED", 48_000);
      const [receiptResult, cancellation] = await Promise.all([
        collect(bill.id, "CARD", 48_000), cancel(management, owner.cookie, bill.id),
      ]);
      assert.equal(cancellation.success, true);
      const current = await getBill(bill.id);
      assert.equal(current.status, "CANCELLED");
      const confirmed = current.payments.filter(payment => payment.status === "SUCCEEDED");
      assert.equal(confirmed.length, receiptResult.success ? 1 : 0);
      assert.equal(await queueHas(bill.id), receiptResult.success);
      assert.ok(confirmed.every(payment => payment.orderReviewReason === "ORDER_CANCELED"));
      assert.equal((await collect(bill.id, "CASH", 48_000)).success, false);
    });
  } finally {
    globalThis.fetch = originalFetch;
    await prisma.posRefund.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
    await prisma.payment.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
