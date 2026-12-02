import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { prisma } from "./prisma";

test("private order feedback follows actual fulfillment and appears in tenant food and shift reports", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101";
  const secret = "order-feedback-fixture-only-key-for-local-testing";
  const env = { AUTH_URL: origin, AUTH_SECRET: secret, ORDER_TRACKING_SECRET: secret, AUTH_TRUST_HOST: "true", REDIS_URL: "", OBSERVABILITY_STORAGE: "memory" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const slug = `order-feedback-${randomUUID()}`;
  const restaurantIds: string[] = [];
  let ownerId = "", planId = "";
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestStore, workUnit, work, { customerCookieName, tokenDigest }, tracking, reportLib, api, kitchen, delivery] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("./customer-auth"), import("./customer-orders"), import("./order-feedback-report"),
      import("@/app/api/public/[restaurantSlug]/orders/[orderId]/route"), import("@/app/kitchen/actions"),
      import("@/app/dashboard/[restaurantSlug]/operations/actions"),
    ]);
    const restaurant = await prisma.restaurant.create({ data: { slug, name: "رستوران آزمایشی", timezone: "Asia/Tehran", customerAccountEnabled: true } });
    const restaurantId = restaurant.id;
    restaurantIds.push(restaurantId);
    const foreign = await prisma.restaurant.create({ data: { slug: `${slug}-foreign`, name: "رستوران آزمایشی دوم" } });
    restaurantIds.push(foreign.id);
    const owner = await prisma.user.create({ data: { email: `${slug}@example.invalid` } });
    ownerId = owner.id;
    await prisma.restaurantUser.create({ data: { restaurantId, userId: owner.id, role: "RESTAURANT_OWNER" } });
    const plan = await prisma.subscriptionPlan.create({ data: { name: slug, slug, interval: "MONTHLY", priceInCents: 1, allowAnalytics: true } });
    planId = plan.id;
    const now = Date.now(), at = (hours: number) => new Date(now + hours * 3_600_000);
    await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: at(-1), currentPeriodEnd: at(1) } });
    const olderShift = await prisma.posShift.create({ data: { restaurantId, status: "CLOSED", openedByUserId: owner.id, openedAt: at(-4), closedAt: at(-2) } });
    const liveShift = await prisma.posShift.create({ data: { restaurantId, openedByUserId: owner.id, openedAt: at(-1) } });
    await prisma.posShift.create({ data: { restaurantId: foreign.id, openedByUserId: owner.id, openedAt: at(-0.5) } });
    const category = await prisma.category.create({ data: { restaurantId, name: "خوراک‌های آزمایشی", slug: "fixture" } });
    const food = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, name: "خوراک الف", slug: "food", priceInCents: 150 } });
    const side = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, name: "خوراک ب", slug: "side", priceInCents: 100 } });
    const item = (menuItemId: string | null, itemNameSnapshot: string) => ({ menuItemId, itemNameSnapshot, quantity: 1, unitPriceInCents: 100, totalPriceInCents: 100 });
    const create = (orderNumber: number, data: Partial<Prisma.OrderUncheckedCreateInput> = {}) => prisma.order.create({
      data: {
        restaurantId, orderNumber, status: "READY", createdAt: at(-5), currency: "TOMAN", totalInCents: 100,
        items: { create: [item(food.id, food.name)] }, ...data,
      },
      include: { items: { orderBy: { id: "asc" } } },
    });
    async function buyer(phone: string) {
      const account = await prisma.customerAccount.create({ data: { restaurantId, phone } });
      const token = randomBytes(32).toString("hex");
      await prisma.customerSession.create({ data: { restaurantId, customerId: account.id, tokenHash: tokenDigest(token), expiresAt: at(2) } });
      return { id: account.id, cookie: `${customerCookieName(restaurantId)}=${token}` };
    }
    const rightful = await buyer("fixture-feedback-owner"), wrong = await buyer("fixture-feedback-other");
    const dineIn = await create(1, { fulfillmentType: "DINE_IN", customerAccountId: rightful.id,
      items: { create: [item(food.id, food.name), item(food.id, food.name), item(side.id, side.name)] } });
    const shipment = await create(2, { fulfillmentType: "DELIVERY", deliveryStatus: "OUT_FOR_DELIVERY", courierUserId: owner.id });
    const stillTraveling = await create(3, { fulfillmentType: "DELIVERY", deliveryStatus: "OUT_FOR_DELIVERY", courierUserId: owner.id });
    const noResponse = await create(4, { fulfillmentType: "TAKEAWAY", status: "COMPLETED", fulfilledAt: at(-2) });
    const historical = await create(5, { status: "SERVED" });
    const priorShift = await create(6, { status: "COMPLETED", fulfilledAt: at(-3) });
    const outside = await create(7, { status: "COMPLETED", fulfilledAt: at(-5) });
    const otherTenant = await create(1, { restaurantId: foreign.id, status: "COMPLETED", fulfilledAt: at(-0.25), items: { create: [item(null, "خوراک مستأجر دیگر")] } });
    const cancelled = await create(8, { status: "CANCELLED" });
    const ownerCookie = `authjs.session-token=${await jwt.encode({ secret, salt: "authjs.session-token", token: { id: owner.id } })}`;
    let requests = 0;
    function request<T>(path: string, cookie: string, handler: (req: InstanceType<typeof web.NextRequest>) => T | Promise<T>, payload?: object, type = "application/json") {
      const req = new web.NextRequest(`${origin}${path}`, {
        method: payload ? "POST" : "GET",
        headers: { host: "127.0.0.1:3101", cookie, "Content-Type": type, "x-forwarded-for": `192.0.2.${++requests}` },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
      const pathname = req.nextUrl.pathname;
      const store = requestStore.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      return work.workAsyncStorage.run({ isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {} } as WorkStore,
        () => workUnit.workUnitAsyncStorage.run(store, () => handler(req)));
    }
    const privateToken = (order: { id: string; createdAt: Date }, target = restaurant) =>
      new URL(tracking.orderTrackingHref(target, order)!, origin).searchParams.get("token")!;
    const orderApi = (orderId: string, target = slug) => `/api/public/${target}/orders/${orderId}`;
    const params = (orderId: string, target = slug) => ({ params: Promise.resolve({ restaurantSlug: target, orderId }) });
    const get = (orderId: string, token: string, cookie = "") =>
      request(`${orderApi(orderId)}?token=${token}`, cookie, req => api.GET(req, params(orderId)));
    const post = (orderId: string, payload: object, cookie = "", target = slug, type?: string) =>
      request(orderApi(orderId, target), cookie, req => api.POST(req, params(orderId, target)), payload, type);
    function complete(orderId: string) {
      return request(`/kitchen/${slug}`, ownerCookie, () => {
        const form = new FormData();
        for (const [key, value] of Object.entries({ restaurantSlug: slug, orderId, status: "COMPLETED" })) form.set(key, value);
        return kitchen.updateOrderStatus(form);
      });
    }
    const foodLines = dineIn.items.filter(line => line.menuItemId === food.id);
    const sideLine = dineIn.items.find(line => line.menuItemId === side.id)!;

    await t.test("an owner or private link is required and an onsite handoff unlocks one field per ordered dish", async () => {
      const token = privateToken(dineIn);
      assert.equal((await get(dineIn.id, token)).status, 200);
      assert.deepEqual((await (await get(dineIn.id, token)).json()).feedback, { submitted: false, foods: [] });
      assert.equal((await post(dineIn.id, { token, serviceRating: 1 })).status, 409);
      assert.equal((await post(cancelled.id, { token: privateToken(cancelled), serviceRating: 2 })).status, 409);
      assert.equal((await post(dineIn.id, { serviceRating: 4 }, wrong.cookie)).status, 404);
      assert.equal((await post(dineIn.id, { token: privateToken(shipment), serviceRating: 4 })).status, 404);
      assert.equal((await post(dineIn.id, { token, serviceRating: 4 }, "", foreign.slug)).status, 404);
      assert.equal((await post(dineIn.id, { token, serviceRating: 4 }, "", slug, "text/plain")).status, 400);
      assert.equal((await complete(dineIn.id)).success, true);
      const stamp = (await prisma.order.findUniqueOrThrow({ where: { id: dineIn.id } })).fulfilledAt;
      assert.ok(stamp && stamp.valueOf() >= now);
      assert.equal((await complete(dineIn.id)).success, true);
      assert.deepEqual((await prisma.order.findUniqueOrThrow({ where: { id: dineIn.id } })).fulfilledAt, stamp);
      const view = await (await get(dineIn.id, "", rightful.cookie)).json();
      assert.deepEqual(view.feedback.foods.map((row: { id: string }) => row.id).sort(), [foodLines[0].id, sideLine.id].sort());
      assert.ok(view.items.every((row: object) => !("menuItemId" in row)));
    });

    await t.test("independent ratings are saved exactly once and only for the ordered items", async () => {
      const token = privateToken(dineIn), sameFood = { itemId: foodLines[0].id, rating: 1 };
      assert.equal((await post(dineIn.id, { token, serviceRating: 0 })).status, 400);
      assert.equal((await post(dineIn.id, { token, foods: [] })).status, 400);
      assert.equal((await post(dineIn.id, { token, foods: [{ itemId: otherTenant.items[0].id, rating: 3 }] })).status, 400);
      assert.equal((await post(dineIn.id, { token, foods: [sameFood, sameFood] })).status, 400);
      assert.equal((await post(dineIn.id, { token, foods: [{ itemId: foodLines[1].id, rating: 2 }] })).status, 400);
      const saved = await post(dineIn.id, { serviceRating: 5, foods: [sameFood, { itemId: sideLine.id, rating: 4 }] }, rightful.cookie);
      assert.equal(saved.status, 200);
      assert.equal(saved.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(await saved.json(), { submitted: true });
      const repeats = await Promise.all([1, 2].map(serviceRating => post(dineIn.id, { token, serviceRating })));
      assert.ok(repeats.every(response => response.status === 200));
      const stored = await prisma.orderFeedback.findUniqueOrThrow({ where: { orderId: dineIn.id }, include: { foodRatings: { orderBy: { rating: "asc" } } } });
      assert.equal(stored.serviceRating, 5);
      assert.deepEqual(stored.foodRatings.map(row => row.rating), [1, 4]);
      assert.deepEqual((await (await get(dineIn.id, token)).json()).feedback, { submitted: true, foods: [] });
    });

    await t.test("kitchen completion alone leaves a shipment closed to feedback until the recorded delivery", async () => {
      const token = privateToken(shipment);
      assert.equal((await post(shipment.id, { token, serviceRating: 2 })).status, 409);
      assert.equal((await complete(stillTraveling.id)).success, true);
      assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: stillTraveling.id } })).fulfilledAt, null);
      assert.equal((await post(stillTraveling.id, { token: privateToken(stillTraveling), serviceRating: 2 })).status, 409);
      const delivered = await request(`/dashboard/${slug}/delivery`, ownerCookie, () => {
        const form = new FormData();
        for (const [key, value] of Object.entries({ restaurantSlug: slug, orderId: shipment.id, courierId: owner.id, status: "DELIVERED", version: shipment.updatedAt.toISOString() })) form.set(key, value);
        return delivery.assignDelivery(form);
      });
      assert.ok(delivered.success, delivered.message);
      const shipmentState = await prisma.order.findUniqueOrThrow({ where: { id: shipment.id } });
      assert.equal(shipmentState.status, "READY");
      assert.equal(shipmentState.deliveryStatus, "DELIVERED");
      assert.ok(shipmentState.fulfilledAt);
      const concurrent = await Promise.all([1, 2].map(() => post(shipment.id, {
        token, serviceRating: 2, foods: [{ itemId: shipment.items[0].id, rating: 2 }],
      })));
      assert.ok(concurrent.every(response => response.status === 200));
      assert.equal(await prisma.orderFeedback.count({ where: { orderId: shipment.id } }), 1);
      assert.equal(await prisma.orderFoodRating.count({ where: { orderId: shipment.id } }), 1);
    });

    await t.test("report groups low ratings by food and true handoff shift and separates undated history", async () => {
      assert.equal((await post(historical.id, { token: privateToken(historical), serviceRating: 2 })).status, 200);
      assert.equal((await post(priorShift.id, { token: privateToken(priorShift), foods: [{ itemId: priorShift.items[0].id, rating: 5 }] })).status, 200);
      assert.equal((await post(otherTenant.id, { token: privateToken(otherTenant, foreign), serviceRating: 1 }, "", foreign.slug)).status, 200);
      await prisma.menuItem.update({ where: { id: food.id }, data: { name: "خوراک الف با نام تازه" } });
      const report = await reportLib.getOrderFeedbackReport(restaurantId, { gte: at(-4), lt: at(1) });
      assert.deepEqual([report.deliveries, report.datedResponses, report.responses], [4, 3, 4]);
      assert.deepEqual(report.foods.map(row => [row.name, row.count, row.total, row.low]), [["خوراک الف با نام تازه", 3, 8, 2], ["خوراک ب", 1, 4, 0]]);
      const shifts = new Map(report.shifts.map(shift => [shift.key, shift]));
      assert.deepEqual(shifts.get(liveShift.id)!.service, { count: 2, total: 7, low: 1 });
      assert.equal(shifts.get(liveShift.id)!.foods[0].low, 2);
      assert.deepEqual(shifts.get(olderShift.id)!.service, { count: 0, total: 0, low: 0 });
      assert.equal(shifts.get("unassigned")!.deliveries, 1);
      assert.equal(shifts.get("undated")!.responses, 1);
      assert.equal(shifts.get("undated")!.deliveries, 0);
      assert.equal(await prisma.orderFeedback.count({ where: { orderId: { in: [noResponse.id, outside.id] } } }), 0);
      assert.equal((await reportLib.getOrderFeedbackReport(restaurantId, { gte: at(-4), lt: at(-3) })).deliveries, 0);
    });
  } finally {
    if (restaurantIds.length) await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    if (ownerId) await prisma.user.deleteMany({ where: { id: ownerId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
