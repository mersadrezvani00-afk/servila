import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { inventoryDay } from "./inventory-options";
import { prisma } from "./prisma";
import { defaultRestaurantOperations } from "./restaurant-operation-options";

test("local takeaway capacity, booking, expiration, and kitchen release use the actual order entry points", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "takeaway-slot-fixture-only-order-and-session-key";
  const env = { AUTH_URL: origin, AUTH_SECRET: secret, ORDER_TRACKING_SECRET: secret, AUTH_TRUST_HOST: "true", REDIS_URL: "", OBSERVABILITY_STORAGE: "memory" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const slug = `takeaway-slot-${randomUUID()}`;
  const restaurantIds: string[] = [];
  let userId = "", planId = "";
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, store, work, unit, { AfterContext }, actions, checkout, orderData, kitchen, slots, tracking, { releaseOnlineOrderHold }, { lateOrderWhere }] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-async-storage.external"), import("next/dist/server/app-render/work-unit-async-storage.external"),
      import("next/dist/server/after/after-context"), import("@/app/dashboard/[restaurantSlug]/operations/takeaway-actions"),
      import("@/app/m/[restaurantSlug]/[menuSlug]/actions"), import("@/app/dashboard/[restaurantSlug]/orders/order-data"), import("@/app/kitchen/actions"),
      import("./takeaway-slots"), import("./customer-orders"), import("./payments/order-hold"), import("./restaurant-followup"),
    ]);
    const restaurant = await prisma.restaurant.create({ data: {
      name: "رستوران آزمایشی", slug, timezone: "UTC", currency: "TOMAN",
      status: "ACTIVE", orderingMode: "ORDER_ACTIVE", orderMode: "OPEN", paymentMode: "BOTH", takeawayEnabled: true,
    } });
    const restaurantId = restaurant.id;
    restaurantIds.push(restaurantId);
    const foreign = await prisma.restaurant.create({ data: { name: "رستوران آزمایشی دیگر", slug: `${slug}-foreign` } });
    restaurantIds.push(foreign.id);
    const user = await prisma.user.create({ data: { email: `${slug}@example.invalid` } });
    userId = user.id;
    await prisma.restaurantUser.create({ data: { restaurantId, userId, role: "RESTAURANT_OWNER" } });
    const plan = await prisma.subscriptionPlan.create({ data: { slug, name: slug, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    const now = Date.now(), at = (ms: number) => new Date(now + ms);
    const tomorrow = at(86_400_000).toISOString().slice(0, 10);
    await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: at(-60_000), currentPeriodEnd: at(3_600_000) } });
    const category = await prisma.category.create({ data: { restaurantId, slug: "food", name: "خوراک‌های آزمایشی" } });
    const item = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, slug: "test", name: "خوراک آزمایشی", priceInCents: 125_000 } });
    const cookie = `mizino.session-token=${await jwt.encode({ secret, salt: "mizino.session-token", token: { id: userId } })}`;
    let calls = 0;
    async function request<T>(route: string, run: () => T | Promise<T>, auth = false) {
      const req = new web.NextRequest(`${origin}${route}`, {
        headers: { host: "127.0.0.1:3101", cookie: auth ? cookie : "", "x-forwarded-for": `192.0.2.${++calls}` },
      });
      const pathname = req.nextUrl.pathname;
      const requestStore = store.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const closes: (() => void)[] = [], pending: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: task => { pending.push(task); }, onClose: close => { closes.push(close); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {}, afterContext } as WorkStore;
      const response = await work.workAsyncStorage.run(workStore, () => unit.workUnitAsyncStorage.run(requestStore, run));
      closes.forEach(close => close());
      await Promise.all(pending);
      return response;
    }
    const form = (data: Record<string, string>) => {
      const value = new FormData();
      for (const [key, text] of Object.entries(data)) value.set(key, text);
      return value;
    };
    const create = (start: string, end: string, capacity = 1, target = slug, date = tomorrow) =>
      request(`/dashboard/${target}/operations`, () => actions.createTakeawaySlot(
        form({ restaurantSlug: target, date, start, end, capacity: String(capacity), prepMinutes: "30" })), true);
    const edit = (slotId: string, capacity: number, active = true) =>
      request(`/dashboard/${slug}/operations`, () => actions.updateTakeawaySlot(
        form({ restaurantSlug: slug, slotId, capacity: String(capacity), ...(active ? { active: "on" } : {}) })), true);
    const place = (slotId?: string, key: string = randomUUID(), paymentMethod = "CASH", itemId = item.id, fulfillmentType = "TAKEAWAY") =>
      request(`/m/${slug}/main`, () => checkout.createTableOrder({ success: false, message: "" }, form({
        restaurantSlug: slug, fulfillmentType, paymentMethod, idempotencyKey: key, takeawaySlotId: slotId ?? "",
        cart: JSON.stringify([{ id: itemId, quantity: 1, selections: [] }]),
      })));
    const recover = (slotId: string, idempotencyKey: string) => request(`/m/${slug}/main`, () =>
      checkout.recoverTableOrder({ restaurantSlug: slug, fulfillmentType: "TAKEAWAY", tableCode: "", tableSessionId: "", takeawaySlotId: slotId, idempotencyKey }));
    const transition = (orderId: string, status: string) => request(`/kitchen/${slug}`, () => kitchen.updateOrderStatus(form({ restaurantSlug: slug, orderId, status })), true);
    const queue = (time: Date) => request(`/kitchen/${slug}`, () => orderData.getKitchenOrders(slug, time), true);
    const record = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
    let primary = "", secondary = "", release = new Date(), replacementOrderId = "";
    const publicSlots = () => slots.publicTakeawaySlots(restaurantId);

    await t.test("owner creates nonoverlapping local slots and foreign access is denied", async () => {
      const first = await create("17:00", "17:30");
      assert.ok(first.success, first.message);
      assert.equal((await create("17:15", "17:45")).success, false);
      assert.equal((await create("17:30", "18:00")).success, true);
      assert.equal((await create("17:00", "17:30", 1, foreign.slug)).success, false);
      const available = await publicSlots();
      assert.equal(available.length, 2);
      assert.equal(available[0].startsAt, `${tomorrow}T17:00:00.000Z`);
      assert.equal(available[0].timeZone, "UTC");
      primary = available[0].id;
      secondary = available[1].id;
      release = new Date(`${tomorrow}T16:30:00.000Z`);
      const foreignSlot = await prisma.takeawaySlot.create({ data: { restaurantId: foreign.id, startsAt: at(7_200_000),
        endsAt: at(10_800_000), kitchenReleaseAt: at(3_600_000), timeZone: "UTC", capacity: 1 } });
      assert.equal((await place(foreignSlot.id)).errorCode, "ORD_250");
      assert.equal((await place(primary, randomUUID(), "CASH", item.id, "DINE_IN")).errorCode, "ORD_250");
    });

    await t.test("parallel last-place requests, matching replay, conflict, cancellation and reopening preserve capacity", async () => {
      const keys = [randomUUID(), randomUUID()];
      const attempts = await Promise.all(keys.map(key => place(primary, key)));
      const won = attempts.findIndex(result => result.success);
      assert.notEqual(won, -1);
      assert.equal(attempts[1 - won].errorCode, "ORD_250");
      const order = attempts[won].data!;
      assert.equal((await record(order.orderId)).takeawaySlotId, primary);
      assert.deepEqual((await record(order.orderId)).kitchenReleaseAt, release);
      assert.equal((await place(primary, keys[won])).data?.orderId, order.orderId);
      assert.equal((await recover(primary, keys[won])).data?.orderId, order.orderId);
      assert.equal((await recover(secondary, keys[won])).success, false);
      assert.equal((await place(secondary, keys[won])).errorCode, "IDEMPOTENCY_KEY_CONFLICT");
      assert.equal((await publicSlots()).find(slot => slot.id === primary)?.remaining, 0);
      assert.equal((await edit(primary, 1, false)).success, true);
      assert.equal((await publicSlots()).some(slot => slot.id === primary), false);
      assert.equal((await place(primary, keys[won])).data?.orderId, order.orderId);
      assert.equal((await create("17:15", "17:25")).success, false);
      assert.equal((await transition(order.orderId, "CANCELLED")).success, true);
      assert.equal((await edit(primary, 1)).success, true);
      assert.equal((await publicSlots()).find(slot => slot.id === primary)?.remaining, 1);
      const replacement = await place(primary);
      assert.ok(replacement.success, replacement.message);
      replacementOrderId = replacement.data!.orderId;
      assert.equal(await prisma.order.count({ where: { restaurantId, takeawaySlotId: primary } }), 2);
    });

    await t.test("expired online holds free the last place and current-day stock is preserved", async () => {
      const resource = await prisma.inventoryResource.create({ data: { restaurantId, name: "موجودی روزانهٔ آزمایشی", currency: "TOMAN",
        quantityMilli: 1000, daily: true, dayKey: inventoryDay(at(0), "UTC") } });
      const stocked = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, name: "غذای روز آزمایشی",
        slug: "daily-stock", priceInCents: 80_000, inventoryRecipe: { base: [{ resourceId: resource.id, quantityMilli: 1000 }], options: [] } } });
      const unsupported = await place(secondary, randomUUID(), "CASH", stocked.id);
      assert.equal(unsupported.errorCode, "ORD_220");
      assert.equal((await prisma.inventoryResource.findUniqueOrThrow({ where: { id: resource.id } })).quantityMilli, 1000);
      assert.equal((await publicSlots()).find(slot => slot.id === secondary)?.remaining, 1);
      const hold = await place(secondary, randomUUID(), "ONLINE");
      assert.ok(hold.success, hold.message);
      const orderBefore = await record(hold.data!.orderId);
      assert.equal(orderBefore.status, "AWAITING_PAYMENT");
      assert.equal((await place(secondary)).errorCode, "ORD_250");
      const expired = await prisma.order.update({ where: { id: orderBefore.id }, data: { onlinePaymentExpiresAt: at(-1) } });
      const next = await place(secondary);
      assert.ok(next.success, next.message);
      await prisma.$transaction(tx => releaseOnlineOrderHold(tx, expired, new Date()));
      assert.equal((await record(expired.id)).status, "CANCELLED");
      assert.equal((await publicSlots()).find(slot => slot.id === secondary)?.remaining, 0);
    });

    await t.test("kitchen admits at the release instant, while tracking keeps the promised timezone after edits", async () => {
      assert.equal((await transition(replacementOrderId, "ACCEPTED")).errorCode, "ORD_251");
      const before = await queue(new Date(release.valueOf() - 1));
      assert.equal(before.nextReleaseAt, release.toISOString());
      assert.equal(before.orders.some(order => order.id === replacementOrderId), false);
      const due = await queue(release);
      assert.equal(due.orders.some(order => order.id === replacementOrderId), true);
      assert.equal((await prisma.order.count({ where: { id: replacementOrderId, ...lateOrderWhere(new Date(release.valueOf() + 29 * 60_000)) } })), 0);
      assert.equal((await prisma.order.count({ where: { id: replacementOrderId, ...lateOrderWhere(new Date(release.valueOf() + 30 * 60_000)) } })), 1);
      await prisma.restaurant.update({ where: { id: restaurantId }, data: { timezone: "Asia/Tehran", operationsSettings: { ...defaultRestaurantOperations(), maxActiveOrders: 1 } } });
      const tracked = await record(replacementOrderId);
      const link = new URL(tracking.orderTrackingHref(restaurant, tracked)!, origin);
      const view = await tracking.readTrackedOrder(slug, tracked.id, link.searchParams.get("token")!);
      assert.equal(view.scheduledWaiting, true);
      assert.deepEqual(view.pickup, { startsAt: `${tomorrow}T17:00:00.000Z`, endsAt: `${tomorrow}T17:30:00.000Z`, timeZone: "UTC" });
      assert.ok((await create("22:30", "23:00")).success);
      const tehran = (await publicSlots()).find(slot => slot.timeZone === "Asia/Tehran");
      assert.equal(tehran?.startsAt, `${tomorrow}T19:00:00.000Z`);
      const instant = await place();
      assert.ok(instant.success, instant.message);
      assert.equal(instant.data?.pickup, null);
      assert.equal((await record(instant.data!.orderId)).kitchenReleaseAt, null);
    });
  } finally {
    if (restaurantIds.length) await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
