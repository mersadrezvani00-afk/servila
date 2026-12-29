import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { prisma } from "./prisma";
import { issueStaffToken } from "./staff-app/tokens";

test("Kitchen exposes the entire open queue on first load and refresh", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "15432");
  assert.match(url.pathname, /test$/);
  const secret = "kitchen-queue-fixture-only-token-key-for-local-tests";
  const env = {
    AUTH_URL: "http://127.0.0.1:3101", AUTH_SECRET: secret, AUTH_TRUST_HOST: "true",
    STAFF_APP_TOKEN_SECRET: secret, REDIS_URL: "", OBSERVABILITY_STORAGE: "memory",
  };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const marker = `kitchen-queue-${randomUUID()}`;
  const restaurantIds: string[] = [], userIds: string[] = [];
  let planId = "";
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, { AfterContext }, orderData, kitchenApi, kitchenActions, staffApi, kitchenStream] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("next/dist/server/after/after-context"),
      import("@/app/dashboard/[restaurantSlug]/orders/order-data"), import("@/app/api/dashboard/[restaurantSlug]/orders/route"),
      import("@/app/kitchen/actions"), import("./staff-app/router"), import("@/app/api/dashboard/[restaurantSlug]/orders/stream/route"),
    ]);
    const restaurant = await prisma.restaurant.create({ data: { name: marker, slug: marker, status: "ACTIVE" } });
    restaurantIds.push(restaurant.id);
    const other = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-other`, status: "ACTIVE" } });
    restaurantIds.push(other.id);
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    await prisma.subscription.create({ data: { restaurantId: restaurant.id, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 60_000), currentPeriodEnd: new Date(Date.now() + 60_000) } });
    const cook = await prisma.user.create({ data: { email: `${marker}@example.invalid` } });
    userIds.push(cook.id);
    const owner = await prisma.user.create({ data: { email: `${marker}-owner@example.invalid`, passwordHash: "fixture-password-hash" } });
    userIds.push(owner.id);
    await prisma.restaurantUser.createMany({ data: [
      { restaurantId: restaurant.id, userId: cook.id, role: "KITCHEN_STAFF" },
      { restaurantId: restaurant.id, userId: owner.id, role: "RESTAURANT_OWNER" },
    ] });
    const cookieName = "mizino.session-token";
    const cookCookie = await jwt.encode({ secret, salt: cookieName, token: { id: cook.id } });
    const ownerCookie = await jwt.encode({ secret, salt: cookieName, token: { id: owner.id } });
    const request = async <T>(pathname: string, token: string, handler: (request: InstanceType<typeof web.NextRequest>) => T | Promise<T>, method = "GET") => {
      const nextRequest = new web.NextRequest(`${env.AUTH_URL}${pathname}`, { method, headers: { cookie: `${cookieName}=${token}` } });
      const tags = { tags: [], expirationsByCacheKind: new Map() };
      const requestStore = requestRuntime.createRequestStoreForAPI(nextRequest, { pathname }, tags, undefined, undefined);
      const closeCallbacks: (() => void)[] = [], background: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: pending => { background.push(pending); }, onClose: close => { closeCallbacks.push(close); }, onTaskError: undefined });
      // The test executes the real authenticated handler outside a running Next server.
      const workStore = { isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => workUnit.workUnitAsyncStorage.run(requestStore, () => handler(nextRequest)));
      for (const close of closeCallbacks) close();
      await Promise.all(background);
      return result;
    };

    const old = await prisma.order.create({ data: { restaurantId: restaurant.id, orderNumber: 1, status: "PREPARING", createdAt: new Date("2026-01-01T08:00:00Z") } });
    const active = ["NEW", "PLACED", "ACCEPTED", "PREPARING", "READY"] as const;
    const closed = ["COMPLETED", "SERVED", "REJECTED", "CANCELLED"] as const;
    const stamp = (number: number) => new Date(Date.parse("2026-01-01T09:00:00Z") + number * 60_000);
    await prisma.order.createMany({ data: [
      ...Array.from({ length: 63 }, (_, index) => ({ restaurantId: restaurant.id, orderNumber: index + 2, status: active[index % active.length], createdAt: stamp(index) })),
      ...Array.from({ length: 61 }, (_, index) => ({ restaurantId: restaurant.id, orderNumber: index + 65, status: closed[index % closed.length], createdAt: stamp(100 + index) })),
      { restaurantId: restaurant.id, orderNumber: 126, status: "DRAFT", createdAt: stamp(200) },
      { restaurantId: other.id, orderNumber: 1, status: "PREPARING", createdAt: stamp(201) },
    ] });
    const prepareApi = (slug = restaurant.slug) => request(`/api/dashboard/${slug}/orders`, cookCookie,
      req => kitchenApi.GET(req, { params: Promise.resolve({ restaurantSlug: slug }) }));
    const changeStatus = (status: "READY" | "COMPLETED") => request(`/kitchen/${restaurant.slug}`, cookCookie, () => {
      const form = new FormData();
      form.set("restaurantSlug", restaurant.slug);
      form.set("orderId", old.id);
      form.set("status", status);
      return kitchenActions.updateOrderStatus(form);
    }, "POST");

    await t.test("the first board includes all 64 open orders, starting with the oldest", async () => {
      const requestedAt = Date.now();
      const payload = await request(`/kitchen/${restaurant.slug}`, cookCookie, () => orderData.getKitchenOrders(restaurant.slug));
      assert.equal(payload.restaurant.id, restaurant.id);
      assert.equal(payload.orders.length, 64);
      assert.equal(payload.orders[0]?.id, old.id);
      assert.equal(payload.orders[0]?.statusEnteredAt?.toISOString(), old.createdAt.toISOString());
      assert.deepEqual(payload.orders.map(order => order.orderNumber), Array.from({ length: 64 }, (_, index) => index + 1));
      assert.ok(payload.orders.every(order => active.some(status => status === order.status)));
      assert.ok(Date.parse(payload.syncedAt) >= requestedAt && Date.parse(payload.syncedAt) <= Date.now());
    });

    await t.test("refresh keeps history and other tenants out of the queue, including after status changes", async () => {
      const requestedAt = Date.now(), initial = await prepareApi();
      assert.equal(initial.status, 200);
      assert.equal(initial.headers.get("cache-control"), "no-store");
      const firstSnapshot = await initial.json();
      assert.equal(firstSnapshot.orders.length, 64);
      assert.ok(Date.parse(firstSnapshot.syncedAt) >= requestedAt && Date.parse(firstSnapshot.syncedAt) <= Date.now());
      assert.equal((await prepareApi(other.slug)).status, 403);

      await prisma.order.update({ where: { id: old.id }, data: { note: "Fixture note", status: "PREPARING" } });
      const edited = await (await prepareApi()).json();
      assert.equal(edited.orders[0].statusEnteredAt, firstSnapshot.orders[0].statusEnteredAt);
      assert.notEqual(edited.orders[0].updatedAt, firstSnapshot.orders[0].updatedAt);

      const readyStartedAt = Date.now();
      const ready = await changeStatus("READY");
      assert.ok(ready.success, ready.message);
      const refreshed = await (await prepareApi()).json();
      assert.equal(refreshed.orders.length, 64);
      assert.equal(refreshed.orders[0].id, old.id);
      assert.equal(refreshed.orders[0].status, "READY");
      assert.equal(refreshed.orders[0].createdAt, firstSnapshot.orders[0].createdAt);
      assert.ok(Date.parse(refreshed.orders[0].statusEnteredAt) >= readyStartedAt);
      assert.ok(Date.parse(refreshed.orders[0].statusEnteredAt) <= Date.parse(refreshed.syncedAt));
      assert.ok(Date.parse(refreshed.syncedAt) > Date.parse(firstSnapshot.syncedAt));

      const completed = await changeStatus("COMPLETED");
      assert.ok(completed.success, completed.message);
      const remaining = await (await prepareApi()).json();
      assert.equal(remaining.orders.length, 63);
      assert.ok(remaining.orders.every((order: { id: string }) => order.id !== old.id));
      assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: old.id } })).status, "COMPLETED");
    });

    await t.test("management history retains its existing pagination and closed filters", async () => {
      const first = await request(`/dashboard/${restaurant.slug}/orders`, ownerCookie, () => orderData.getManagementOrders(restaurant.slug, { status: "completed" }));
      const second = await request(`/dashboard/${restaurant.slug}/orders`, ownerCookie, () => orderData.getManagementOrders(restaurant.slug, { status: "completed", page: "2" }));
      assert.equal(first.pagination.pageSize, 20);
      assert.equal(second.pagination.totalOrders, 32);
      assert.equal(first.orders.length, 20);
      assert.ok(second.orders.some(order => order.id === old.id));
    });

    await t.test("the authenticated stream sends a named heartbeat scoped to its restaurant", { timeout: 40_000 }, async () => {
      const openStream = (slug: string) => request(`/api/dashboard/${slug}/orders/stream`, cookCookie,
        req => kitchenStream.GET(req, { params: Promise.resolve({ restaurantSlug: slug }) }));
      assert.equal((await openStream(other.slug)).status, 401);
      const response = await openStream(restaurant.slug);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type") ?? "", /^text\/event-stream/);
      const reader = response.body?.getReader();
      assert.ok(reader);
      const decode = new TextDecoder();
      try {
        const connected = await reader.read();
        assert.match(decode.decode(connected.value), /^event: realtime\.connected\n/);
        const heartbeat = await reader.read();
        assert.equal(decode.decode(heartbeat.value), `event: realtime.heartbeat\ndata: ${JSON.stringify({ restaurantId: restaurant.id })}\n\n`);
      } finally {
        await reader.cancel();
      }
    });

    await t.test("the companion active filter and cursor see all active orders without closed orders", async () => {
      const { accessToken } = issueStaffToken(owner.id, restaurant.id, owner.passwordHash!);
      const list = async (cursor?: string) => {
        const query = new URLSearchParams({ status: "active", ...(cursor ? { cursor } : {}) });
        const response = await staffApi.handleStaffApi(new Request(`${env.AUTH_URL}/api/staff-app/v1/orders?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } }), ["orders"]);
        assert.equal(response.status, 200);
        return response.json();
      };
      const first = await list();
      assert.equal(first.counts.active, 63);
      assert.equal(first.orders.length, 60);
      const second = await list(first.nextCursor);
      assert.equal(second.orders.length, 3);
      assert.equal(second.nextCursor, null);
      const orders = [...first.orders, ...second.orders];
      assert.equal(new Set(orders.map(order => order.id)).size, 63);
      assert.ok(orders.every(order => active.some(status => status === order.status)));
    });
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    await prisma.$disconnect();
  }
});
