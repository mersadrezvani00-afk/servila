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
    const restaurant = await prisma.restaurant.create({ data: { slug, name: "رستوران آزمایشی", currency: "TOMAN", timezone: "Asia/Tehran", customerAccountEnabled: true } });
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
    const cookieName = "mizino.session-token";
    const ownerCookie = `${cookieName}=${await jwt.encode({ secret, salt: cookieName, token: { id: owner.id } })}`;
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

    await t.test("only consented and moderated review text is public and publication can be revoked", async () => {
      const { getPublicOrderReviews, setOrderReviewPublication } = await import("./order-reviews");
      const optedIn = await create(9, { status: "COMPLETED", customerPhone: "09123451234" });
      const privateOrder = await create(10, { status: "COMPLETED" });
      assert.equal((await post(optedIn.id, { token: privateToken(optedIn), serviceRating: 5, allowPublication: true })).status, 400);
      assert.equal((await post(optedIn.id, { token: privateToken(optedIn), comment: "Friendly service", serviceRating: 5, allowPublication: true })).status, 200);
      assert.equal((await post(privateOrder.id, { token: privateToken(privateOrder), comment: "Private feedback" })).status, 200);
      assert.deepEqual((await getPublicOrderReviews(slug))?.reviews, []);
      assert.equal((await setOrderReviewPublication(restaurantId, privateOrder.id, true)).count, 0);
      assert.equal((await setOrderReviewPublication(foreign.id, optedIn.id, true)).count, 0);
      assert.equal((await setOrderReviewPublication(restaurantId, optedIn.id, true)).count, 1);
      assert.deepEqual((await getPublicOrderReviews(slug))?.reviews, [{ comment: "Friendly service", serviceRating: 5 }]);
      assert.deepEqual((await getPublicOrderReviews(foreign.slug))?.reviews, []);
      assert.equal((await setOrderReviewPublication(restaurantId, optedIn.id, false)).count, 1);
      assert.deepEqual((await getPublicOrderReviews(slug))?.reviews, []);
    });

    await t.test("order conversation limits access, deduplicates retries and keeps closed history", async () => {
      const { addOrderMessage, markGuestMessagesRead } = await import("./order-conversation");
      const messages = await import("@/app/api/public/[restaurantSlug]/orders/[orderId]/messages/route");
      const order = await create(11, { status: "ACCEPTED", customerAccountId: rightful.id });
      const token = privateToken(order);
      const send = (payload: object, cookie = "") => request(`${orderApi(order.id)}/messages`, cookie,
        req => messages.POST(req, params(order.id)), payload);
      const input = { requestId: randomUUID(), body: "Please bring one glass" };
      assert.equal((await send({ token: "", message: input }, wrong.cookie)).status, 404);
      const repeats = await Promise.all([1, 2].map(() => send({ token, message: input })));
      assert.ok(repeats.every(response => response.status === 200));
      const [first, retry] = await Promise.all(repeats.map(response => response.json()));
      assert.deepEqual(first, retry);
      assert.equal((await send({ token, message: { ...input, body: "Different message" } })).status, 409);
      await addOrderMessage(restaurantId, order.id, "STAFF", { requestId: randomUUID(), body: "On the way" });
      assert.equal(await prisma.orderMessage.count({ where: { orderId: order.id, sender: "GUEST", staffReadAt: null } }), 1);
      assert.equal((await markGuestMessagesRead(foreign.id, order.id, [first.message.id])).count, 0);
      assert.equal((await markGuestMessagesRead(restaurantId, order.id, [first.message.id])).count, 1);
      await prisma.order.update({ where: { id: order.id }, data: { status: "COMPLETED" } });
      assert.equal((await send({ token, message: { requestId: randomUUID(), body: "Another message" } })).status, 409);
      const result = await (await get(order.id, token)).json();
      assert.equal(result.conversation.open, false);
      assert.deepEqual(result.conversation.messages.map((row: { sender: string }) => row.sender), ["GUEST", "STAFF"]);
      assert.equal((await get(order.id, "", wrong.cookie)).status, 404);
    });

    await t.test("quantity decisions preserve held stock and totals until approval and route paid orders for review", async () => {
      const { decideOrderQuantityChange } = await import("./order-changes");
      const { reserveOrderInventory } = await import("./inventory");
      const { qrCashIntentKey } = await import("./qr-cash-bill");
      const changes = await import("@/app/api/public/[restaurantSlug]/orders/[orderId]/changes/route");
      const resource = await prisma.inventoryResource.create({ data: { restaurantId, name: "Fixture preparation", currency: "TOMAN", quantityMilli: 3_000 } });
      await prisma.menuItem.update({ where: { id: food.id }, data: { preparationMinutes: 20, inventoryRecipe: { base: [{ resourceId: resource.id, quantityMilli: 1_000 }], options: [] } } });
      const createOrder = async (number: number, status: "PENDING" | "SUCCEEDED") => {
        const key = randomUUID();
        const order = await create(number, { status: "NEW", idempotencyKey: key, customerAccountId: rightful.id, subtotalInCents: 150, totalInCents: 150,
          items: { create: [{ ...item(food.id, food.name), unitPriceInCents: 150, totalPriceInCents: 150, preparationMinutes: 20 }] },
          payments: { create: [{ restaurantId, amountInCents: 150, currency: "TOMAN", status, provider: "CASH",
            providerPaymentId: qrCashIntentKey(restaurantId, key), paidAt: status === "SUCCEEDED" ? new Date() : null }] },
        });
        await prisma.$transaction(tx => reserveOrderInventory(tx, restaurantId, order.id));
        return order;
      };
      const send = (orderId: string, change: object, cookie = rightful.cookie) => request(`${orderApi(orderId)}/changes`, cookie,
        req => changes.POST(req, params(orderId)), { token: "", change });
      const order = await createOrder(12, "PENDING");
      const quantity = (orderId: string) => prisma.orderItem.findFirstOrThrow({ where: { orderId }, select: { quantity: true } });
      const balance = async () => (await prisma.inventoryResource.findUniqueOrThrow({ where: { id: resource.id } })).quantityMilli;
      const apply = (orderId: string, requestId: string) => decideOrderQuantityChange(restaurantId, orderId, requestId, ownerId, true, "", async () => {});
      const input = { requestId: randomUUID(), quantities: [{ itemId: order.items[0].id, quantity: 2 }] };
      assert.equal((await send(order.id, input, wrong.cookie)).status, 404);
      const trackingBefore = await (await get(order.id, "", rightful.cookie)).json();
      assert.equal(trackingBefore.prepMinutes, 20);
      assert.equal(trackingBefore.prepReadyAt, null);
      assert.equal((await send(order.id, input)).status, 200);
      assert.equal((await send(order.id, input)).status, 200);
      assert.equal((await quantity(order.id)).quantity, 1);
      assert.equal(await balance(), 2_000);
      assert.equal((await apply(order.id, input.requestId)).status, "APPLIED");
      assert.equal((await apply(order.id, input.requestId)).changed, false);
      const amended = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: true } });
      assert.equal(amended.totalInCents, 300);
      assert.equal(amended.payments[0].amountInCents, 300);
      assert.equal((await quantity(order.id)).quantity, 2);
      assert.equal(await balance(), 1_000);
      const pending = { requestId: randomUUID(), quantities: [{ itemId: order.items[0].id, quantity: 4 }] };
      assert.equal((await send(order.id, pending)).status, 200);
      await assert.rejects(apply(order.id, pending.requestId), /کافی نیست/);
      assert.equal((await quantity(order.id)).quantity, 2);
      assert.equal(await balance(), 1_000);
      await prisma.order.update({ where: { id: order.id }, data: { status: "ACCEPTED", statusEnteredAt: new Date() } });
      assert.ok((await (await get(order.id, "", rightful.cookie)).json()).prepReadyAt);
      await assert.rejects(apply(order.id, pending.requestId), /وضعیت سفارش تغییر کرده/);
      const paid = await createOrder(13, "SUCCEEDED");
      const paidChange = { requestId: randomUUID(), quantities: [{ itemId: paid.items[0].id, quantity: 2 }] };
      assert.equal((await send(paid.id, paidChange)).status, 200);
      assert.equal((await apply(paid.id, paidChange.requestId)).status, "REFUND_REVIEW");
      assert.equal((await quantity(paid.id)).quantity, 1);
      assert.equal(await balance(), 0);
    });

    await t.test("customer images remain private until approved and are erased on removal", async () => {
      const [{ default: sharp }, gallery, asset, moderation] = await Promise.all([
        import("sharp"), import("./customer-gallery"), import("@/app/api/public/[restaurantSlug]/gallery/[id]/route"),
        import("@/app/dashboard/[restaurantSlug]/menu/gallery/actions"),
      ]);
      const delivered = await create(14, { status: "COMPLETED" });
      const pixels = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#ffffff" } }).png().toBuffer();
      const file = new File([new Uint8Array(pixels)], "order.png", { type: "image/png" });
      await assert.rejects(tracking.submitTrackedGalleryPhoto(slug, cancelled.id, privateToken(cancelled), file, "Test"), /پس از تحویل/);
      const photo = await tracking.submitTrackedGalleryPhoto(slug, delivered.id, privateToken(delivered), file, "Test photo");
      const image = (restaurantSlug = slug) => asset.GET(new Request(origin), { params: Promise.resolve({ restaurantSlug, id: photo.id }) });
      assert.equal((await image()).status, 404);
      assert.equal((await image(foreign.slug)).status, 404);
      const action = (operation: string, browserKey?: string) => request(`/dashboard/${slug}/menu/gallery`, ownerCookie, () => {
        const form = new FormData();
        form.set("operation", operation);
        if (browserKey) form.set("browserKey", browserKey);
        return moderation.moderateGallery(slug, photo.id, form);
      });
      assert.equal((await action("publish")).success, true);
      const response = await image();
      assert.equal(response.headers.get("content-type"), "image/webp");
      assert.equal(response.headers.get("cache-control"), "no-store");
      const browser = randomUUID();
      assert.deepEqual(await gallery.setGalleryReaction(restaurantId, photo.id, { kind: "like", browser, liked: true }), { saved: true, likes: 1 });
      assert.deepEqual(await gallery.setGalleryReaction(restaurantId, photo.id, { kind: "like", browser, liked: true }), { saved: true, likes: 1 });
      await gallery.setGalleryReaction(restaurantId, photo.id, { kind: "comment", browser, comment: "Test comment" });
      await gallery.setGalleryReaction(restaurantId, photo.id, { kind: "report", browser, reason: "privacy" });
      const reply = await prisma.customerGalleryResponse.findFirstOrThrow({ where: { photoId: photo.id } });
      assert.equal(reply.commentPublishedAt, null);
      assert.ok(reply.reportAt);
      assert.equal((await action("publish-comment", reply.browserKey)).success, true);
      assert.equal((await action("resolve-report", reply.browserKey)).success, true);
      assert.equal((await action("remove")).success, true);
      assert.equal((await image()).status, 404);
      assert.equal((await prisma.customerGalleryPhoto.findUniqueOrThrow({ where: { id: photo.id }, select: { image: true } })).image, null);
    });

    await t.test("a kiosk applies the configured payment channels and admits a tableless order exactly once", async () => {
      const { createTableOrder } = await import("@/app/m/[restaurantSlug]/[menuSlug]/actions");
      const kiosk = await prisma.restaurantKiosk.create({ data: { restaurantId, name: "Test kiosk" } });
      const key = randomUUID();
      const send = (slug: string, method: "CASH" | "ONLINE", kioskId: string) => request(`/m/${slug}/kiosk/${kioskId}`, "", () => {
        const form = new FormData();
        for (const [name, value] of Object.entries({ restaurantSlug: slug, kioskId, idempotencyKey: key, paymentMethod: method,
          fulfillmentType: "DINE_IN", cart: JSON.stringify([{ id: side.id, quantity: 1, expectedUnitPriceInCents: 100 }]) })) form.set(name, value);
        return createTableOrder({ success: false, message: "" }, form);
      });
      assert.equal((await send(slug, "ONLINE", kiosk.id)).success, false);
      assert.equal((await send(slug, "CASH", randomUUID())).success, false);
      const created = await send(slug, "CASH", kiosk.id);
      assert.ok(created.success, created.message);
      assert.equal((await send(slug, "CASH", kiosk.id)).data?.orderId, created.data?.orderId);
      assert.deepEqual(await prisma.order.findUniqueOrThrow({ where: { id: created.data!.orderId }, select: { tableId: true, kioskId: true, customerAccountId: true } }),
        { tableId: null, kioskId: kiosk.id, customerAccountId: null });
      await prisma.restaurantKiosk.update({ where: { id: kiosk.id }, data: { enabled: false } });
      assert.equal(await prisma.restaurantKiosk.count({ where: { id: kiosk.id, enabled: true } }), 0);
    });

    await t.test("only the assigned courier can update the active trip and the live link ends with delivery", async () => {
      const courier = await import("./courier-tracking");
      const order = await create(30, { fulfillmentType: "DELIVERY", courierUserId: ownerId, deliveryStatus: "ASSIGNED" });
      const point = { lat: 35.7, lng: 51.4, sampledAt: Date.now() };
      await assert.rejects(courier.recordCourierPosition(restaurantId, order.id, ownerId, point), /بسته شده/);
      await assert.rejects(courier.advanceOwnCourierTrip(foreign.id, order.id, ownerId, "OUT_FOR_DELIVERY"), /در دسترس/);
      assert.equal(await courier.advanceOwnCourierTrip(restaurantId, order.id, ownerId, "OUT_FOR_DELIVERY"), true);
      const active = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      const link = courier.liveCourierHref(restaurant, active);
      assert.ok(link);
      const proof = new URL(link, origin).searchParams.get("proof")!;
      assert.equal(await courier.recordCourierPosition(restaurantId, order.id, ownerId, point), true);
      const visible = await courier.readPublicCourierPosition(slug, order.id, proof);
      assert.deepEqual(visible?.position, { lat: point.lat, lng: point.lng });
      assert.equal((await courier.readPublicCourierPosition(slug, order.id, proof, Date.now() + 360_000))?.position, null);
      assert.equal(await courier.readPublicCourierPosition(foreign.slug, order.id, proof), null);
      assert.equal(await courier.advanceOwnCourierTrip(restaurantId, order.id, ownerId, "DELIVERED"), true);
      assert.equal(await courier.readPublicCourierPosition(slug, order.id, proof), null);
      assert.equal(await prisma.courierPosition.count({ where: { orderId: order.id } }), 0);
    });

    await t.test("offline cash replay records one order and one receipt and preserves conflicts", async () => {
      const [tokens, app] = await Promise.all([import("./staff-app/tokens"), import("./staff-app/router")]);
      const passwordHash = "offline-test-staff-only";
      await prisma.user.update({ where: { id: ownerId }, data: { passwordHash } });
      const { accessToken } = tokens.issueStaffToken(ownerId, restaurantId, passwordHash);
      const staffRequest = (path: string, payload?: object) => request(`/api/staff-app/v1/${path}`, "", req => app.handleStaffApi(
        new Request(req, { headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" } }), path.split("/"),
      ), payload);
      const response = await staffRequest("catalog");
      assert.equal(response.status, 200);
      const catalog = await response.json();
      assert.ok(catalog.offlineCash?.grant);
      const key = randomUUID();
      const payload = { grant: catalog.offlineCash.grant, capturedAt: new Date().toISOString(), amountInCents: 100,
        order: { idempotencyKey: key, tableId: "", cart: [{ id: side.id, quantity: 1, expectedUnitPriceInCents: 100 }] },
      };
      const [a, b] = await Promise.all([staffRequest("orders/offline-cash", payload), staffRequest("orders/offline-cash", payload)]);
      assert.equal(a.status, 201, (await a.clone().json()).error?.message);
      assert.equal(b.status, 201, (await b.clone().json()).error?.message);
      const synced = await prisma.order.findUniqueOrThrow({ where: { restaurantId_idempotencyKey: { restaurantId, idempotencyKey: key } }, include: { payments: true } });
      assert.deepEqual(synced.payments.map(payment => [payment.status, payment.provider, payment.amountInCents]), [["SUCCEEDED", "CASH", 100]]);
      assert.equal((await staffRequest("orders/offline-cash", { ...payload, amountInCents: 101 })).status, 409);
      const keys=Array.from({length:29},()=>randomUUID());
      for(const idempotencyKey of keys){
        const replay={...payload,order:{...payload.order,idempotencyKey}};
        for(let i=0;i<2;i++) assert.equal((await staffRequest("orders/offline-cash",replay)).status,201);
      }
      const scope={restaurantId,idempotencyKey:{in:[key,...keys]}};
      assert.equal(await prisma.order.count({where:scope}),30);
      assert.equal(await prisma.payment.count({where:{restaurantId,order:scope,provider:"CASH",status:"SUCCEEDED"}}),30);
      const changed = { ...payload, order: { ...payload.order, idempotencyKey: randomUUID(), cart: [{ id: side.id, quantity: 1, expectedUnitPriceInCents: 90 }] } };
      assert.equal((await staffRequest("orders/offline-cash", changed)).status, 409);
    });

    await t.test("authorized takeaway import rejects invalid prices and conflicting replays",async()=>{
      const {importOrder}=await import("@/app/dashboard/[restaurantSlug]/pos/import/actions");
      await prisma.restaurant.update({where:{id:restaurantId},data:{takeawayEnabled:true}});
      const place=(row:string)=>{
        const f=new FormData();
        f.set("channel","market");f.set("reference","MKT-123");f.set("confirmed","yes");
        f.set("csv","slug,quantity,unitPriceMinor\n"+row);
        return request("/dashboard/"+slug+"/pos/import",ownerCookie,()=>importOrder(slug,f));
      };
      assert.equal((await place("side,1,90")).success,false);
      assert.equal((await place("side,1,100\nside,2,100")).success,false);
      const first=await place("side,1,100");
      assert.ok(first.success,first.message);
      const replay=await place("side,1,100");
      assert.ok(replay.success,replay.message);
      assert.equal((await place("side,2,100")).success,false);
      assert.equal(await prisma.order.count({where:{restaurantId,note:{contains:"MKT-123"}}}),1);
    });
    await t.test("courier settlement posts the cash receipt and wage once and appends a correction", async () => {
      const ledger = await import("./courier-settlements");
      const order = await create(5000, { status: "COMPLETED", fulfillmentType: "DELIVERY", deliveryStatus: "DELIVERED", courierUserId: ownerId, totalInCents: 45_000 });
      await prisma.payment.create({ data: { restaurantId, orderId: order.id, currency: "TOMAN", amountInCents: 45_000,
        provider: "MANUAL", providerPaymentId: `pos:${order.id}`, status: "PENDING",
      } });
      const scope = { restaurantId, orderId: order.id, actorUserId: ownerId };
      const record = await ledger.recordCourierSettlement(scope, 10_000, 45_000);
      const finish = () => ledger.closeCourierSettlement(scope, liveShift.id, record.updatedAt.toISOString());
      const result = await finish();
      assert.ok(result.cashReceiptId && result.wageMovementId && result.settledAt);
      assert.equal((await finish()).id, result.id);
      assert.equal(await prisma.payment.count({ where: { orderId: order.id, status: "SUCCEEDED" } }), 1);
      assert.equal((await prisma.posCashMovement.findUniqueOrThrow({ where: { id: result.wageMovementId! } })).amountInCents, -10_000);
      await assert.rejects(ledger.recordCourierSettlement(scope, 9000, 45000), /اصلاحی/);
      const correction = { id: randomUUID(), shiftId: liveShift.id, wageDelta: -1000, cashDelta: 0, reason: "Fixture returned cash" };
      const adjusted = await ledger.adjustCourierSettlement(scope, correction);
      assert.equal((await ledger.adjustCourierSettlement(scope, correction)).id, adjusted.id);
      assert.equal((await prisma.posCashMovement.findUniqueOrThrow({ where: { id: adjusted.movementId! } })).amountInCents, 1000);
    });

    await t.test("wallet checkout debits the invoice from a larger balance and cancellation returns that debit once", async () => {
      const [{ createTableOrder }, { walletBalance, walletEntry }] = await Promise.all([
        import("@/app/m/[restaurantSlug]/[menuSlug]/actions"), import("./customer-wallet"),
      ]);
      const scope = { restaurantId, customerId: rightful.id, currency: "TOMAN" };
      await prisma.$transaction(tx => walletEntry(tx, scope, `fixture:${randomUUID()}`, 400));
      await prisma.restaurant.update({ where: { id: restaurantId }, data: { orderMode: "OPEN" } });
      const key = randomUUID();
      const send = () => request(`/m/${slug}/main`, rightful.cookie, () => {
        const form = new FormData();
        for (const [name, value] of Object.entries({ restaurantSlug: slug, idempotencyKey: key, paymentMethod: "WALLET",
          fulfillmentType: "DINE_IN", cart: JSON.stringify([{ id: side.id, quantity: 1, expectedUnitPriceInCents: 100 }]) })) form.set(name, value);
        return createTableOrder({ success: false, message: "" }, form);
      });
      const paid = await send();
      assert.ok(paid.success && paid.data, paid.message);
      assert.equal(paid.data.paymentMethod, "WALLET");
      assert.equal((await send()).data?.orderId, paid.data.orderId);
      assert.equal((await walletBalance(scope))?.balance, BigInt(300));
      const cancel = () => request(`/kitchen/${slug}`, ownerCookie, () => {
        const data = new FormData();
        for (const [name, value] of Object.entries({ restaurantSlug: slug, orderId: paid.data!.orderId, status: "CANCELLED" })) data.set(name, value);
        return kitchen.updateOrderStatus(data);
      });
      assert.equal((await cancel()).success, true);
      assert.equal((await cancel()).success, true);
      assert.equal((await walletBalance(scope))?.balance, BigInt(400));
      assert.equal(await prisma.payment.count({ where: { orderId: paid.data.orderId, provider: "WALLET", status: "REFUNDED" } }), 1);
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
