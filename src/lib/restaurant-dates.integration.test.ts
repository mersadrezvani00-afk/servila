import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { prisma } from "./prisma";

const timestamps = [
  "2026-10-31T20:29:59.999Z", "2026-10-31T20:30:00.000Z", "2026-10-31T20:45:00.000Z",
  "2026-11-01T03:59:59.999Z", "2026-11-01T04:00:00.000Z", "2026-11-01T20:29:59.999Z",
  "2026-11-01T20:30:00.000Z", "2026-11-02T04:59:59.999Z", "2026-11-02T05:00:00.000Z",
];

test("order listing, CSV and analytics use the same restaurant civil day with a UTC server", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "restaurant-date-fixture-local-auth-secret";
  const env = { TZ: "UTC", AUTH_URL: origin, AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", REDIS_URL: "", OBSERVABILITY_STORAGE: "memory" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const restaurantIds: string[] = [];
  let planId = "", ownerId = "";
  try {
    assert.equal(new Date(timestamps[2]).getTimezoneOffset(), 0);
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, management, exportsRoute, analytics] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("@/app/dashboard/[restaurantSlug]/orders/order-data"), import("@/app/api/dashboard/[restaurantSlug]/exports/[resource]/route"), import("./restaurant-analytics"),
    ]);
    const marker = `local-date-qa-${randomUUID()}`;
    const owner = await prisma.user.create({ data: { email: `${marker}@example.invalid` } });
    ownerId = owner.id;
    const token = await jwt.encode({ secret, salt: "mizino.session-token", token: { id: ownerId } });
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, currency: "TOMAN", interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    async function request<T>(path: string, run: (req: InstanceType<typeof web.NextRequest>) => T | Promise<T>) {
      const req = new web.NextRequest(`${origin}${path}`, { headers: { cookie: `mizino.session-token=${token}` } });
      const storage = requestRuntime.createRequestStoreForAPI(req, { pathname: req.nextUrl.pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      return work.workAsyncStorage.run({ isStaticGeneration: false, page: path, route: path } as WorkStore, () => workUnit.workUnitAsyncStorage.run(storage, () => run(req)));
    }

    const cases = [
      { zone: "Asia/Tehran", slug: "tehran", expected: [6, 5, 4, 3, 2], end: timestamps[5], revenue: 20_000 },
      { zone: "America/New_York", slug: "new-york", expected: [8, 7, 6, 5], end: timestamps[7], revenue: 26_000 },
    ];
    for (const { zone, slug: city, expected, end, revenue } of cases) await t.test(zone, async () => {
      const slug = `${marker}-${city}`;
      const restaurant = await prisma.restaurant.create({ data: { slug, name: "رستوران آزمایشی", status: "ACTIVE", currency: "TOMAN", timezone: zone } });
      const restaurantId = restaurant.id;
      restaurantIds.push(restaurantId);
      await prisma.restaurantUser.create({ data: { restaurantId, userId: ownerId, role: "RESTAURANT_OWNER" } });
      await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 3600_000), currentPeriodEnd: new Date(Date.now() + 3600_000) } });
      for (const [index, timestamp] of timestamps.entries()) {
        const orderNumber = index + 1, createdAt = new Date(timestamp), amountInCents = orderNumber * 1000;
        await prisma.order.create({ data: { restaurantId, orderNumber, createdAt, status: "NEW", currency: "TOMAN", totalInCents: amountInCents,
          payments: { create: { restaurantId, createdAt, paidAt: createdAt, currency: "TOMAN", provider: "CASH", status: "SUCCEEDED", amountInCents } },
        } });
      }
      const filters = { dateFrom: "2026-11-01", dateTo: "2026-11-01" };
      const query = new URLSearchParams(filters);
      const listing = await request(`/dashboard/${slug}/orders?${query}`, () => management.getManagementOrders(slug, filters));
      assert.deepEqual(listing.orders.map(order => order.orderNumber), expected);
      assert.equal(listing.pagination.totalOrders, expected.length);
      const response = await request(`/api/dashboard/${slug}/exports/orders?${query}`, req => exportsRoute.GET(req, { params: Promise.resolve({ restaurantSlug: slug, resource: "orders" }) }));
      assert.equal(response.status, 200);
      assert.deepEqual((await response.text()).trim().split(/\r?\n/).slice(1).map(row => Number(row.split(',')[1].replaceAll('"', ""))), expected);
      const report = await analytics.getRestaurantAnalytics(restaurantId, "today", new Date(end));
      assert.equal(report.orders.total, expected.length);
      assert.equal(report.revenue.selected, revenue);
      assert.deepEqual(report.revenue.daily.map(row => [row.key, row.value]), [["2026-11-01", revenue]]);
    });
    await t.test("order CSV streams all 5,001 matching rows with stable ordering for identical timestamps", async () => {
      const slug = `${marker}-bulk`;
      const { id: restaurantId } = await prisma.restaurant.create({ data: { slug, name: marker, status: "ACTIVE", currency: "TOMAN", timezone: "Asia/Tehran" } });
      restaurantIds.push(restaurantId);
      await prisma.restaurantUser.create({ data: { restaurantId, userId: ownerId, role: "RESTAURANT_OWNER" } });
      await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 3600_000), currentPeriodEnd: new Date(Date.now() + 3600_000) } });
      const createdAt = new Date("2026-11-02T20:30:00.000Z");
      const entries = Array.from({ length: 5_001 }, (_, index) => ({
        id: `${marker}-bulk-${String(index).padStart(5, "0")}`, restaurantId, createdAt, orderNumber: index + 1, currency: "TOMAN",
      }));
      for (let start = 0; start < entries.length; start += 500) {
        await prisma.order.createMany({ data: entries.slice(start, start + 500) });
      }
      const response = await request(
        `/api/dashboard/${slug}/exports/orders?dateFrom=2026-11-03&dateTo=2026-11-03`,
        req => exportsRoute.GET(req, { params: Promise.resolve({ restaurantSlug: slug, resource: "orders" }) }),
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("X-Total-Count"), "5001");
      const rows = (await response.text()).split("\r\n").slice(1);
      assert.deepEqual(rows.map(row => row.split(",")[0]), entries.reverse().map(({ id }) => `"${id}"`));
    });
  } finally {
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    if (ownerId) await prisma.user.deleteMany({ where: { id: ownerId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
