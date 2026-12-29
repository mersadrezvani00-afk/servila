import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { prisma } from "./prisma";

test("Online order holds, verified admission, expiration and cashier follow-up", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const secret = "online-order-local-fixture-only-key-long-enough";
  const env = {
    AUTH_URL: "http://127.0.0.1:3101", AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", ORDER_TRACKING_SECRET: secret, STAFF_APP_TOKEN_SECRET: secret,
    OPERATIONS_CRON_SECRET: secret, OBSERVABILITY_STORAGE: "postgres", REDIS_URL: "", ZARINPAL_MODE: "sandbox", ZARINPAL_MERCHANT_ID: "local-mock-merchant-id",
  };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);

  const originalFetch = globalThis.fetch;
  const attempts = new Map<string, { amount: number; paid: boolean; verifyCount: number; reference: number; callbackUrl: string }>();
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://sandbox.zarinpal.com");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.merchant_id, env.ZARINPAL_MERCHANT_ID);
    if (url.pathname.endsWith("/request.json")) {
      const authority = `fixture-authority-${attempts.size + 1}`;
      attempts.set(authority, { amount: body.amount, paid: false, verifyCount: 0, reference: 10000 + attempts.size, callbackUrl: body.callback_url });
      return Response.json({ data: { code: 100, authority } });
    }
    assert.ok(url.pathname.endsWith("/verify.json"));
    const charge = attempts.get(body.authority);
    assert.ok(charge);
    assert.equal(body.amount, charge.amount);
    if (!charge.paid) return Response.json({ data: { code: -51 } });
    return Response.json({ data: { code: ++charge.verifyCount === 1 ? 100 : 101, ref_id: charge.reference } });
  };

  const marker = `online-qa-${randomUUID()}`;
  let restaurantId = "", ownerId = "", planId = "", unsubscribe: (() => void) | undefined;
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, { AfterContext }, publicActions, payments, recovery, webhook, operations, tracking, realtime, orderData, kitchen, app, tokens, customerAuth] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("next/dist/server/after/after-context"), import("@/app/m/[restaurantSlug]/[menuSlug]/actions"), import("./payments/service"),
      import("./payments/recovery"), import("@/app/api/payments/webhook/route"), import("@/app/api/cron/operations/route"), import("./customer-orders"),
      import("./realtime"), import("@/app/dashboard/[restaurantSlug]/orders/order-data"), import("@/app/kitchen/actions"),
      import("./staff-app/router"), import("./staff-app/tokens"), import("./customer-auth"),
    ]);
    const request = async <T>(path: string, fn: (req: InstanceType<typeof web.NextRequest>) => T | Promise<T>, options: { method?: string; headers?: HeadersInit } = {}) => {
      const req = new web.NextRequest(`${env.AUTH_URL}${path}`, options);
      const pathname = new URL(req.url).pathname;
      const reqStore = requestRuntime.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const closes: (() => void)[] = [], tasks: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: task => { tasks.push(task); }, onClose: close => { closes.push(close); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => workUnit.workUnitAsyncStorage.run(reqStore, () => fn(req)));
      for (const close of closes) close();
      await Promise.all(tasks);
      return result;
    };
    const restaurant = await prisma.restaurant.create({ data: {
      name: marker, slug: marker, status: "ACTIVE", orderingMode: "ORDER_ACTIVE", orderMode: "HYBRID", paymentMode: "BOTH", currency: "TOMAN",
      takeawayEnabled: true, customerAccountEnabled: true, timezone: "Asia/Tehran",
    } });
    restaurantId = restaurant.id;
    const owner = await prisma.user.create({ data: { email: `${marker}@example.invalid`, passwordHash: "fixture-password-hash" } });
    ownerId = owner.id;
    await prisma.restaurantUser.create({ data: { restaurantId, userId: owner.id, role: "RESTAURANT_OWNER" } });
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 500_000, currency: "TOMAN" } });
    planId = plan.id;
    const subscription = await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 60_000) } });
    const category = await prisma.category.create({ data: { restaurantId, name: "Fixture menu", slug: "fixture" } });
    const customer = await prisma.customerAccount.create({ data: { restaurantId, phone: "09120000000" } });
    const customerToken = randomBytes(32).toString("hex");
    await prisma.customerSession.create({ data: { restaurantId, customerId: customer.id, tokenHash: customerAuth.tokenDigest(customerToken), expiresAt: new Date(Date.now() + 3600_000) } });
    const customerCookie = `${customerAuth.customerCookieName(restaurantId)}=${customerToken}`;
    const ownerJwt = await jwt.encode({ secret, salt: "mizino.session-token", token: { id: owner.id, role: "USER" } });
    const ownerCookie = `mizino.session-token=${ownerJwt}`;
    const { accessToken } = tokens.issueStaffToken(owner.id, restaurantId, owner.passwordHash!);
    const events: { type: string; entityId: string }[] = [];
    unsubscribe = await realtime.subscribeToRestaurantEvents(restaurantId, event => events.push(event));

    async function stockItem(name: string) {
      const resource = await prisma.inventoryResource.create({ data: { restaurantId, name, currency: restaurant.currency, quantityMilli: 1_000 } });
      const item = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, slug: name, name, priceInCents: 125_000, inventoryRecipe: { base: [{ resourceId: resource.id, quantityMilli: 1_000 }], options: [] } } });
      return { item, resource };
    }
    const quantity = async (resourceId: string) => (await prisma.inventoryResource.findUniqueOrThrow({ where: { id: resourceId } })).quantityMilli;
    const order = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { payments: true } });
    const award = (value: number) => prisma.customerReward.create({ data: { restaurantId, customerId: customer.id, sourceKey: randomUUID(), title: "Fixture reward", kind: "FIXED", value, currency: restaurant.currency, expiresAt: new Date(Date.now() + 3600_000) } });
    let ip = 1;
    const checkout = async (itemId: string, options: { method?: "CASH" | "ONLINE"; key?: string; rewardId?: string } = {}) => {
      const form = new FormData();
      form.set("restaurantSlug", restaurant.slug);
      form.set("paymentMethod", options.method ?? "ONLINE");
      form.set("fulfillmentType", "TAKEAWAY");
      form.set("idempotencyKey", options.key ?? randomUUID());
      form.set("customerRewardId", options.rewardId ?? "");
      form.set("cart", JSON.stringify([{ id: itemId, quantity: 1, selections: [] }]));
      const result = await request(`/m/${restaurant.slug}/main`, () => publicActions.createTableOrder({ success: false, message: "" }, form), {
        method: "POST", headers: { ...(options.rewardId ? { cookie: customerCookie } : {}), "x-forwarded-for": `198.51.100.${ip++}` },
      });
      assert.ok(result.success && result.data, `${result.errorCode ?? ""} ${result.message}`);
      return result.data;
    };
    const start = (orderId: string) => payments.startOrderPayment({ orderId, restaurantSlug: restaurant.slug });
    const expireAt = (id: string) => prisma.order.update({ where: { id }, data: { onlinePaymentExpiresAt: new Date(Date.now() - 500) } });
    const expire = () => recovery.expireStalePayments({ restaurantId });
    const approve = (authority: string) => { attempts.get(authority)!.paid = true; };
    const verify = (authority: string) => request("/api/payments/webhook", () => payments.verifyAndFinalizePayment(authority));
    const bankReturn = (authority: string) => {
      const callbackUrl = new URL(attempts.get(authority)!.callbackUrl);
      callbackUrl.searchParams.set("Authority", authority);
      callbackUrl.searchParams.set("Status", "OK");
      return request(callbackUrl.pathname + callbackUrl.search, req => webhook.GET(req, undefined));
    };
    const board = () => request(`/kitchen/${restaurant.slug}`, () => orderData.getKitchenOrders(restaurant.slug), { headers: { cookie: ownerCookie } });
    const companion = async (status: "all" | "active") => {
      const response = await app.handleStaffApi(new Request(`${env.AUTH_URL}/api/staff-app/v1/orders?status=${status}`, { headers: { Authorization: `Bearer ${accessToken}` } }), ["orders"]);
      assert.equal(response.status, 200);
      return (await response.json()).orders as { id: string }[];
    };

    await t.test("reservation gateway replays keep late and cancelled deposits in review until a single refund",async()=>{
      const {settleDeposit}=await import("./deposit-settlement");
      const startsAt=new Date(Date.now()+3600000), endsAt=new Date(Date.now()+7200000);
      for(const outcome of ["CONFIRMED","CANCELLED","EXPIRED"] as const) {
        const table=await prisma.table.create({data:{restaurantId,code:outcome,name:"رزرو "+outcome}});
        const row=await prisma.reservation.create({data:{restaurantId,tableId:table.id,guestName:"مهمان",guestPhone:"09120000002",partySize:1,startsAt,endsAt,blocksUntil:endsAt,cancelUntil:startsAt,deposit:50000,currency:"TOMAN",status:"HELD",holdUntil:new Date(Date.now()+600000)}});
        await request("/reservations",()=>payments.startReservationPayment(restaurantId,row.id));
        const receipt=await prisma.payment.findUniqueOrThrow({where:{reservationId:row.id}});
        assert.equal(attempts.get(receipt.providerPaymentId!)!.amount,500000);
        if(outcome!=="CONFIRMED") await prisma.reservation.update({where:{id:row.id},data:outcome==="CANCELLED"?{status:"CANCELLED"}:{holdUntil:new Date(0)}});
        approve(receipt.providerPaymentId!);
        await verify(receipt.providerPaymentId!);
        await verify(receipt.providerPaymentId!);
        const saved=await prisma.reservation.findUniqueOrThrow({where:{id:row.id}});
        assert.equal(saved.status,outcome);
        assert.equal(saved.paymentReview,outcome!=="CONFIRMED");
        if(outcome==="CONFIRMED")continue;
        const input={restaurantId,reservationId:row.id,actorUserId:owner.id,orderNumber:null,reference:"TEST-"+row.id};
        const results=await Promise.allSettled([settleDeposit(input),settleDeposit(input)]);
        assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
        await verify(receipt.providerPaymentId!);
        assert.equal((await prisma.payment.findUniqueOrThrow({where:{id:receipt.id}})).status,"REFUNDED");
        assert.equal((await prisma.reservation.findUniqueOrThrow({where:{id:row.id}})).paymentReview,false);
      }
    });

    await t.test("checkout reserves once, stays outside staff queues, and enters once after a verified return", async () => {
      const { item, resource } = await stockItem("timely");
      const key = randomUUID();
      const created = await checkout(item.id, { key });
      const awaiting = await order(created.orderId);
      assert.equal(awaiting.status, "AWAITING_PAYMENT");
      assert.equal(awaiting.payments.length, 0);
      assert.equal(await quantity(resource.id), 0);
      assert.ok(awaiting.onlinePaymentExpiresAt!.valueOf() - awaiting.createdAt.valueOf() > 897_000);
      assert.equal((await checkout(item.id, { key })).orderId, awaiting.id);
      assert.equal(await prisma.inventoryAllocation.count({ where: { orderId: awaiting.id } }), 1);
      assert.equal(events.filter(event => event.entityId === awaiting.id).length, 0);
      assert.ok((await board()).orders.every(row => row.id !== awaiting.id));
      assert.ok((await companion("active")).every(row => row.id !== awaiting.id));
      assert.ok((await companion("all")).every(row => row.id !== awaiting.id));
      const change = new FormData();
      change.set("restaurantSlug", restaurant.slug);
      change.set("orderId", awaiting.id);
      change.set("status", "ACCEPTED");
      const attempted = await request(`/kitchen/${restaurant.slug}`, () => kitchen.updateOrderStatus(change), { method: "POST", headers: { cookie: ownerCookie } });
      assert.equal(attempted.errorCode, "INVALID_TRANSITION");

      const rejected = await start(awaiting.id);
      assert.equal((await verify(rejected.authority)).success, false);
      assert.equal((await order(awaiting.id)).status, "AWAITING_PAYMENT");
      const gateway = await start(awaiting.id);
      assert.equal((await start(awaiting.id)).paymentId, gateway.paymentId);
      assert.equal(attempts.get(gateway.authority)!.amount, 1_250_000);
      approve(gateway.authority);
      const callbacks = await Promise.all([bankReturn(gateway.authority), bankReturn(gateway.authority)]);
      assert.ok(callbacks.every(response => response.status === 307));
      const completed = await order(awaiting.id);
      assert.equal(completed.status, "NEW");
      assert.equal(completed.payments.filter(payment => payment.status === "SUCCEEDED").length, 1);
      assert.equal(events.filter(event => event.entityId === awaiting.id && event.type === "order.created").length, 1);
      assert.equal(await quantity(resource.id), 0);
      assert.ok((await board()).orders.some(row => row.id === awaiting.id));
      assert.ok((await companion("active")).some(row => row.id === awaiting.id));
      assert.equal((await checkout(item.id, { key })).canStartOnlinePayment, false);
    });

    await t.test("the scheduled job closes an order with no payment row and restores stock and reward once", async () => {
      const { item, resource } = await stockItem("abandoned");
      const reward = await award(20_000);
      const created = await checkout(item.id, { rewardId: reward.id });
      assert.equal((await prisma.customerReward.findUniqueOrThrow({ where: { id: reward.id } })).orderId, created.orderId);
      await expireAt(created.orderId);
      const response = await request("/api/cron/operations", operations.POST, { method: "POST", headers: { Authorization: `Bearer ${secret}` } });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).expiredOrders, 1);
      const expired = await order(created.orderId);
      assert.equal(expired.status, "CANCELLED");
      assert.ok(expired.onlinePaymentExpiredAt);
      assert.equal(expired.payments.length, 0);
      assert.equal((await expire()).expiredOrders, 0);
      assert.equal(await quantity(resource.id), 1_000);
      assert.equal(await prisma.inventoryMovement.count({ where: { orderId: expired.id, kind: "RESTORE" } }), 1);
      const restored = await prisma.customerReward.findUniqueOrThrow({ where: { id: reward.id } });
      assert.equal(restored.status, "ISSUED");
      assert.equal(restored.orderId, null);
      assert.equal(await prisma.customerRewardEvent.count({ where: { rewardId: reward.id, eventType: "RESTORED" } }), 1);
      await assert.rejects(() => start(expired.id), { code: "ORDER_PAYMENT_EXPIRED" });
    });

    await t.test("late confirmed money is visible after the stock was sold again", async () => {
      const { item, resource } = await stockItem("late");
      const created = await checkout(item.id);
      const gateway = await start(created.orderId);
      await expireAt(created.orderId);
      const released = await expire();
      assert.equal(released.expiredOrders, 1);
      assert.equal(released.expiredCount, 1);
      const cash = await checkout(item.id, { method: "CASH" });
      assert.equal((await order(cash.orderId)).payments[0]?.provider, "CASH");
      assert.equal((await order(cash.orderId)).status, "NEW");
      assert.equal(await quantity(resource.id), 0);
      approve(gateway.authority);
      const recovered = await request("/api/payments/reconcile", () => payments.reconcilePaymentById(gateway.paymentId, payments.paymentResultAccessToken(gateway.paymentId)));
      assert.equal(recovered.status, "SUCCEEDED");
      const late = await order(created.orderId);
      assert.equal(late.status, "CANCELLED");
      assert.equal(late.payments[0]?.orderReviewReason, "LATE");
      assert.equal(late.payments[0]?.providerTransactionId, String(attempts.get(gateway.authority)!.reference));
      assert.equal(await prisma.payment.count({ where: { restaurantId, orderId: late.id, orderReviewReason: { not: null }, status: "SUCCEEDED" } }), 1);
      assert.equal(await quantity(resource.id), 0);
      assert.ok((await board()).orders.every(row => row.id !== late.id));
      const link = new URL(tracking.orderTrackingHref(restaurant, late)!, env.AUTH_URL);
      const guest = await tracking.readTrackedOrder(restaurant.slug, late.id, link.searchParams.get("token")!);
      assert.equal(guest.onlinePaymentExpired, true);
      assert.equal(guest.paymentReviewRequired, true);
      assert.equal(guest.paid, 125_000);
      await assert.rejects(() => start(late.id), { code: "ORDER_ALREADY_PAID" });
    });

    await t.test("expiry overlapping verification releases the reservation at most once", async () => {
      const { item, resource } = await stockItem("race");
      const created = await checkout(item.id);
      const gateway = await start(created.orderId);
      await expireAt(created.orderId);
      approve(gateway.authority);
      await Promise.all([expire(), verify(gateway.authority)]);
      const final = await order(created.orderId);
      assert.equal(final.status, "CANCELLED");
      assert.equal(final.payments[0]?.status, "SUCCEEDED");
      assert.equal(final.payments[0]?.orderReviewReason, "LATE");
      assert.equal(await quantity(resource.id), 1_000);
      assert.equal(await prisma.inventoryMovement.count({ where: { orderId: final.id, kind: "RESTORE" } }), 1);
      assert.equal(events.filter(event => event.entityId === final.id && event.type === "order.created").length, 0);
    });

    await t.test("two distinct verified charges keep one kitchen admission and flag the excess receipt", async () => {
      const { item } = await stockItem("duplicate");
      const created = await checkout(item.id);
      const old = await start(created.orderId);
      await prisma.payment.update({ where: { id: old.paymentId }, data: { status: "CANCELED" } });
      const next = await start(created.orderId);
      approve(old.authority);
      approve(next.authority);
      await verify(next.authority);
      await verify(old.authority);
      const final = await order(created.orderId);
      assert.equal(final.status, "NEW");
      assert.equal(final.payments.filter(payment => payment.status === "SUCCEEDED").length, 2);
      assert.equal(final.payments.find(payment => payment.id === old.paymentId)?.orderReviewReason, "DUPLICATE");
      assert.equal(events.filter(event => event.entityId === final.id && event.type === "order.created").length, 1);
    });

    await t.test("zero-balance, historical online orders and subscription recovery keep their existing rules", async () => {
      const { item } = await stockItem("reward-zero");
      const reward = await award(125_000);
      const gatewayCount = attempts.size;
      const created = await checkout(item.id, { rewardId: reward.id });
      const zero = await order(created.orderId);
      assert.equal(zero.status, "NEW");
      assert.equal(zero.onlinePaymentExpiresAt, null);
      assert.equal(zero.payments[0]?.amountInCents, 0);
      assert.equal(zero.payments[0]?.provider, "MANUAL");
      assert.equal(attempts.size, gatewayCount);

      const historical = await prisma.order.create({ data: { restaurantId, orderNumber: 1000, status: "PREPARING", totalInCents: 125_000, currency: restaurant.currency } });
      const old = await start(historical.id);
      await prisma.payment.update({ where: { id: old.paymentId }, data: { createdAt: new Date(Date.now() - 20 * 60_000) } });
      assert.equal((await expire()).expiredOrders, 0);
      assert.equal((await order(historical.id)).status, "PREPARING");
      approve(old.authority);
      await verify(old.authority);
      assert.equal((await order(historical.id)).payments[0]?.orderReviewReason, null);

      const renewal = await payments.startSubscriptionPayment({ planId, restaurantId });
      await prisma.payment.update({ where: { id: renewal.paymentId }, data: { createdAt: new Date(Date.now() - 20 * 60_000) } });
      assert.equal((await expire()).expiredCount, 1);
      approve(renewal.authority);
      assert.equal((await verify(renewal.authority)).flow, "subscription");
      const activeRenewal = await prisma.payment.findUniqueOrThrow({ where: { id: renewal.paymentId }, include: { subscription: true } });
      assert.equal(activeRenewal.subscription?.status, "ACTIVE");
      assert.equal(activeRenewal.orderReviewReason, null);
      assert.equal((await prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } })).status, "CANCELLED");
    });

    await t.test("guest cash checkout confirmation and rate-limited retry use Persian guidance", async () => {
      const { item } = await stockItem("guest-checkout-copy");
      const key = randomUUID(), form = new FormData();
      for (const [name, value] of Object.entries({ restaurantSlug: restaurant.slug, idempotencyKey: key, paymentMethod: "CASH", fulfillmentType: "TAKEAWAY", cart: JSON.stringify([{ id: item.id, quantity: 1 }]) })) form.set(name, value);
      const place = () => request(`/m/${restaurant.slug}/main`, () => publicActions.createTableOrder({ success: false, message: "" }, form), { method: "POST", headers: { "x-forwarded-for": "203.0.113.88" } });
      const initial = await place();
      assert.equal(initial.success, true);
      assert.match(initial.message, /به آشپزخانه ارسال شد/);
      assert.doesNotMatch(initial.message, /Order/);
      for (let attempt = 1; attempt < 8; attempt++) assert.equal((await place()).data?.orderId, initial.data?.orderId);
      const limited = await place();
      assert.equal(limited.errorCode, "RATE_LIMITED");
      assert.match(limited.message, /صبر کنید/);
      assert.equal(await prisma.order.count({ where: { restaurantId, idempotencyKey: key } }), 1);
    });
  } finally {
    unsubscribe?.();
    globalThis.fetch = originalFetch;
    if (restaurantId) {
      await prisma.payment.deleteMany({ where: { restaurantId } });
      await prisma.restaurant.deleteMany({ where: { id: restaurantId } });
    }
    if (ownerId) await prisma.user.deleteMany({ where: { id: ownerId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
